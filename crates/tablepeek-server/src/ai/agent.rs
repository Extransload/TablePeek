//! The model's look at the live connection before it answers
//! (docs/GUIDE.md#write-sql-with-ai): the tools it calls to describe tables,
//! check its SQL with EXPLAIN (never ANALYZE) and, when the user lets it,
//! read a few rows; the loop that runs them for the provider APIs; and the
//! same tools over MCP for the Codex CLI, which calls them itself.
//!
//! Every statement a tool runs goes through the connection's gate as the
//! page's own would, never inside a transaction the user has open, and shows
//! in the connection's console log.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::body::Bytes;
use axum::extract::{Path as AxumPath, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json, Response};
use serde_json::{json, Value};
use tablepeek_engine::QueryData;
use tablepeek_types::{ApiError, IndexInfo, Relation, TableDetail, TableSchema};

use super::{
    clean_sql, cli, error_line, line, millis, past_comments, reads_only, statements,
    stream_api_error, system_prompt, update, user_prompt, AiSettings, Api, Ask, Call, Event, Feed,
    Wire,
};
use crate::{authorized, unauthorized, AppState, ConnSlot, Holder};

pub(super) const DESCRIBE: &str = "describe_tables";
pub(super) const CHECK: &str = "check_sql";
pub(super) const QUERY: &str = "run_query";

/// Tables one describe_tables call reads.
const DESCRIBE_LIMIT: usize = 10;
/// One table's description, and a whole tool answer, in characters.
const TABLE_TEXT_LIMIT: usize = 4_000;
const RESULT_LIMIT: usize = 12_000;
/// Rows a run_query answer shows, and the characters of each value.
const QUERY_ROWS: usize = 20;
const CELL_LIMIT: usize = 200;
/// The longest a tool's statement may run before it is cancelled.
const RUN_LIMIT: Duration = Duration::from_secs(20);
/// Rounds of tool calls before the model must answer, and tool calls in all.
const MAX_ROUNDS: usize = 10;
const MAX_STEPS: usize = 24;
/// What a progress line shows of a tool's arguments.
const DETAIL_LIMIT: usize = 120;

/// A tool as the model is told of it.
pub(super) struct Spec {
    pub name: &'static str,
    pub description: &'static str,
    pub parameters: Value,
}

/// The tools for one request: its connection, what the engine can check,
/// and whether the user lets the model read rows (Settings › AI).
pub(super) struct Tools {
    slot: Arc<ConnSlot>,
    family: String,
    data: bool,
    tables: Arc<Vec<TableSchema>>,
    relations: Arc<Vec<Relation>>,
}

/// Why a tool's statement didn't run or failed.
enum RunError {
    /// Not run: the user's transaction is open on the session.
    Busy,
    Failed(String),
}

impl Tools {
    pub(super) fn new(
        slot: Arc<ConnSlot>,
        family: String,
        data: bool,
        tables: Arc<Vec<TableSchema>>,
        relations: Arc<Vec<Relation>>,
    ) -> Self {
        Self {
            slot,
            family,
            data,
            tables,
            relations,
        }
    }

    pub(super) fn reads(&self) -> bool {
        self.data
    }

    pub(super) fn checks(&self) -> bool {
        explain_prefix(&self.family).is_some()
    }

