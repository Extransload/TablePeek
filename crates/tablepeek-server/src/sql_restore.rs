//! Restore: an SQL file's statements run on a connection, in order
//! (`/api/sql/restore*`, docs/GUIDE.md#backup-and-restore). The page uploads
//! the file once; the server decodes it, splits it as the editor splits
//! statements (sql_split, with the dialect's lexing the page sends) and runs
//! each statement as the job's while the rest of the file is still arriving:
//! no request per statement, and about one piece of the file in memory
//! however large it is.
//!
//! The statements run as written: a dump brings its own BEGIN and COMMIT (or
//! none), so by default they aren't wrapped in a transaction, and what ran
//! before a failure or a stop stays. Asked to (`transaction`), the restore
//! runs them in one transaction of its own instead: one commit at the end
//! rather than one per statement, which is what makes a dump of single-row
//! INSERTs slow, and everything since the last commit rolled back on a
//! failure or a stop. A file that opens or ends transactions itself is
//! refused at that statement. The page claims the connection for the job
//! around the upload (`/api/job`) and keeps the session settings a dump may
//! change.
//!
//! A dump's rows go faster side by side: outside a transaction, a run of
//! plain INSERT INTOs is spread over a few connections of the restore's own
//! (made as the page's was, on the same database, with the file's SETs and
//! USEs run on them too), while every other statement runs in order on the
//! page's connection once the INSERTs before it are done. Whatever the
//! others can't share (a transaction, LOCK TABLES, a temporary table,
//! MySQL's /*!…*/ statements, a statement it doesn't know) has the rest of
//! the file run in order on the page's connection, as everything did
//! before. Each INSERT there runs in a transaction of its connection's,
//! committed in file order once all those before it are: a failure or a
//! Stop commits nothing after the last statement that ran before it, rolls
//! back the rest and cancels what still runs, so what a restore leaves is
//! always the file up to that statement, as when it all ran in order.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use axum::body::{Body, BodyDataStream};
use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Json;
use axum::routing::{get, post};
use axum::Router;
use futures_util::stream::FuturesUnordered;
use futures_util::{FutureExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tablepeek_engine::driver::{Driver, TxOp};
use tablepeek_engine::sql_log::Dialect;
use tablepeek_engine::{controls_transaction, EngineError, QueryData};
use tablepeek_types::ApiError;
use tokio::task::{JoinError, JoinHandle};

use super::sql_split::{FileStatement, Lexing, StatementReader};
use super::{
    authorized, bad_request, engine_error, not_found, slot_for, unauthorized, AppState, ConnSlot,
    Holder, InflightGuard, EXEC_MAX_ROWS,
};

type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/sql/restore",
            post(restore).layer(DefaultBodyLimit::disable()),
        )
        .route("/api/sql/restore/progress", get(progress))
        .route("/api/sql/restore/stop", post(stop))
}

/// How far a restore has got, and whether it was asked to stop.
#[derive(Default)]
struct Restore {
    /// Its upload has arrived and runs. A Stop may come first (the page's
    /// Stop right after it started the upload): it is kept until then.
    running: AtomicBool,
    statements: AtomicU64,
    bytes: AtomicU64,
    stop: AtomicBool,
    /// The connection each INSERT running beside the page's is on, by its
    /// number: a Stop cancels them, a failure the ones after it.
    inserting: Mutex<HashMap<u64, Arc<dyn Driver>>>,
}

impl Restore {
    fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }
}

/// A connection's running restores, by the id the page gave.
#[derive(Default)]
pub struct Restores(Mutex<HashMap<String, Arc<Restore>>>);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Restores {
    fn get(&self, id: &str) -> Option<Arc<Restore>> {
        lock(&self.0).get(id).cloned()
    }
}

/// A restore listed while it runs, and no longer once it ends however it
/// ends (the page gone midway included).
struct Running<'a> {
    restores: &'a Restores,
    id: String,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        lock(&self.restores.0).remove(&self.id);
    }
}

#[derive(Deserialize)]
struct RestoreParams {
    conn: Option<String>,
    #[serde(default)]
    id: String,
    /// The file's encoding as picked in the window; a byte order mark wins.
    #[serde(default)]
    encoding: String,
    /// The dialect's `SqlDialect.lexing`, as JSON.
    #[serde(default)]
    lexing: String,
    /// Run the statements in one transaction the restore opens.
    #[serde(default)]
    transaction: bool,
}

/// POST /api/sql/restore: runs the uploaded file's statements and answers
/// how it went once it has.
async fn restore(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<RestoreParams>,
    body: Body,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let id = params.id.trim();
    if id.is_empty() {
        return Err(bad_request("invalid_request", "복원 id가 필요합니다"));
    }
    let lexing: Lexing = serde_json::from_str(&params.lexing).map_err(|err| {
        bad_request(
            "invalid_request",
            format!("lexing을 읽을 수 없습니다: {err}"),
        )
    })?;
    let slot = slot_for(&state, params.conn.as_deref()).await?;
    let dialect = slot.engine.sql_dialect().map_err(engine_error)?;
    if params.transaction
        && slot
            .engine
            .capabilities()
            .map_err(engine_error)?
            .transactions
            == "none"
    {
        return Err(bad_request(
            "unsupported_capability",
            "이 데이터베이스에는 트랜잭션이 없어 한 트랜잭션으로 실행할 수 없습니다",
        ));
    }
    let restore = {
        let mut restores = lock(&slot.restores.0);
        let restore = restores.entry(id.to_string()).or_default().clone();
        if restore.running.swap(true, Ordering::SeqCst) {
            return Err(bad_request("invalid_request", "이미 실행 중인 복원입니다"));
        }
        restore
    };
    let _running = Running {
        restores: &slot.restores,
        id: id.to_string(),
    };
    let mut runner = Runner {
        slot: &slot,
        restore: &restore,
        one: params.transaction.then_some(dialect),
        dialect,
        leading: true,
        read: 0,
        session: Vec::new(),
        side: if params.transaction {
            Side::Off
        } else {
            Side::Untried
        },
    };
    let reader = StatementReader::new(&params.encoding, lexing);
    let mut failure = runner.run(body, reader).await.err();
    let mut rolled_back = false;
    if runner.one.is_some() {
        if failure.is_none() && !restore.stopped() {
            failure = runner.commit().await.err();
        } else {
            rolled_back = runner.roll_back().await;
        }
    }
    Ok(Json(json!({
        "statements": restore.statements.load(Ordering::SeqCst),
        "stopped": restore.stopped(),
        "rolled_back": rolled_back,
        "failure": failure,
    })))
}

/// Why a restore ended early: a statement that failed (its number from 1,
/// and its line), the file that couldn't be read, or the closing commit.
#[derive(Serialize)]
struct Failure {
    stage: Stage,
    error: ApiError,
    statement: Option<u64>,
    line: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Stage {
    Statement,
    Read,
    Commit,
}

/// Connections that run a dump's INSERTs side by side, besides the page's
/// (which runs everything else): four loaded a MySQL dump in 0.6 of the
/// time one took, eight no faster than four.
const INSERTERS: usize = 4;
/// How long an inserting connection gets to close.
const CLOSE_LIMIT: Duration = Duration::from_secs(5);

/// Runs a restore's statements.
struct Runner<'a> {
    slot: &'a ConnSlot,
    restore: &'a Restore,
    /// Some (the connection's dialect): in one transaction the restore opens.
    one: Option<Dialect>,
    dialect: Dialect,
    /// Still at the file's leading PRAGMAs, which run before that transaction
    /// opens: SQLite ignores `PRAGMA foreign_keys` inside one, and a dump
    /// turns the checks off that way before its rows.
    leading: bool,
    /// Statements read so far: the number of the one at hand.
    read: u64,
    /// The SETs and USEs run so far, for the inserting connections to run
    /// too before their next INSERT.
    session: Vec<Arc<str>>,
    side: Side,
}

/// The connections running INSERTs beside the page's.
enum Side {
    /// No INSERT yet to open them for.
    Untried,
    On(Box<Inserters>),
    /// The file runs in order on the page's connection.
    Off,
}