    pub(super) fn specs(&self) -> Vec<Spec> {
        let sql = |what: &str| {
            json!({
                "type": "object",
                "properties": { "sql": { "type": "string", "description": what } },
                "required": ["sql"],
            })
        };
        let mut specs = vec![Spec {
            name: DESCRIBE,
            description: "Describes up to 10 tables at once: every column with its type, primary key, NOT NULL, default and enum values; the indexes; foreign keys out of the table and into it from other tables; the estimated row count and the comment.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "tables": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Table names as the schema lists them",
                    },
                },
                "required": ["tables"],
            }),
        }];
        if self.checks() {
            specs.push(Spec {
                name: CHECK,
                description: "Checks one statement on the database without running it (EXPLAIN, never ANALYZE): the plan the database would use, or the error it reports (a wrong column, a type mismatch, a syntax error).",
                parameters: sql("One SELECT, WITH, INSERT, UPDATE or DELETE statement"),
            });
        }
        if self.data {
            specs.push(Spec {
                name: QUERY,
                description: "Runs one read-only statement on the database and returns up to 20 rows, each value cut to 200 characters. Use it to see real values: codes and statuses, how names are spelled, date ranges, the keys inside a JSON column, how two tables match up.",
                parameters: sql("One SELECT (or WITH, SHOW, DESCRIBE); keep it small with LIMIT"),
            });
        }
        specs
    }

    /// The tool's answer for the model: the result, or why there is none.
    pub(super) async fn call(&self, name: &str, args: &Value) -> String {
        match name {
            DESCRIBE => self.describe(args).await,
            CHECK if self.checks() => match args["sql"].as_str() {
                None => "Give the statement in `sql`.".into(),
                Some(sql) => match self.explain(sql).await {
                    Ok(plan) => format!("OK: the database accepts it. Plan:\n{plan}"),
                    Err(message) => message,
                },
            },
            QUERY if self.data => match args["sql"].as_str() {
                None => "Give the statement in `sql`.".into(),
                Some(sql) => self.query(sql).await,
            },
            _ => format!("There is no tool named {name}."),
        }
    }

    /// The answer checked on the database: every statement in it explained.
    /// None when it can't be (the engine has no EXPLAIN, a statement EXPLAIN
    /// doesn't take, the user's transaction open).
    pub(super) async fn check(&self, sql: &str) -> Option<Result<(), String>> {
        let prefix = explain_prefix(&self.family)?;
        let parts: Vec<&str> = statements(sql)
            .into_iter()
            .map(past_comments)
            .filter(|statement| !statement.is_empty())
            .collect();
        if parts.is_empty()
            || !parts
                .iter()
                .all(|statement| explainable(&self.family, statement))
        {
            return None;
        }
        for statement in parts {
            match self.run(&format!("{prefix}{statement}"), 200).await {
                Ok(_) => {}
                Err(RunError::Busy) => return None,
                Err(RunError::Failed(message)) => return Some(Err(message)),
            }
        }
        Some(Ok(()))
    }

    async fn describe(&self, args: &Value) -> String {
        let names: Vec<&str> = match &args["tables"] {
            Value::Array(list) => list.iter().filter_map(Value::as_str).collect(),
            Value::String(one) => vec![one.as_str()],
            _ => Vec::new(),
        };
        if names.is_empty() {
            return "Name the tables to describe in `tables`.".into();
        }
        let mut text = String::new();
        for name in names.iter().take(DESCRIBE_LIMIT) {
            let part = match self.listed(name) {
                None => self.unknown(name),
                Some(listed) => match self.slot.engine.table_detail(listed).await {
                    Ok(detail) => cut(&self.table_text(&detail), TABLE_TEXT_LIMIT),
                    Err(err) => format!("{listed}: {err}\n"),
                },
            };
            if text.len() + part.len() > RESULT_LIMIT {
                text.push_str("… (more tables not shown: ask for fewer at once)\n");
                return text;
            }
            text.push_str(&part);
        }
        if names.len() > DESCRIBE_LIMIT {
            text.push_str(&format!(
                "Only the first {DESCRIBE_LIMIT} are described: ask again for the rest.\n"
            ));
        }
        text
    }

    /// `name` as the schema lists it: exactly, then in any case, then
    /// without its schema.
    fn listed(&self, name: &str) -> Option<&str> {
        let name = name
            .trim()
            .trim_matches(|c| matches!(c, '`' | '"' | '[' | ']'));
        let names = || self.tables.iter().map(|table| table.name.as_str());
        names()
            .find(|listed| *listed == name)
            .or_else(|| names().find(|listed| listed.eq_ignore_ascii_case(name)))
            .or_else(|| {
                names().find(|listed| {
                    listed
                        .rsplit('.')
                        .next()
                        .is_some_and(|short| short.eq_ignore_ascii_case(name))
                })
            })
    }

    fn unknown(&self, name: &str) -> String {
        let wanted = name.to_lowercase();
        let stem = wanted.trim_end_matches('s');
        let like: Vec<&str> = self
            .tables
            .iter()
            .map(|table| table.name.as_str())
            .filter(|listed| {
                let listed = listed.to_lowercase();
                !stem.is_empty() && (listed.contains(stem) || wanted.contains(&listed))
            })
            .take(8)
            .collect();
        if like.is_empty() {
            format!("{name}: no such table.\n")
        } else {
            format!(
                "{name}: no such table. Tables like it: {}\n",
                like.join(", ")
            )
        }
    }

    fn table_text(&self, detail: &TableDetail) -> String {
        let mut text = format!("## {}", detail.name);
        let mut about = Vec::new();
        if let Some(rows) = detail.row_count_estimate {
            about.push(format!("~{rows} rows"));
        }
        if let Some(comment) = detail.comment.as_deref().filter(|c| !c.is_empty()) {
            about.push(format!("comment: {comment}"));
        }
        if !about.is_empty() {
            text.push_str(&format!(" ({})", about.join("; ")));
        }
        text.push_str("\ncolumns:\n");
        for column in &detail.columns {
            text.push_str("  ");
            text.push_str(&column.name);
            if let Some(kind) = column.decl_type.as_deref().filter(|kind| !kind.is_empty()) {
                text.push(' ');
                text.push_str(kind);
            }
            if column.pk {
                text.push_str(" PK");
            } else if column.not_null {
                text.push_str(" NOT NULL");
            }
            if let Some(default) = column.default.as_deref() {
                text.push_str(" default ");
                text.push_str(default);
            }
            if let Some(identity) = column.identity.as_deref() {
                text.push_str(" identity ");
                text.push_str(identity);
            }
            if let Some(values) = column.enum_values.as_ref().filter(|v| !v.is_empty()) {
                let shown: Vec<String> = values.iter().take(40).map(|v| format!("'{v}'")).collect();
                text.push_str(&format!(" values: {}", shown.join(", ")));
                if values.len() > shown.len() {
                    text.push_str(&format!(" … ({} in all)", values.len()));
                }
            }
            text.push('\n');
        }
        if !detail.indexes.is_empty() {
            text.push_str("indexes:\n");
            for index in &detail.indexes {
                text.push_str("  ");
                text.push_str(&index_text(index));
                text.push('\n');
            }
        }
        if !detail.foreign_keys.is_empty() {
            text.push_str("foreign keys:\n");
            for key in &detail.foreign_keys {
                text.push_str(&format!(
                    "  ({}) -> {}({})\n",
                    key.columns.join(", "),
                    key.ref_table,
                    key.ref_columns.join(", ")
                ));
            }
        }
        let short = |name: &str| name.rsplit('.').next().unwrap_or(name).to_string();
        let into: Vec<&Relation> = self
            .relations
            .iter()
            .filter(|rel| rel.ref_table == detail.name || short(&rel.ref_table) == detail.name)
            .collect();
        if !into.is_empty() {
            text.push_str("referenced by:\n");
            for rel in into {
                text.push_str(&format!(
                    "  {}({}) -> ({})\n",
                    rel.table,
                    rel.columns.join(", "),
                    rel.ref_columns.join(", ")
                ));
            }
        }
        if !detail.properties.is_empty() {
            text.push_str("storage:\n");
            for property in &detail.properties {
                text.push_str(&format!("  {}: {}\n", property.name, property.value));
            }
        }
        text
    }

    async fn query(&self, sql: &str) -> String {
        let statement = match one_statement(sql) {
            Ok(statement) => statement,
            Err(why) => return why,
        };
        if let Err(why) = reads_safely(statement) {
            return why;
        }
        match self.run(statement, QUERY_ROWS).await {
            Ok(data) => rows_text(&data),
            Err(RunError::Busy) => BUSY.into(),
            Err(RunError::Failed(message)) => format!("The database rejected it: {message}"),
        }
    }

    async fn explain(&self, sql: &str) -> Result<String, String> {
        let Some(prefix) = explain_prefix(&self.family) else {
            return Err("This database has no plan to check against.".into());
        };
        let statement = one_statement(sql)?;
        if !explainable(&self.family, statement) {
            return Err(
                "check_sql takes one SELECT, WITH, INSERT, UPDATE or DELETE statement.".into(),
            );
        }
        match self.run(&format!("{prefix}{statement}"), 200).await {
            Ok(data) => Ok(cut(&plan_text(&data), TABLE_TEXT_LIMIT)),
            Err(RunError::Busy) => Err(BUSY.into()),
            Err(RunError::Failed(message)) => Err(format!("The database rejected it: {message}")),
        }
    }

    /// `sql` on the connection's session, as the page's own statement would
    /// run there (a newer one from the page cancels it); never inside the
    /// user's open transaction, which it would join.
    async fn run(&self, sql: &str, max_rows: usize) -> Result<QueryData, RunError> {
        let engine = &self.slot.engine;
        self.slot
            .gated(Holder::Foreground, false, async {
                if engine.in_tx().await.unwrap_or(true) {
                    return Err(RunError::Busy);
                }
                let run = engine.query(sql, max_rows);
                tokio::pin!(run);
                let outcome = match tokio::time::timeout(RUN_LIMIT, &mut run).await {
                    Ok(outcome) => outcome,
                    Err(_) => {
                        engine.cancel();
                        run.await
                    }
                };
                outcome.map_err(|err| {
                    RunError::Failed(if err.is_interrupted() {
                        "stopped: it ran longer than 20 s, or the user ran a statement of their own"
                            .into()
                    } else {
                        err.to_string()
                    })
                })
            })
            .await
    }
}