/// Each INSERT runs in a transaction of its connection's, committed in file
/// order: an INSERT is committed only once every one before it is, and none
/// past a failure or a Stop. What a restore leaves is then always the file
/// up to a statement, as when the statements run one after another.
///
/// An INSERT can wait on a lock a later one holds, uncommitted until the
/// earlier commits (the same key in both, which a broken file has): the
/// connections wait at most `lock_limit` for a lock, and an INSERT that hit
/// it is run again, with every one after it, in order on the page's
/// connection, as if they had never run beside.
struct Inserters {
    idle: Vec<Inserter>,
    /// Each on a task of its own, so they run while the file is read on.
    busy: FuturesUnordered<JoinHandle<Inserted>>,
    /// The INSERTs started and not yet committed or rolled back, in file
    /// order, with their statements, to run again after a lock conflict.
    order: VecDeque<(u64, FileStatement)>,
    /// Those done and waiting for the ones before them to commit, their
    /// transactions open.
    waiting: HashMap<u64, Inserted>,
    /// The earliest failure; nothing from it on is committed.
    failure: Option<Failure>,
    /// The earliest INSERT that waited too long on a lock; nothing from it
    /// on is committed, and it runs again from there.
    conflict: Option<u64>,
}

struct Inserter {
    driver: Arc<dyn Driver>,
    /// How many of the file's SETs and USEs it has run.
    applied: usize,
}

/// An INSERT run beside: the connection back, and how it went. Ok leaves
/// its transaction open; a failure rolled it back.
struct Inserted {
    inserter: Inserter,
    number: u64,
    line: usize,
    bytes: u64,
    outcome: Result<(), EngineError>,
}

/// Statements to run (again) in order on the page's connection, with the
/// numbers they were read under.
type Replay = Vec<(u64, FileStatement)>;