const BUSY: &str = "Not run: the user has a transaction open on this connection, which this would join. Go on without it.";

/// What runs a statement's plan without running it, per engine family:
/// none where EXPLAIN runs the statement (CQL's tracing) or there is none.
fn explain_prefix(family: &str) -> Option<&'static str> {
    match family {
        "postgres" | "mysql" => Some("EXPLAIN "),
        "sqlite" => Some("EXPLAIN QUERY PLAN "),
        "oracle" => Some("EXPLAIN PLAN FOR "),
        "clickhouse" => Some("EXPLAIN indexes = 1 "),
        _ => None,
    }
}

fn first_word(statement: &str) -> String {
    statement
        .split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .find(|word| !word.is_empty())
        .unwrap_or_default()
        .to_ascii_uppercase()
}

/// A statement EXPLAIN takes without running it.
fn explainable(family: &str, statement: &str) -> bool {
    let word = first_word(statement);
    let words: &[&str] = if family == "clickhouse" {
        &["SELECT", "WITH"]
    } else {
        &[
            "SELECT", "WITH", "INSERT", "UPDATE", "DELETE", "MERGE", "REPLACE",
        ]
    };
    words.contains(&word.as_str())
}

/// The one statement in `sql`, past its comments and without its `;`.
fn one_statement(sql: &str) -> Result<&str, String> {
    let parts: Vec<&str> = statements(sql)
        .into_iter()
        .map(past_comments)
        .filter(|statement| !statement.is_empty())
        .collect();
    match parts[..] {
        [one] => Ok(one),
        [] => Err("There is no statement in it.".into()),
        _ => Err("One statement at a time.".into()),
    }
}