impl Runner<'_> {
    /// Runs the statements as the body brings them. Ok also when stopped:
    /// stopping isn't a failure.
    async fn run(&mut self, body: Body, reader: StatementReader) -> Result<(), Failure> {
        let read = self.read_all(body, reader).await;
        let settled = self.settle().await;
        let ran = match (read, settled) {
            (Err(failure), _) | (Ok(()), Err(failure)) => Err(failure),
            (Ok(()), Ok(replay)) => {
                self.close_side().await;
                self.run_queue(replay.into_iter().map(|(n, s)| (Some(n), s)).collect())
                    .await
                    .map(drop)
            }
        };
        self.close_side().await;
        ran
    }

    async fn read_all(&mut self, body: Body, reader: StatementReader) -> Result<(), Failure> {
        let mut data = body.into_data_stream();
        let ran = self.read_from(&mut data, reader).await;
        // A failure answers before the upload is done, and a browser that
        // is still sending sees the answer as a cut connection: the rest is
        // read (and dropped) first, so the page learns where it stopped.
        if ran
            .as_ref()
            .is_err_and(|failure| !matches!(failure.stage, Stage::Read))
        {
            while let Some(Ok(_)) = data.next().await {}
        }
        ran
    }

    async fn read_from(
        &mut self,
        data: &mut BodyDataStream,
        mut reader: StatementReader,
    ) -> Result<(), Failure> {
        while let Some(piece) = data.next().await {
            let piece = piece.map_err(|err| Failure {
                stage: Stage::Read,
                error: ApiError::new(
                    "read_failed",
                    format!("파일을 끝까지 받지 못했습니다: {err}"),
                ),
                statement: None,
                line: None,
            })?;
            let statements = reader.push(&piece).into_iter().map(|s| (None, s)).collect();
            if !self.run_queue(statements).await? {
                return Ok(());
            }
        }
        let statements = reader.finish().into_iter().map(|s| (None, s)).collect();
        self.run_queue(statements).await?;
        Ok(())
    }

    /// Runs `queue` in order; false once stopped. A statement comes with
    /// its number when it runs again after a lock conflict, without one
    /// when it is new from the file.
    async fn run_queue(
        &mut self,
        mut queue: VecDeque<(Option<u64>, FileStatement)>,
    ) -> Result<bool, Failure> {
        let restore = self.restore;
        while let Some((given, statement)) = queue.pop_front() {
            if restore.stopped() {
                return Ok(false);
            }
            let number = given.unwrap_or_else(|| {
                self.read += 1;
                self.read
            });
            let failed = |error: ApiError| Failure {
                stage: Stage::Statement,
                error,
                statement: Some(number),
                line: Some(statement.line),
            };
            if self
                .one
                .is_some_and(|dialect| controls_transaction(&statement.text, dialect))
            {
                return Err(failed(ApiError::new(
                    "restore_transaction_statement",
                    "파일에 트랜잭션을 여닫는 문장(BEGIN·COMMIT 등)이 있어 한 트랜잭션으로 실행할 수 없습니다. 이 옵션을 끄고 다시 실행하세요.",
                )));
            }
            let kind = match self.side {
                Side::Off => Kind::Serial,
                _ => kind_of(&statement.text, self.dialect),
            };
            let replay = if kind == Kind::Insert && self.side_ready().await {
                match self.insert_beside(statement, number).await? {
                    None => continue,
                    Some(replay) => replay,
                }
            } else {
                // Everything before it done first, so it sees what they did.
                let mut replay = self.settle().await?;
                if !replay.is_empty() {
                    replay.push((number, statement));
                    replay
                } else {
                    self.run_here(kind, &statement, number).await?;
                    continue;
                }
            };
            // A lock conflict: from the INSERT that hit it on, in order here.
            self.close_side().await;
            for (number, statement) in replay.into_iter().rev() {
                queue.push_front((Some(number), statement));
            }
        }
        Ok(true)
    }

    /// Runs a statement on the page's connection, every one before it done.
    async fn run_here(
        &mut self,
        kind: Kind,
        statement: &FileStatement,
        number: u64,
    ) -> Result<(), Failure> {
        let (slot, restore) = (self.slot, self.restore);
        match kind {
            Kind::Session => self.session.push(statement.text.as_str().into()),
            Kind::Serial => self.close_side().await,
            Kind::Insert | Kind::Barrier => {}
        }
        self.leading = self.leading && first_word(&statement.text).eq_ignore_ascii_case("PRAGMA");
        // A MySQL or Oracle DDL statement commits the transaction before
        // it runs, so one is opened again before the next statement.
        let in_one = self.one.is_some() && !self.leading;
        let outcome = {
            let _inflight = InflightGuard::new(slot.inflight.clone());
            slot.gated(Holder::Job, true, async {
                if in_one && !slot.engine.in_tx().await? {
                    slot.engine.begin_tx().await?;
                }
                slot.engine.query(&statement.text, EXEC_MAX_ROWS).await
            })
            .await
        };
        match outcome {
            Ok(_) => {
                restore.statements.fetch_add(1, Ordering::SeqCst);
                restore
                    .bytes
                    .fetch_max(statement.bytes_read, Ordering::SeqCst);
                Ok(())
            }
            // Stop cancelled the statement in flight: it failed because it
            // was stopped (the next statement sees the Stop).
            Err(_) if restore.stopped() => Ok(()),
            Err(err) => Err(Failure {
                stage: Stage::Statement,
                error: engine_error(err).1 .0,
                statement: Some(number),
                line: Some(statement.line),
            }),
        }
    }

    /// Whether INSERTs can run beside the page's connection, opening the
    /// connections for them at the first.
    async fn side_ready(&mut self) -> bool {
        if matches!(self.side, Side::Untried) {
            self.side = match self.open_side().await {
                Some(inserters) => Side::On(Box::new(inserters)),
                None => Side::Off,
            };
        }
        matches!(self.side, Side::On(_))
    }

    /// The inserting connections, each where the page's session is: on its
    /// database (one a USE typed in the editor switched to included) with
    /// the file's SETs run. None where they can't be: an engine without a
    /// way to ask, a transaction open on the page's connection (its INSERTs
    /// belong in it), or no connection to be had.
    async fn open_side(&self) -> Option<Inserters> {
        let (probe, lock_limit) = beside(self.dialect)?;
        let slot = self.slot;
        if slot.engine.in_tx().await.unwrap_or(true) {
            return None;
        }
        let net = slot.net_route().await.ok()?;
        let made = futures_util::future::join_all(
            (0..INSERTERS).map(|_| slot.engine.connect_sibling(&net)),
        )
        .await;
        let drivers: Vec<Arc<dyn Driver>> = made
            .into_iter()
            .filter_map(|made| made.ok().flatten())
            .collect();
        if drivers.is_empty() {
            return None;
        }
        let here = {
            let _inflight = InflightGuard::new(slot.inflight.clone());
            slot.gated(Holder::Job, true, slot.engine.query(probe, 1))
                .await
                .ok()
                .map(|data| first_value(&data))
        };
        let mut idle = Vec::new();
        for driver in drivers {
            let there = async {
                let sql = driver.sql()?;
                for statement in &self.session {
                    sql.query(statement, EXEC_MAX_ROWS).await.ok()?;
                }
                sql.query(lock_limit, 1).await.ok()?;
                sql.query(probe, 1)
                    .await
                    .ok()
                    .map(|data| first_value(&data))
            }
            .await;
            if here.is_some() && there == here {
                idle.push(Inserter {
                    driver,
                    applied: self.session.len(),
                });
            } else {
                let _ = tokio::time::timeout(CLOSE_LIMIT, driver.close()).await;
            }
        }
        lock(&self.restore.inserting).clear();
        (!idle.is_empty()).then(|| Inserters {
            idle,
            busy: FuturesUnordered::new(),
            order: VecDeque::new(),
            waiting: HashMap::new(),
            failure: None,
            conflict: None,
        })
    }

    /// Starts `statement` on an idle inserting connection, waiting for one
    /// if none is. Some after a lock conflict: the statements to run again
    /// in order on the page's connection, `statement` last.
    async fn insert_beside(
        &mut self,
        statement: FileStatement,
        number: u64,
    ) -> Result<Option<Replay>, Failure> {
        let restore = self.restore;
        let Side::On(side) = &mut self.side else {
            return Ok(Some(vec![(number, statement)]));
        };
        // Those done by now; a failure or a conflict among them stops the
        // INSERTs beside before any more start.
        while let Some(Some(done)) = side.busy.next().now_or_never() {
            side.absorb(done, restore).await;
        }
        while side.failure.is_none() && side.conflict.is_none() && side.idle.is_empty() {
            let Some(done) = side.busy.next().await else {
                break;
            };
            side.absorb(done, restore).await;
        }
        let Some(mut inserter) = side
            .idle
            .pop()
            .filter(|_| side.failure.is_none() && side.conflict.is_none())
        else {
            let mut replay = self.settle().await?;
            replay.push((number, statement));
            return Ok(Some(replay));
        };
        let catch_up = self.session[inserter.applied..].to_vec();
        inserter.applied = self.session.len();
        let lock_limit = beside(self.dialect).map(|(_, limit)| limit);
        let (text, line, bytes) = (statement.text.clone(), statement.line, statement.bytes_read);
        side.order.push_back((number, statement));
        lock(&restore.inserting).insert(number, inserter.driver.clone());
        side.busy.push(tokio::spawn(async move {
            let driver = inserter.driver.clone();
            let outcome = async {
                let sql = driver.sql().ok_or_else(|| {
                    EngineError::Unsupported("SQL을 실행할 수 없는 연결입니다".into())
                })?;
                for setting in &catch_up {
                    sql.query(setting, EXEC_MAX_ROWS).await?;
                }
                // The file's own settings may have lifted the bound.
                if let Some(limit) = lock_limit.filter(|_| !catch_up.is_empty()) {
                    sql.query(limit, 1).await?;
                }
                sql.tx(TxOp::Begin).await?;
                if let Err(err) = sql.query(&text, EXEC_MAX_ROWS).await {
                    let _ = sql.tx(TxOp::Rollback).await;
                    return Err(err);
                }
                Ok(())
            }
            .await;
            Inserted {
                inserter,
                number,
                line,
                bytes,
                outcome,
            }
        }));
        Ok(None)
    }

    /// Waits for the INSERTs running beside, commits those before the
    /// earliest failure or conflict (all of them if none came and no Stop)
    /// and rolls back the rest. The failure if it came first; after a
    /// conflict, the statements to run again in order on the page's
    /// connection, from the one that hit it.
    async fn settle(&mut self) -> Result<Replay, Failure> {
        let restore = self.restore;
        let Side::On(side) = &mut self.side else {
            return Ok(Vec::new());
        };
        while let Some(done) = side.busy.next().await {
            side.absorb(done, restore).await;
        }
        for (_, left) in side.waiting.drain() {
            if let Some(sql) = left.inserter.driver.sql() {
                let _ = sql.tx(TxOp::Rollback).await;
            }
            side.idle.push(left.inserter);
        }
        let order = std::mem::take(&mut side.order);
        match (side.failure.take(), side.conflict.take()) {
            (Some(failure), Some(conflict))
                if failure.statement.is_none_or(|failed| failed <= conflict) =>
            {
                Err(failure)
            }
            (Some(failure), None) => Err(failure),
            (_, Some(conflict)) if !restore.stopped() => Ok(order
                .into_iter()
                .filter(|(number, _)| *number >= conflict)
                .collect()),
            _ => Ok(Vec::new()),
        }
    }

    /// Closes the inserting connections; the rest of the file runs on the
    /// page's. Only once they are idle.
    async fn close_side(&mut self) {
        if let Side::On(side) = std::mem::replace(&mut self.side, Side::Off) {
            futures_util::future::join_all(side.idle.into_iter().map(|inserter| async move {
                let _ = tokio::time::timeout(CLOSE_LIMIT, inserter.driver.close()).await;
            }))
            .await;
        }
    }

    /// Commits the restore's transaction, if one is open.
    async fn commit(&self) -> Result<(), Failure> {
        self.end(true).await.map_err(|err| Failure {
            stage: Stage::Commit,
            error: engine_error(err).1 .0,
            statement: None,
            line: None,
        })
    }

    /// Rolls back what ran since the transaction last committed; whether no
    /// transaction is left open after (a server that already ended it, as
    /// SQL Server does when a stop kills the statement, counts).
    async fn roll_back(&self) -> bool {
        let _ = self.end(false).await;
        !self.slot.engine.in_tx().await.unwrap_or(true)
    }

    async fn end(&self, commit: bool) -> Result<(), EngineError> {
        let engine = &self.slot.engine;
        let _inflight = InflightGuard::new(self.slot.inflight.clone());
        self.slot
            .gated(Holder::Job, true, async {
                if !engine.in_tx().await? {
                    return Ok(());
                }
                if commit {
                    engine.commit_tx().await
                } else {
                    engine.rollback_tx().await
                }
            })
            .await
    }
}

impl Inserters {
    /// Takes in an INSERT that ended, and commits what can be.
    async fn absorb(&mut self, done: Result<Inserted, JoinError>, restore: &Restore) {
        let done = match done {
            Ok(done) => done,
            // Its task died with its connection: nothing more is committed.
            Err(err) => {
                self.fail(
                    restore,
                    Failure {
                        stage: Stage::Statement,
                        error: ApiError::new(
                            "internal",
                            format!("INSERT를 실행하지 못했습니다: {err}"),
                        ),
                        statement: None,
                        line: None,
                    },
                );
                return;
            }
        };
        let Inserted {
            inserter,
            number,
            line,
            bytes,
            outcome,
        } = done;
        lock(&restore.inserting).remove(&number);
        match outcome {
            Ok(()) => {
                self.waiting.insert(
                    number,
                    Inserted {
                        inserter,
                        number,
                        line,
                        bytes,
                        outcome: Ok(()),
                    },
                );
            }
            // Cancelled by the Stop: nothing more is committed anyway.
            Err(_) if restore.stopped() => self.idle.push(inserter),
            // It may wait on a later INSERT, uncommitted until it is: from
            // here on in order on the page's connection.
            Err(err) if lock_waited(&err) => {
                self.idle.push(inserter);
                let conflict = self.conflict.map_or(number, |earlier| earlier.min(number));
                self.conflict = Some(conflict);
                cancel_after(restore, conflict);
            }
            Err(err) => {
                self.idle.push(inserter);
                self.fail(
                    restore,
                    Failure {
                        stage: Stage::Statement,
                        error: engine_error(err).1 .0,
                        statement: Some(number),
                        line: Some(line),
                    },
                );
            }
        }
        self.commit_ready(restore).await;
    }