/// Whether run_query may run `statement`: a read by the engine's check, and
/// none that locks rows or runs a statement for its plan.
fn reads_safely(statement: &str) -> Result<(), String> {
    if !tablepeek_engine::is_read_only(statement) {
        return Err(
            "Not run: only one read-only statement (SELECT, WITH, SHOW, DESCRIBE) runs here."
                .into(),
        );
    }
    let upper = statement.to_ascii_uppercase();
    let words: Vec<&str> = upper
        .split(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .filter(|word| !word.is_empty())
        .collect();
    let locks = words.windows(2).any(|pair| {
        (pair[0] == "FOR" && matches!(pair[1], "UPDATE" | "SHARE" | "NO" | "KEY"))
            || pair == ["SHARE", "MODE"]
    });
    if locks {
        return Err("Not run: it would lock rows.".into());
    }
    if words.first() == Some(&"EXPLAIN")
        && words.iter().any(|w| matches!(*w, "ANALYZE" | "ANALYSE"))
    {
        return Err(
            "Not run: EXPLAIN ANALYZE runs the statement. Use check_sql for a plan.".into(),
        );
    }
    Ok(())
}

fn index_text(index: &IndexInfo) -> String {
    let keys: Vec<String> = match &index.parts {
        Some(parts) => parts
            .iter()
            .map(|part| {
                let mut key = part
                    .column
                    .clone()
                    .or_else(|| part.expression.clone())
                    .unwrap_or_default();
                if let Some(length) = part.prefix_length {
                    key.push_str(&format!("({length})"));
                }
                if part.descending {
                    key.push_str(" DESC");
                }
                key
            })
            .collect(),
        None => index.columns.clone(),
    };
    let kind = if index.primary {
        "PRIMARY KEY "
    } else if index.unique {
        "UNIQUE "
    } else {
        ""
    };
    let mut text = format!("{kind}{} ({})", index.name, keys.join(", "));
    if let Some(included) = index.included.as_ref() {
        text.push_str(&format!(" INCLUDE ({})", included.join(", ")));
    }
    if let Some(predicate) = index.predicate.as_deref() {
        text.push_str(" WHERE ");
        text.push_str(predicate);
    }
    text
}

fn value_text(value: &Value) -> String {
    match value {
        Value::Null => "NULL".into(),
        Value::String(text) => cut(&text.replace('\n', "\\n"), CELL_LIMIT),
        other => other.to_string(),
    }
}

/// A result as a few lines of text: the columns, then a row a line.
fn rows_text(data: &QueryData) -> String {
    if data.columns.is_empty() {
        return "(no result set)\n".into();
    }
    let mut text = data.columns.join(" | ");
    text.push('\n');
    let rows = data.rows_json();
    if rows.is_empty() {
        text.push_str("(no rows)\n");
        return text;
    }
    for row in &rows {
        let line = row.iter().map(value_text).collect::<Vec<_>>().join(" | ");
        if text.len() + line.len() > RESULT_LIMIT {
            text.push_str("… (cut)\n");
            return text;
        }
        text.push_str(&line);
        text.push('\n');
    }
    if data.truncated {
        text.push_str(&format!("(only the first {} rows shown)\n", rows.len()));
    }
    text
}

/// A plan as the engine prints it: its one column a line, or each row's
/// filled columns as `name=value`.
fn plan_text(data: &QueryData) -> String {
    let rows = data.rows_json();
    let mut text = String::new();
    for row in &rows {
        if row.len() == 1 {
            text.push_str(&value_text(&row[0]));
        } else {
            let pairs: Vec<String> = data
                .columns
                .iter()
                .zip(row)
                .filter(|(_, value)| !value.is_null())
                .map(|(name, value)| format!("{name}={}", value_text(value)))
                .collect();
            text.push_str(&pairs.join(", "));
        }
        text.push('\n');
    }
    text
}

/// `text` cut to `limit` characters, marked where it was.
fn cut(text: &str, limit: usize) -> String {
    match text.char_indices().nth(limit) {
        Some((at, _)) => format!("{}…", &text[..at]),
        None => text.to_string(),
    }
}

/// What a progress line says a tool call is about: the tables, or the SQL
/// on one line.
pub(super) fn detail(name: &str, args: &Value) -> String {
    let text = if name == DESCRIBE {
        match &args["tables"] {
            Value::Array(list) => list
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(", "),
            Value::String(one) => one.clone(),
            _ => String::new(),
        }
    } else {
        args["sql"]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    cut(&text, DETAIL_LIMIT)
}

/// The server's version as the database reports it, for the prompt; none
/// when it won't say or the user's transaction is open (a failure there
/// would end it on PostgreSQL).
pub(super) async fn server_version(slot: &ConnSlot, family: &str) -> Option<String> {
    let sql = match family {
        "postgres" | "clickhouse" => "SELECT version()",
        "mysql" => "SELECT VERSION()",
        "sqlite" => "SELECT 'SQLite ' || sqlite_version()",
        "mssql" => "SELECT @@VERSION",
        "oracle" => "SELECT banner FROM v$version WHERE ROWNUM = 1",
        "cql" => "SELECT release_version FROM system.local",
        _ => return None,
    };
    let engine = &slot.engine;
    let data = slot
        .gated(Holder::Foreground, false, async {
            if engine.in_tx().await.unwrap_or(true) {
                return None;
            }
            engine.query(sql, 1).await.ok()
        })
        .await?;
    let rows = data.rows_json();
    let text = rows
        .first()?
        .first()?
        .as_str()?
        .lines()
        .next()?
        .trim()
        .to_string();
    (!text.is_empty()).then(|| cut(&text, 160))
}

/// Today's date in UTC, `YYYY-MM-DD`.
pub(super) fn today() -> String {
    let days = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs() / 86_400) as i64;
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// One reply as it came: its text, the tool calls in it, and (Responses)
/// its output items to send back.
#[derive(Default)]
pub(super) struct Round {
    pub text: String,
    calls: BTreeMap<usize, Pending>,
    items: Vec<Value>,
}

#[derive(Default)]
struct Pending {
    id: String,
    name: String,
    args: String,
    extra: Option<Value>,
}

/// A tool call the model made, its arguments read.
pub(super) struct ToolCall {
    pub id: String,
    pub name: String,
    pub args: Value,
}

impl Round {
    /// What an event adds to the reply: its text, a piece of a tool call,
    /// an output item. Other events are the reader's.
    pub(super) fn add(&mut self, event: Event) {
        match event {
            Event::Text(text) => self.text.push_str(&text),
            Event::Answer(text) => self.text = text,
            Event::Call {
                index,
                id,
                name,
                args,
                extra,
            } => self.take(
                index,
                Pending {
                    id: id.unwrap_or_default(),
                    name: name.unwrap_or_default(),
                    args,
                    extra,
                },
            ),
            Event::Item(item) => self.item(item),
            Event::Tool { .. } | Event::Limits(_) | Event::Done | Event::Error { .. } => {}
        }
    }

    fn take(&mut self, event_index: usize, call: Pending) {
        let pending = self.calls.entry(event_index).or_default();
        if !call.id.is_empty() {
            pending.id = call.id;
        }
        if !call.name.is_empty() {
            pending.name = call.name;
        }
        pending.args.push_str(&call.args);
        if call.extra.is_some() {
            pending.extra = call.extra;
        }
    }

    fn item(&mut self, item: Value) {
        if item["type"] == "function_call" {
            let index = 1_000_000 + self.items.len();
            self.take(
                index,
                Pending {
                    id: item["call_id"].as_str().unwrap_or_default().to_string(),
                    name: item["name"].as_str().unwrap_or_default().to_string(),
                    args: item["arguments"].as_str().unwrap_or_default().to_string(),
                    extra: None,
                },
            );
        }
        self.items.push(item);
    }

    pub(super) fn calls(&self) -> Vec<ToolCall> {
        self.calls
            .values()
            .map(|pending| ToolCall {
                id: pending.id.clone(),
                name: pending.name.clone(),
                args: if pending.args.trim().is_empty() {
                    json!({})
                } else {
                    serde_json::from_str(&pending.args).unwrap_or(Value::Null)
                },
            })
            .collect()
    }
}

/// The conversation with a provider so far, in its API's own shape.
pub(super) struct Talk {
    wire: Wire,
    system: String,
    turns: Vec<Value>,
}

impl Talk {
    pub(super) fn new(wire: Wire, system: String, user: String) -> Self {
        Self {
            wire,
            system,
            turns: vec![json!({ "role": "user", "content": user })],
        }
    }

    /// The next request: the conversation, with the tools offered (the
    /// model may call them only while `open`).
    pub(super) fn body(&self, call: &Call, specs: &[Spec], open: bool) -> Value {
        let mut body = match self.wire {
            Wire::OpenAi => {
                let mut messages = vec![json!({ "role": "system", "content": self.system })];
                messages.extend(self.turns.iter().cloned());
                let mut body = json!({ "model": call.model, "stream": true, "messages": messages });
                if let Some(effort) = call.effort {
                    body["reasoning_effort"] = json!(effort);
                }
                body
            }
            Wire::Anthropic => json!({
                "model": call.model,
                "max_tokens": super::ANTHROPIC_MAX_TOKENS,
                "stream": true,
                "system": self.system,
                "messages": self.turns,
            }),
            // The plan takes the Responses API only, streamed and not stored,
            // without sampling fields.
            Wire::Responses => json!({
                "model": call.model,
                "instructions": self.system,
                "input": self.turns,
                "store": false,
                "stream": true,
            }),
        };
        if specs.is_empty() {
            return body;
        }
        let choice = if open { "auto" } else { "none" };
        match self.wire {
            Wire::OpenAi => {
                body["tools"] = specs
                    .iter()
                    .map(|spec| {
                        json!({ "type": "function", "function": {
                            "name": spec.name,
                            "description": spec.description,
                            "parameters": spec.parameters,
                        } })
                    })
                    .collect();
                body["tool_choice"] = json!(choice);
            }
            Wire::Anthropic => {
                body["tools"] = specs
                    .iter()
                    .map(|spec| {
                        json!({
                            "name": spec.name,
                            "description": spec.description,
                            "input_schema": spec.parameters,
                        })
                    })
                    .collect();
                body["tool_choice"] = json!({ "type": choice });
            }
            Wire::Responses => {
                body["tools"] = specs
                    .iter()
                    .map(|spec| {
                        json!({
                            "type": "function",
                            "name": spec.name,
                            "description": spec.description,
                            "parameters": spec.parameters,
                        })
                    })
                    .collect();
                body["tool_choice"] = json!(choice);
                // Not stored: a reasoning model's thoughts come back
                // encrypted, to be sent with the next turn.
                body["include"] = json!(["reasoning.encrypted_content"]);
            }
        }
        body
    }

    /// The model's reply, kept for the next turn.
    pub(super) fn reply(&mut self, round: &Round) {
        match self.wire {
            Wire::OpenAi => {
                let calls: Vec<Value> = round
                    .calls
                    .values()
                    .map(|pending| {
                        let mut call = json!({
                            "id": pending.id,
                            "type": "function",
                            "function": {
                                "name": pending.name,
                                "arguments": if pending.args.trim().is_empty() { "{}" } else { pending.args.as_str() },
                            },
                        });
                        // Gemini's thought signature goes back with its call.
                        if let Some(extra) = &pending.extra {
                            call["extra_content"] = extra.clone();
                        }
                        call
                    })
                    .collect();
                let mut message = json!({
                    "role": "assistant",
                    "content": if round.text.is_empty() { Value::Null } else { json!(round.text) },
                });
                if !calls.is_empty() {
                    message["tool_calls"] = json!(calls);
                }
                self.turns.push(message);
            }
            Wire::Anthropic => {
                let mut content = Vec::new();
                if !round.text.trim().is_empty() {
                    content.push(json!({ "type": "text", "text": round.text }));
                }
                for call in round.calls() {
                    content.push(json!({
                        "type": "tool_use",
                        "id": call.id,
                        "name": call.name,
                        "input": if call.args.is_object() { call.args } else { json!({}) },
                    }));
                }
                self.turns
                    .push(json!({ "role": "assistant", "content": content }));
            }
            // Each output item as it came, without the ids of items that
            // weren't stored; reasoning only with its encrypted content.
            Wire::Responses => {
                for item in &round.items {
                    let mut item = item.clone();
                    if item["type"] == "reasoning" && item.get("encrypted_content").is_none() {
                        continue;
                    }
                    if let Some(object) = item.as_object_mut() {
                        object.remove("id");
                        object.remove("status");
                    }
                    self.turns.push(item);
                }
            }
        }
    }

    /// What the tools answered, by call id.
    pub(super) fn results(&mut self, results: Vec<(String, String)>) {
        match self.wire {
            Wire::OpenAi => {
                for (id, text) in results {
                    self.turns
                        .push(json!({ "role": "tool", "tool_call_id": id, "content": text }));
                }
            }
            Wire::Anthropic => {
                let content: Vec<Value> = results
                    .into_iter()
                    .map(|(id, text)| {
                        json!({ "type": "tool_result", "tool_use_id": id, "content": text })
                    })
                    .collect();
                self.turns
                    .push(json!({ "role": "user", "content": content }));
            }
            Wire::Responses => {
                for (id, text) in results {
                    self.turns.push(
                        json!({ "type": "function_call_output", "call_id": id, "output": text }),
                    );
                }
            }
        }
    }

    pub(super) fn say(&mut self, text: String) {
        self.turns.push(json!({ "role": "user", "content": text }));
    }
}

/// Where the page's NDJSON lines go; the page stopping reading closes it.
#[derive(Clone)]
pub(super) struct Out(tokio::sync::mpsc::Sender<Bytes>);

impl Out {
    pub(super) fn new(sender: tokio::sync::mpsc::Sender<Bytes>) -> Self {
        Self(sender)
    }

    async fn send(&self, value: &Value) {
        let _ = self.0.send(line(value)).await;
    }

    async fn closed(&self) {
        self.0.closed().await;
    }
}

/// Where the time went, and how many lookups the model made.
struct Clock {
    started: Instant,
    schema_ms: u64,
    first_ms: Option<u64>,
    steps: usize,
}

/// How often the page gets the answer so far.
const PARTIAL_INTERVAL: Duration = super::PARTIAL_INTERVAL;

/// Words an answer may start with; text that starts otherwise is the model
/// talking before a tool call, which the page isn't shown.
const ANSWER_STARTS: [&str; 18] = [
    "SELECT", "WITH", "INSERT", "UPDATE", "DELETE", "MERGE", "REPLACE", "CREATE", "ALTER", "DROP",
    "TRUNCATE", "EXPLAIN", "SHOW", "DESCRIBE", "SET", "BEGIN", "CALL", "DECLARE",
];

fn looks_like_answer(sql: &str) -> bool {
    let start = sql.trim_start();
    start.starts_with("--")
        || start.starts_with("/*")
        || ANSWER_STARTS.contains(&first_word(start).as_str())
}

/// Answers the request on `out`; ends early when the page stops reading.
pub(super) async fn run(ask: Ask, out: Out) {
    tokio::select! {
        () = out.closed() => {}
        () = work(ask, &out) => {}
    }
}

async fn work(ask: Ask, out: &Out) {
    out.send(&json!({ "status": "schema" })).await;
    let schema = match ask.ai.schema(&ask.slot, &ask.family).await {
        Ok(schema) => schema,
        Err((_, Json(error))) => return out.send(&json!({ "error": error })).await,
    };
    let tools = Arc::new(Tools::new(
        ask.slot.clone(),
        ask.family.clone(),
        ask.data,
        schema.tables.clone(),
        schema.relations.clone(),
    ));
    let cli = matches!(ask.call.api, Api::Cli(..));
    // A CLI reaches the tools over MCP at this server's address.
    let lease = match (&ask.call.api, &ask.base) {
        (Api::Cli(..), Some(_)) => Some(ask.ai.clone().lend(tools.clone())),
        _ => None,
    };
    let offered = !cli || lease.is_some();
    let system = system_prompt(&ask.label, &ask.family, offered.then_some(&*tools), cli);
    let about = format!(
        "Connection: {}{}. Today is {} (UTC).\n",
        schema.version.clone().unwrap_or_else(|| ask.label.clone()),
        schema
            .database
            .as_deref()
            .map(|database| format!(", database `{database}`"))
            .unwrap_or_default(),
        today(),
    );
    let user = user_prompt(
        &ask.label,
        &about,
        &schema.tables,
        &schema.relations,
        ask.context.as_deref(),
        &ask.prompt,
    );
    let tables = schema.tables.len();
    let model_line = json!({ "status": "model", "tables": tables });
    out.send(&model_line).await;
    let mut clock = Clock {
        started: ask.started,
        schema_ms: millis(ask.started),
        first_ms: None,
        steps: 0,
    };

    if let Api::Cli(which, program) = &ask.call.api {
        let link = match (&lease, &ask.base) {
            (Some(lease), Some(base)) => Some(cli::Link {
                url: format!("http://{base}/api/ai/mcp/{}", lease.nonce),
                token: ask.token.to_string(),
            }),
            _ => None,
        };
        let started = cli::start(
            *which,
            program,
            &ask.call.model,
            &system,
            &user,
            link.as_ref(),
        );
        let sent = started
            .map(|run| Feed::Cli(Box::new(run)))
            .map_err(|message| {
                (
                    StatusCode::BAD_GATEWAY,
                    Json(ApiError::new("ai_provider_error", message)),
                )
            });
        ask.ai
            .after_send(ask.provider, &ask.call.model, &sent)
            .await;
        let mut feed = match sent {
            Ok(feed) => feed,
            Err((_, Json(error))) => return out.send(&json!({ "error": error })).await,
        };
        let round = match read(&mut feed, &ask, out, &mut clock).await {
            Ok(round) => round,
            Err(error) => return out.send(&json!({ "error": error })).await,
        };
        drop(lease);
        let check = tools.check(clean_sql(&round.text)).await;
        return out.send(&done_line(&round.text, check, &clock)).await;
    }

    let Some(wire) = ask.call.wire() else {
        return;
    };
    let specs = tools.specs();
    let mut talk = Talk::new(wire, system, user);
    let mut repaired = false;
    for round_no in 0..MAX_ROUNDS {
        let open = round_no + 1 < MAX_ROUNDS && clock.steps < MAX_STEPS;
        let sent = ask
            .call
            .post(wire, talk.body(&ask.call, &specs, open))
            .await;
        ask.ai
            .after_send(ask.provider, &ask.call.model, &sent)
            .await;
        let mut feed = match sent {
            Ok(feed) => feed,
            Err((_, Json(error))) => return out.send(&json!({ "error": error })).await,
        };
        let round = match read(&mut feed, &ask, out, &mut clock).await {
            Ok(round) => round,
            Err(error) => return out.send(&json!({ "error": error })).await,
        };
        let calls = round.calls();
        if !calls.is_empty() {
            talk.reply(&round);
            let mut results = Vec::with_capacity(calls.len());
            for call in calls {
                out.send(&json!({
                    "status": "tool",
                    "tool": call.name,
                    "detail": detail(&call.name, &call.args),
                }))
                .await;
                clock.steps += 1;
                let text = if call.args.is_object() {
                    tools.call(&call.name, &call.args).await
                } else {
                    "The arguments weren't valid JSON.".to_string()
                };
                results.push((call.id, text));
            }
            talk.results(results);
            out.send(&model_line).await;
            continue;
        }
        let sql = clean_sql(&round.text);
        let check = if sql.is_empty() {
            None
        } else {
            tools.check(sql).await
        };
        // One more try when the database turns the answer down.
        if let Some(Err(message)) = &check {
            if !repaired && round_no + 1 < MAX_ROUNDS {
                repaired = true;
                out.send(&json!({
                    "status": "tool",
                    "tool": CHECK,
                    "detail": detail(CHECK, &json!({ "sql": past_comments(sql) })),
                }))
                .await;
                clock.steps += 1;
                talk.reply(&round);
                talk.say(format!(
                    "Your answer failed on the database (EXPLAIN): {message}\nFix it and answer again with the whole SQL, in the same format."
                ));
                out.send(&model_line).await;
                continue;
            }
        }
        return out.send(&done_line(&round.text, check, &clock)).await;
    }
}

/// One reply read to its end, the answer sent to the page as it comes when
/// it looks like one.
async fn read(feed: &mut Feed, ask: &Ask, out: &Out, clock: &mut Clock) -> Result<Round, ApiError> {
    let mut round = Round::default();
    let mut done = false;
    let mut shown = 0;
    let mut last = Instant::now();
    loop {
        let events = match feed.next().await? {
            None => break,
            Some(events) => events,
        };
        for event in events {
            match event {
                Event::Text(_) | Event::Answer(_) => {
                    clock.first_ms.get_or_insert_with(|| millis(clock.started));
                    round.add(event);
                }
                Event::Call { .. } | Event::Item(_) => round.add(event),
                // A CLI calling a tool itself: what it wrote before was
                // talk, not the answer.
                Event::Tool { name, args } => {
                    round.text.clear();
                    shown = 0;
                    clock.steps += 1;
                    out.send(&json!({
                        "status": "tool",
                        "detail": detail(&name, &args),
                        "tool": name,
                    }))
                    .await;
                }
                Event::Done => done = true,
                Event::Error { code, message } => return Err(stream_api_error(code, &message)),
                Event::Limits(windows) => ask.ai.record_windows(ask.provider, windows).await,
            }
        }
        if round.calls.is_empty() && last.elapsed() >= PARTIAL_INTERVAL {
            let sql = clean_sql(&round.text);
            if sql.len() != shown && looks_like_answer(sql) {
                shown = sql.len();
                last = Instant::now();
                out.send(&json!({ "partial": sql })).await;
            }
        }
    }
    if feed.ends_explicitly() && !done {
        return Err(ApiError::new(
            "ai_network",
            "응답이 끝나기 전에 연결이 끊겼습니다",
        ));
    }
    if round.text.is_empty() && round.calls.is_empty() {
        if let Some(text) = feed.whole() {
            round.text = text;
        }
    }
    Ok(round)
}

/// The last line of an answer: its SQL, how it fared on the database, and
/// where the time went; or why there is none.
fn done_line(raw: &str, check: Option<Result<(), String>>, clock: &Clock) -> Value {
    let sql = clean_sql(raw);
    if sql.is_empty() {
        return error_line("ai_empty", "AI 제공자가 빈 답을 보냈습니다");
    }
    let mut done = json!({
        "sql": sql,
        "read_only": reads_only(sql),
        "timing": {
            "schema_ms": clock.schema_ms,
            "first_ms": clock.first_ms,
            "total_ms": millis(clock.started),
            "steps": clock.steps,
        },
    });
    match check {
        Some(Ok(())) => done["check"] = json!({ "ok": true }),
        Some(Err(message)) => done["check"] = json!({ "ok": false, "message": message }),
        None => {}
    }
    json!({ "done": done })
}

/// The tools lent to a CLI's run, by the secret in their MCP address.
pub(super) type Lent = std::sync::Mutex<HashMap<String, Arc<Tools>>>;

/// A CLI's hold on the tools for one run; they go when it is dropped.
pub(super) struct Lease {
    ai: Arc<AiSettings>,
    pub nonce: String,
}

impl Drop for Lease {
    fn drop(&mut self) {
        super::lock(&self.ai.lent).remove(&self.nonce);
    }
}

impl AiSettings {
    pub(super) fn lend(self: Arc<Self>, tools: Arc<Tools>) -> Lease {
        let nonce = uuid::Uuid::new_v4().simple().to_string();
        super::lock(&self.lent).insert(nonce.clone(), tools);
        Lease { ai: self, nonce }
    }
}

/// POST /api/ai/mcp/{nonce}: the tools of one CLI run over MCP's streamable
/// HTTP, each request answered with plain JSON. The token guards it as every
/// API route; the nonce names the run, and is gone when the run ends.
pub(super) async fn mcp(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(nonce): AxumPath<String>,
    Json(message): Json<Value>,
) -> Response {
    if !authorized(&state, &headers, None) {
        return unauthorized().into_response();
    }
    let Some(tools) = super::lock(&state.ai.lent).get(&nonce).cloned() else {
        return (StatusCode::NOT_FOUND, "이 MCP 주소는 끝난 요청의 것입니다").into_response();
    };
    // A notification gets no answer.
    let Some(id) = message.get("id").cloned() else {
        return StatusCode::ACCEPTED.into_response();
    };
    let params = &message["params"];
    let result = match message["method"].as_str().unwrap_or_default() {
        "initialize" => Ok(json!({
            "protocolVersion": params["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "tablepeek", "version": update::VERSION },
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({
            "tools": tools.specs().iter().map(|spec| json!({
                "name": spec.name,
                "description": spec.description,
                "inputSchema": spec.parameters,
                "annotations": { "readOnlyHint": true },
            })).collect::<Vec<_>>(),
        })),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or_default();
            let args = if params["arguments"].is_object() {
                params["arguments"].clone()
            } else {
                json!({})
            };
            let text = tools.call(name, &args).await;
            Ok(json!({ "content": [{ "type": "text", "text": text }] }))
        }
        method => Err(json!({ "code": -32601, "message": format!("unknown method {method}") })),
    };
    let body = match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error }),
    };
    Json(body).into_response()
}