    /// Commits, in file order, the INSERTs done whose every predecessor is
    /// committed, up to the earliest failure or a Stop.
    async fn commit_ready(&mut self, restore: &Restore) {
        while let Some(next) = self.order.front().map(|(number, _)| *number) {
            if restore.stopped() || self.blocks(next) {
                return;
            }
            let Some(done) = self.waiting.remove(&next) else {
                return;
            };
            self.order.pop_front();
            let committed = match done.inserter.driver.sql() {
                Some(sql) => sql.tx(TxOp::Commit).await,
                None => Ok(()),
            };
            self.idle.push(done.inserter);
            match committed {
                Ok(()) => {
                    restore.statements.fetch_add(1, Ordering::SeqCst);
                    restore.bytes.fetch_max(done.bytes, Ordering::SeqCst);
                }
                Err(err) => self.fail(
                    restore,
                    Failure {
                        stage: Stage::Statement,
                        error: engine_error(err).1 .0,
                        statement: Some(next),
                        line: None,
                    },
                ),
            }
        }
    }

    /// Whether the failure or conflict so far keeps statement `number` from
    /// committing.
    fn blocks(&self, number: u64) -> bool {
        self.failure
            .as_ref()
            .is_some_and(|failure| failure.statement.is_none_or(|failed| number >= failed))
            || self.conflict.is_some_and(|conflict| number >= conflict)
    }

    /// Keeps the earliest failure, and cancels the INSERTs running after it:
    /// they would only be rolled back.
    fn fail(&mut self, restore: &Restore, failure: Failure) {
        if self
            .failure
            .as_ref()
            .is_some_and(|first| first.statement <= failure.statement)
        {
            return;
        }
        cancel_after(restore, failure.statement.unwrap_or(0));
        self.failure = Some(failure);
    }
}

/// Cancels the INSERTs running beside that come after statement `number`.
fn cancel_after(restore: &Restore, number: u64) {
    for (_, driver) in lock(&restore.inserting)
        .iter()
        .filter(|(running, _)| **running > number)
    {
        let _ = driver.cancel();
    }
}

/// A statement that waited too long for a lock (`beside`'s bound), or was
/// picked to end a deadlock: PostgreSQL's 55P03 and 40P01, MySQL's 1205
/// and 1213.
fn lock_waited(err: &EngineError) -> bool {
    let EngineError::Driver { code, fields, .. } = err else {
        return false;
    };
    matches!(code.as_deref(), Some("55P03" | "40P01"))
        || matches!(fields.server_code, Some(1205 | 1213))
}

/// What a statement is to running INSERTs side by side.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// A plain INSERT INTO: runs beside the others of its run.
    Insert,
    /// A SET or USE: runs in order, and on the inserting connections before
    /// their next INSERT.
    Session,
    /// DDL, other data changes, comments: runs in order once the INSERTs
    /// before it are done.
    Barrier,
    /// What the inserting connections couldn't share: the rest of the file
    /// runs in order on the page's connection.
    Serial,
}

fn kind_of(sql: &str, dialect: Dialect) -> Kind {
    let code = code_of(sql);
    // MySQL runs what /*!…*/ holds: a mysqldump file's SETs and LOCKs.
    if sql[..sql.len() - code.len()].contains("/*!") {
        return Kind::Serial;
    }
    let word = word_at(code);
    let next = word_at(code[word.len()..].trim_start());
    let is = |word: &str, name: &str| word.eq_ignore_ascii_case(name);
    if is(word, "INSERT") && is(next, "INTO") {
        return Kind::Insert;
    }
    if controls_transaction(sql, dialect) {
        return Kind::Serial;
    }
    if is(word, "USE") {
        return Kind::Session;
    }
    if is(word, "SET") {
        let upper = code.to_ascii_uppercase();
        // Statements that would then run in a transaction left open.
        return if upper.contains("AUTOCOMMIT") || upper.contains("IMPLICIT_TRANSACTIONS") {
            Kind::Serial
        } else {
            Kind::Session
        };
    }
    // A sequence moved past a table's rows (a dump's, pg_dump's): what it
    // changes is the database's, not the session's.
    let call = code[word.len()..].trim_start();
    let call = call.strip_prefix("pg_catalog.").unwrap_or(call);
    if is(word, "SELECT")
        && call
            .get(..7)
            .is_some_and(|name| name.eq_ignore_ascii_case("setval("))
    {
        return Kind::Barrier;
    }
    // A temporary table is the session's own.
    if is(word, "CREATE")
        && ["TEMPORARY", "TEMP", "GLOBAL", "LOCAL"]
            .iter()
            .any(|w| is(next, w))
    {
        return Kind::Serial;
    }
    const IN_ORDER: [&str; 14] = [
        "CREATE", "DROP", "ALTER", "TRUNCATE", "RENAME", "COMMENT", "GRANT", "REVOKE", "INSERT",
        "REPLACE", "UPDATE", "DELETE", "ANALYZE", "OPTIMIZE",
    ];
    if code.is_empty() || IN_ORDER.iter().any(|name| is(word, name)) {
        Kind::Barrier
    } else {
        Kind::Serial
    }
}

/// For an engine whose INSERTs go side by side: a statement telling where a
/// session is (its database, and its schema path where the engine has one),
/// and the bound on how long an inserting connection waits for a lock.
/// None elsewhere: SQL Server's INSERTs into one table, each in a
/// transaction left open, wait on one another until one gives up.
fn beside(dialect: Dialect) -> Option<(&'static str, &'static str)> {
    match dialect {
        Dialect::MySql => Some((
            "SELECT DATABASE()",
            "SET SESSION innodb_lock_wait_timeout = 5",
        )),
        Dialect::Postgres => Some((
            "SELECT current_database() || '/' || current_setting('search_path')",
            "SET lock_timeout = '5s'",
        )),
        _ => None,
    }
}

fn first_value(data: &QueryData) -> Value {
    data.rows_json()
        .into_iter()
        .next()
        .and_then(|row| row.into_iter().next())
        .unwrap_or(Value::Null)
}

/// A statement's text past the comments it starts with.
fn code_of(sql: &str) -> &str {
    let mut rest = sql.trim_start();
    loop {
        if let Some(after) = rest.strip_prefix("--") {
            rest = after
                .split_once('\n')
                .map_or("", |(_, next)| next)
                .trim_start();
        } else if let Some(after) = rest.strip_prefix("/*") {
            rest = after
                .split_once("*/")
                .map_or("", |(_, next)| next)
                .trim_start();
        } else {
            return rest;
        }
    }
}

/// The word `text` starts with.
fn word_at(text: &str) -> &str {
    let end = text
        .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .unwrap_or(text.len());
    &text[..end]
}

/// A statement's first word, past the comments before it.
fn first_word(sql: &str) -> &str {
    word_at(code_of(sql))
}

#[derive(Deserialize)]
struct RestoreRef {
    conn: Option<String>,
    #[serde(default)]
    id: String,
}

/// GET /api/sql/restore/progress: statements run and file bytes read.
async fn progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<RestoreRef>,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let slot = slot_for(&state, params.conn.as_deref()).await?;
    let restore = slot
        .restores
        .get(&params.id)
        .ok_or_else(|| not_found("실행 중인 복원이 없습니다"))?;
    Ok(Json(json!({
        "statements": restore.statements.load(Ordering::SeqCst),
        "bytes": restore.bytes.load(Ordering::SeqCst),
    })))
}

/// POST /api/sql/restore/stop: no statement starts after this one, which is
/// cancelled if it is still running. A Stop for a restore whose upload
/// hasn't arrived yet waits for it, which then runs nothing.
async fn stop(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<RestoreRef>,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let id = params.id.trim();
    if id.is_empty() {
        return Err(bad_request("invalid_request", "복원 id가 필요합니다"));
    }
    let slot = slot_for(&state, params.conn.as_deref()).await?;
    let restore = lock(&slot.restores.0)
        .entry(id.to_string())
        .or_default()
        .clone();
    restore.stop.store(true, Ordering::SeqCst);
    if restore.running.load(Ordering::SeqCst) {
        slot.cancel_job();
        for driver in lock(&restore.inserting).values() {
            let _ = driver.cancel();
        }
    }
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_what_other_sessions_can_share_runs_beside() {
        let kind = |sql: &str| kind_of(sql, Dialect::MySql);
        // A dump's rows, comments before them included.
        assert_eq!(
            kind("-- users\nINSERT INTO `users` (`id`) VALUES\n  (1),\n  (2)"),
            Kind::Insert
        );
        // Its settings, again on the other connections.
        assert_eq!(kind("SET FOREIGN_KEY_CHECKS = 0"), Kind::Session);
        assert_eq!(kind("USE `shop`"), Kind::Session);
        // Its structure: in order, after the rows before it.
        assert_eq!(
            kind("-- users\nCREATE TABLE `users` (`id` int)"),
            Kind::Barrier
        );
        assert_eq!(kind("INSERT IGNORE INTO t VALUES (1)"), Kind::Barrier);
        assert_eq!(
            kind("SELECT setval(pg_get_serial_sequence('\"t\"', 'id'), (SELECT MAX(\"id\") FROM \"t\"))"),
            Kind::Barrier
        );
        assert_eq!(
            kind("SELECT pg_catalog.setval('public.t_id_seq', 42, true)"),
            Kind::Barrier
        );
        assert_eq!(kind("SET IDENTITY_INSERT [t] ON"), Kind::Session);
        // What only the page's session would hold, or a mysqldump file's
        // executable comments: everything from there on in order.
        for sql in [
            "SET autocommit = 0",
            "START TRANSACTION",
            "BEGIN",
            "LOCK TABLES `users` WRITE",
            "CREATE TEMPORARY TABLE t (a int)",
            "/*!40101 SET NAMES utf8mb4 */",
            "/*!40000 ALTER TABLE `users` DISABLE KEYS */",
            "SELECT pg_catalog.set_config('search_path', '', false)",
        ] {
            assert_eq!(kind(sql), Kind::Serial, "{sql}");
        }
    }
}
