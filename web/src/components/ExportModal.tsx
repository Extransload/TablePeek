import { useEffect, useMemo, useRef, useState } from "react";
import { buildOrderBy, buildWhere, filteringClause } from "../dataQuery";
import {
  createTableSql,
  dependencyOrder,
  draftsFromDetail,
  dumpIndexSql,
  dropForeignKeySql,
  dropIfExistsSql,
  foreignKeySql,
} from "../ddl";
import {
  csvHead,
  csvLines,
  escapeSqlIdentifier,
  EXPORT_MIME,
  exportBaseName,
  gzipBlob,
  jsonEnd,
  jsonItems,
  quoteIdentifier,
  readRows,
  safeFileName,
  TextBlobBuilder,
  toSqlInserts,
  type CsvOptions,
  type ExportFormat,
} from "../export";
import type { SqlDialect } from "../engines/sqlDialect";
import { declaredAs } from "../grid/columns";
import type { WindowedRowSource } from "../grid/windowSource";
import { t, uiLocale } from "../i18n";
import { cancelJob, startJob, subscribeJobs, type Job, type JobHandle } from "../jobs";
import { getSettings } from "../settings";
import { scriptStatement } from "../sqlSplit";
import { classifyStatement } from "../sqlTools";
import {
  store,
  type EngineMeta,
  type ExportItemPlan,
  type ExportPlan as ServerExportPlan,
  type GridResult,
  type NativeExportOptions,
  type TableDetail,
  type TableDetailForeignKey,
} from "../store";
import { countFor, type DataTab } from "../tabs";
import { XlsxWriter } from "../xlsx";
import { ZipWriter } from "../zip";
import { ErrorNotice, notifyError } from "./ErrorNotice";
import { SearchIcon } from "./icons";
import { beginServerExport, joinPath, SaveLocation, savePageFile, useSaveFolder, type PendingExport } from "./SaveLocation";
import { Select } from "./Select";

export interface ExportResultEntry {
  label: string;
  result: GridResult;
}

export type ExportTarget =
  | {
      mode: "results";
      conn: string;
      title: string;
      result: GridResult;
      dataTab: DataTab | null;
      // A multi-statement run's results that have rows to write.
      results: ExportResultEntry[] | null;
    }
  | {
      mode: "tables";
      conn: string;
      // Checked when the window opens.
      picked: string[];
      // "Export with Column Selection": one table, and a checklist of its fields.
      columnPick: boolean;
    };

interface ExportModalProps {
  target: ExportTarget;
  meta: EngineMeta;
  dialect: SqlDialect;
  onClose(): void;
  // Reads the schema again (the error's "스키마 새로고침"); the list follows `meta`.
  onRefreshSchema(): void;
}

type ItemKind = "table" | "view";

interface Item {
  name: string;
  kind: ItemKind;
}

// What the SQL format writes for an item: its Structure, Drop and Data.
interface ItemFlags {
  structure: boolean;
  drop: boolean;
  data: boolean;
}

type FlagKey = keyof ItemFlags;

const FLAG_COLUMNS: { key: FlagKey; label: string }[] = [
  { key: "structure", label: "구조" },
  { key: "drop", label: "DROP" },
  { key: "data", label: "데이터" },
];

const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "csv", label: "CSV" },
  { value: "json", label: "JSON" },
  { value: "sql", label: "SQL" },
  { value: "xlsx", label: "Excel" },
];

// Rows per step when reading a result the page holds.
const CHUNK = 1000;

function errorOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function defaultFlags(kind: ItemKind): ItemFlags {
  // Rows inserted into a view rarely land anywhere, so a view's data starts off.
  return { structure: true, drop: false, data: kind === "table" };
}

function databaseName(meta: EngineMeta): string {
  if (meta.path === null) {
    return "database";
  }
  const parts = meta.path.split("/");
  return parts[parts.length - 1] || "database";
}

// A name inside an SQL comment: a line break would end the comment early.
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

// A result is run again only if running it can't change anything.
function rerunnable(sql: string, dialect: SqlDialect): boolean {
  return classifyStatement(sql, dialect) === null;
}

// ── Reading rows ─────────────────────────────────────────────────────────

interface Feed {
  columns: string[];
  // The next rows, or null once there are none.
  next(): Promise<unknown[][] | null>;
}

// Rows the page already holds (a result's loaded rows).
function sourceFeed(source: WindowedRowSource, pick: number[] | null): Feed {
  let at = 0;
  return {
    columns: pick === null ? source.columns : pick.map((index) => source.columns[index]),
    async next() {
      if (at >= source.baseRowCount) {
        return null;
      }
      const rows = await readRows(source, at, at + CHUNK, pick ?? undefined);
      at += CHUNK;
      return rows;
    },
  };
}

// A whole table (or the picked columns of it) as one SELECT.
function tableSelect(dialect: SqlDialect, item: Item, columns: string[] | null): string {
  const list = columns === null ? "*" : columns.map((name) => escapeSqlIdentifier(name, dialect)).join(", ");
  return `SELECT ${list} FROM ${quoteIdentifier(item.name, dialect)}`;
}

// Every row of a data tab under its filter and sort, as one SELECT the
// server reads through once.
function dataTabSelect(dialect: SqlDialect, tab: DataTab, names: string[]): string {
  const where = buildWhere(tab.filter ?? null, dialect);
  const order = buildOrderBy(tab.sorts ?? [], dialect);
  const clause = filteringClause(tab.filter ?? null, dialect);
  return `SELECT ${names.map((name) => escapeSqlIdentifier(name, dialect)).join(", ")} FROM ${quoteIdentifier(tab.table, dialect)}${
    where === null ? "" : ` WHERE ${where}`
  }${order === null || order === "" ? "" : ` ORDER BY ${order}`}${clause === null ? "" : ` ${clause}`}`;
}

// ── Writing files ────────────────────────────────────────────────────────

interface FileWriter {
  write(rows: unknown[][]): void;
  end(): Promise<Blob>;
}

// The options a native export takes for this format, or null where the
// database can't write the file as the page's options ask (Excel, a quote
// other than ", a decimal comma, line breaks as spaces).
function nativeOptions(format: Exclude<ExportFormat, "sql">, csv: CsvOptions): NativeExportOptions | null {
  if (format === "json") {
    return { format, header: true, delimiter: ",", crlf: false, null_word: false, nested_json: false };
  }
  const lineBreak = csv.lineBreak ?? "\r\n";
  const delimiter = csv.delimiter ?? ",";
  if (
    format !== "csv" ||
    delimiter.length !== 1 ||
    (csv.quote ?? '"') !== '"' ||
    (csv.decimal ?? ".") !== "." ||
    csv.lineBreakAsSpace === true ||
    (lineBreak !== "\r\n" && lineBreak !== "\n")
  ) {
    return null;
  }
  return {
    format,
    header: csv.header,
    delimiter,
    crlf: lineBreak === "\r\n",
    null_word: csv.nullAsEmpty === false,
    nested_json: csv.nestedJson === true,
  };
}

function fileWriter(
  format: Exclude<ExportFormat, "sql">,
  title: string,
  columns: string[],
  numeric: boolean[],
  csv: CsvOptions,
): FileWriter {
  if (format === "xlsx") {
    const book = new XlsxWriter(title);
    book.setColumns(columns);
    return { write: (rows) => book.addRows(rows, numeric), end: () => book.finish() };
  }
  const out = new TextBlobBuilder();
  if (format === "csv") {
    const options: CsvOptions = { ...csv, numeric };
    out.push(csvHead(columns, options));
    return {
      write: (rows) => out.push(csvLines(rows, columns.length, options)),
      end: async () => out.blob(EXPORT_MIME.csv),
    };
  }
  let empty = true;
  out.push("[");
  return {
    write(rows) {
      if (rows.length > 0) {
        out.push(jsonItems(columns, rows, empty));
        empty = false;
      }
    },
    async end() {
      out.push(jsonEnd(empty));
      return out.blob(EXPORT_MIME.json);
    },
  };
}

// One item of an export: a table, a view or a result.
interface Section {
  // Its file's name inside a zip (without the extension) or its sheet's.
  name: string;
  // What INSERTs go into, and the SQL file's heading for it.
  table: string;
  expected: number;
  // The source table's structure: which columns hold numbers, bytes, and
  // their declared types.
  detail: TableDetail | null;
  drop: string | null;
  // References dropped before any table is, where dropped tables form a cycle.
  unlink: string[];
  structure: (() => Promise<string[]>) | null;
  data: boolean;
  // CREATE INDEX, written after the section's rows.
  indexes: string[];
  // ALTER TABLE … ADD CONSTRAINT, written once every table holds its rows.
  foreignKeys: string[];
  // The SELECT the server reads the rows with, and the columns it names
  // ([]: not known before the read). Null for rows the page holds.
  select: string | null;
  names: string[];
  // Read on a session of the export's own (tables, data tabs); a query's
  // SQL runs again on the page's own session.
  ownSession: boolean;
  // The database writes the file itself where its dialect offers that
  // (SqlDialect.nativeExport) and the options allow it.
  native: boolean;
  // Rows only the page holds (loaded rows, a statement not run again).
  held: { source: WindowedRowSource; pick: number[] | null } | null;
}

interface ExportSetup {
  format: ExportFormat;
  // The engine's name, for the file's header, and its SQL.
  kind: string;
  dialect: SqlDialect;
  csv: CsvOptions;
  // Csv, json or sql in one file.
  gzip: boolean;
  // Tables' SQL: MySQL's foreign key checks go off while it runs.
  dump: boolean;
}

function uniqueName(used: Set<string>, name: string, ext: string): string {
  let candidate = `${name}.${ext}`;
  for (let n = 2; used.has(candidate.toLowerCase()); n += 1) {
    candidate = `${name} (${n}).${ext}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

// An SQL file's text around the rows: `head`, each section's `before` and
// `after`, then `tail`.
interface SqlText {
  head: string;
  before: string[];
  after: string[];
  tail: string;
}

async function sqlText(setup: ExportSetup, sections: Section[]): Promise<SqlText> {
  const dialect = setup.dialect;
  // The file reads the same whatever the UI language, so exports compare.
  let head = `-- TablePeek SQL export\n-- Engine: ${setup.kind}\n-- Created: ${new Date().toISOString()}\n\n`;
  if (setup.dump && dialect.dumpBefore !== undefined) {
    head += `${dialect.dumpBefore}\n\n`;
  }
  // Sections come parents first, so children (and views) are dropped before
  // the tables they depend on. Oracle's conditional drops are PL/SQL blocks,
  // which end with a "/" line rather than a ";".
  for (const statement of sections.flatMap((section) => section.unlink)) {
    head += `${scriptStatement(statement, dialect)}\n`;
  }
  const drops = sections.filter((section) => section.drop !== null).reverse();
  for (const section of drops) {
    head += `${scriptStatement(section.drop ?? "", dialect)}\n`;
  }
  if (drops.length > 0) {
    head += "\n";
  }
  const before: string[] = [];
  const after: string[] = [];
  for (const section of sections) {
    let text = `-- ${oneLine(section.table)}\n`;
    if (section.structure !== null) {
      for (const statement of await section.structure()) {
        text += `${statement}\n`;
      }
    }
    // The rows' own values into columns that number rows themselves.
    const load = section.data && section.detail !== null ? dialect.identityLoad?.(section.table, section.detail.columns) : undefined;
    for (const statement of load?.before ?? []) {
      text += `${statement};\n`;
    }
    before.push(text);
    after.push(`${[...section.indexes, ...(load?.after ?? [])].map((statement) => `${statement};\n`).join("")}\n`);
  }
  let tail = "";
  const keys = sections.flatMap((section) => section.foreignKeys);
  if (keys.length > 0) {
    tail += `-- Foreign keys\n${keys.map((statement) => `${statement};\n`).join("")}\n`;
  }
  if (setup.dump && dialect.dumpAfter !== undefined) {
    tail += `${dialect.dumpAfter}\n`;
  }
  return { head, before, after, tail };
}

// How the server names a section's columns, and which hold numbers or bytes.
function columnSpecs(names: string[], detail: TableDetail | null, dialect: SqlDialect): ExportItemPlan["columns"] {
  const numeric = declaredAs("number", names, detail, dialect);
  const binary = declaredAs("binary", names, detail, dialect);
  return names.map((name, index) => ({
    name,
    quoted: escapeSqlIdentifier(name, dialect),
    numeric: numeric[index] === true,
    binary: binary[index] === true,
    declared: detail?.columns.find((column) => column.name === name)?.decl_type ?? null,
  }));
}

// The export as the server writes it to `path`.
function serverPlan(setup: ExportSetup, sections: Section[], sql: SqlText | null, path: string): ServerExportPlan {
  const { format, dialect, csv } = setup;
  const native = format === "sql" ? null : nativeOptions(format, csv);
  const used = new Set<string>();
  const items = sections.map(
    (section, index): ExportItemPlan => ({
      name: section.name,
      entry: format === "xlsx" || format === "sql" ? section.name : uniqueName(used, safeFileName(section.name), format),
      before: sql?.before[index] ?? "",
      after: sql?.after[index] ?? "",
      select: section.data ? section.select : null,
      native: native !== null && section.native,
      target: quoteIdentifier(section.table, dialect),
      columns: columnSpecs(section.names, section.detail, dialect),
      single_row: dialect.singleRowValues === true,
      expected_rows: section.expected > 0 ? section.expected : null,
      own_session: section.ownSession,
    }),
  );
  return {
    path,
    overwrite: false,
    format,
    gzip: setup.gzip,
    csv: {
      header: csv.header,
      bom: csv.bom,
      delimiter: csv.delimiter ?? ",",
      quote: csv.quote ?? '"',
      line_break: csv.lineBreak ?? "\r\n",
      decimal: csv.decimal ?? ".",
      null_as_empty: csv.nullAsEmpty !== false,
      line_break_as_space: csv.lineBreakAsSpace === true,
    },
    native: items.some((item) => item.native) ? native : null,
    head: sql?.head ?? "",
    tail: sql?.tail ?? "",
    items,
  };
}

// Writes rows only the page holds into one file, in the page.
async function pageFile(setup: ExportSetup, sections: Section[], job: JobHandle): Promise<Blob> {
  const signal = job.signal;
  const expected = sections.map((section) => Math.max(0, section.expected));
  const done = sections.map(() => 0);
  function report(detail: string): void {
    const rows = done.reduce((sum, value) => sum + value, 0);
    const total = expected.reduce((sum, value, index) => sum + Math.max(value, done[index]), 0);
    job.update(rows, detail, total);
  }
  async function pump(index: number, feed: Feed, write: (rows: unknown[][]) => void): Promise<void> {
    for (;;) {
      signal.throwIfAborted();
      const rows = await feed.next();
      if (rows === null) {
        break;
      }
      write(rows);
      done[index] += rows.length;
      report(t("{item} · {count}행", { item: sections[index].name, count: done[index].toLocaleString(uiLocale()) }));
    }
  }
  const feedOf = (section: Section): Feed =>
    section.held === null ? { columns: [], next: async () => null } : sourceFeed(section.held.source, section.held.pick);

  if (setup.format === "sql") {
    const text = await sqlText(setup, sections);
    const out = new TextBlobBuilder();
    out.push(text.head);
    for (const [index, section] of sections.entries()) {
      signal.throwIfAborted();
      report(section.name);
      out.push(text.before[index]);
      const feed = feedOf(section);
      const binary = declaredAs("binary", feed.columns, section.detail, setup.dialect);
      const declared = feed.columns.map(
        (name) => section.detail?.columns.find((column) => column.name === name)?.decl_type ?? null,
      );
      await pump(index, feed, (rows) => {
        if (rows.length > 0) {
          out.push(`${toSqlInserts(section.table, feed.columns, rows, setup.dialect, binary, declared)}\n`);
        }
      });
      out.push(text.after[index]);
    }
    out.push(text.tail);
    const blob = out.blob(EXPORT_MIME.sql);
    return setup.gzip ? gzipBlob(blob) : blob;
  }

  const format = setup.format;
  // Several files go into one zip.
  const zip = sections.length > 1 ? new ZipWriter() : null;
  const used = new Set<string>();
  let single: Blob = new Blob([]);
  for (const [index, section] of sections.entries()) {
    signal.throwIfAborted();
    report(section.name);
    const feed = feedOf(section);
    const writer = fileWriter(
      format,
      section.name,
      feed.columns,
      declaredAs("number", feed.columns, section.detail, setup.dialect),
      setup.csv,
    );
    await pump(index, feed, (rows) => writer.write(rows));
    const blob = await writer.end();
    if (zip === null) {
      single = blob;
    } else {
      await zip.add(uniqueName(used, safeFileName(section.name), format), blob, { store: format === "xlsx" });
    }
  }
  signal.throwIfAborted();
  if (zip !== null) {
    return zip.finish();
  }
  return setup.gzip ? gzipBlob(single) : single;
}

// A table's or view's CREATE statement. One that can't be had ends the
// export: an SQL file without it would look whole and restore without it.
async function structureSql(conn: string, dialect: SqlDialect, item: Item, detail: TableDetail | null): Promise<string[]> {
  const unavailable = (reason: string): never => {
    throw new Error(t("{table}의 구조를 읽지 못해 멈췄습니다: {error}", { table: item.name, error: reason }));
  };
  if (item.kind === "view") {
    let ddl: string;
    try {
      const definition = await store.fetchDefinition(conn, "view", item.name);
      ddl = definition.ddl?.trim() ?? "";
    } catch (err) {
      return unavailable(errorOf(err, t("구조를 불러오지 못했습니다")));
    }
    if (ddl === "") {
      return unavailable(t("정의가 없습니다"));
    }
    // PostgreSQL gives the SELECT alone.
    const create = /^create\b/i.test(ddl) ? ddl : `CREATE VIEW ${quoteIdentifier(item.name, dialect)} AS\n${ddl}`;
    return [create.replace(/;?\s*$/, ";")];
  }
  if (detail === null) {
    return unavailable(t("구조를 불러오지 못했습니다"));
  }
  if (detail.ddl !== null) {
    return [detail.ddl.trim().replace(/;?$/, ";")];
  }
  // Indexes follow the data and foreign keys all of it (see tableSections)
  // unless CREATE TABLE carries them (SQLite).
  const drafts = draftsFromDetail(detail);
  const created = createTableSql(
    dialect,
    item.name,
    dialect.keysInCreate ? drafts : { ...drafts, indexes: [], foreignKeys: [] },
  );
  return created.statements.length > 0
    ? created.statements.map((statement) => `${statement};`)
    : unavailable(created.errors.join("; "));
}

// The tables' structures, read together. `required`: a table whose
// structure can't be read ends the export (a table export's key, types and
// DDL come from it); otherwise it maps to nothing, and only the key and
// types of a result's source table are unknown.
async function detailsOf(
  conn: string,
  tables: string[],
  required: boolean,
  planning?: Pick<PendingExport, "prepare" | "signal">,
): Promise<Map<string, TableDetail>> {
  const unique = [...new Set(tables)];
  planning?.prepare(0, unique.length, null);
  const read = await store.fetchTableDetails(conn, unique, (done, name) => planning?.prepare(done, unique.length, name), planning?.signal);
  const details = new Map<string, TableDetail>();
  for (const name of unique) {
    const detail = read.get(name);
    if (detail !== undefined && !(detail instanceof Error)) {
      details.set(name, detail);
    } else if (required) {
      throw new Error(t("{table}의 구조를 읽지 못해 멈췄습니다: {error}", { table: name, error: errorOf(detail, t("구조를 불러오지 못했습니다")) }));
    }
  }
  return details;
}

// The tables' sections, each with its structure (key, types, DDL). For SQL,
// tables come parents first and views after them, and a created table's
// indexes follow its rows and its foreign keys all the rows: the servers'
// CREATE TABLE text carries neither, and this way self-references and
// cycles load too.
async function tableSections(
  conn: string,
  dialect: SqlDialect,
  format: ExportFormat,
  items: Item[],
  flags: ItemFlags[],
  columns: string[] | null,
  planning?: Pick<PendingExport, "prepare" | "signal">,
): Promise<Section[]> {
  const sql = format === "sql";
  const sections: Section[] = [];
  const foreign = new Map<string, TableDetailForeignKey[]>();
  const details = await detailsOf(
    conn,
    items.filter((item) => item.kind === "table").map((item) => item.name),
    true,
    planning,
  );
  for (const [index, item] of items.entries()) {
    const flag = flags[index];
    const detail = details.get(item.name) ?? null;
    const keys = detail?.foreign_keys ?? [];
    foreign.set(item.name, keys);
    sections.push({
      name: item.name,
      table: item.name,
      expected: detail?.row_count_estimate ?? 0,
      detail,
      drop: sql && flag.drop ? dropIfExistsSql(dialect, item.name, item.kind) : null,
      unlink: [],
      structure: sql && flag.structure ? () => structureSql(conn, dialect, item, detail) : null,
      data: !sql || flag.data,
      indexes: sql && flag.structure && detail !== null ? dumpIndexSql(dialect, item.name, detail) : [],
      foreignKeys:
        sql && flag.structure && !dialect.keysInCreate ? keys.map((fk) => foreignKeySql(dialect, item.name, fk)) : [],
      select: tableSelect(dialect, item, columns),
      names: columns ?? detail?.columns.map((column) => column.name) ?? [],
      ownSession: true,
      native: !sql && dialect.nativeExport === true,
      held: null,
    });
  }
  if (!sql) {
    return sections;
  }
  const byName = new Map(sections.map((section) => [section.name, section]));
  const parents = (name: string): string[] => (foreign.get(name) ?? []).map((fk) => fk.ref_table);
  const dropped = new Set(sections.filter((section) => section.drop !== null).map((section) => section.name));
  // Whether `to` is reachable from `from` through references among dropped tables.
  const reaches = (from: string, to: string, seen = new Set<string>()): boolean => {
    if (from === to) {
      return true;
    }
    seen.add(from);
    return parents(from).some((next) => dropped.has(next) && !seen.has(next) && reaches(next, to, seen));
  };
  for (const section of sections) {
    if (section.drop === null) {
      continue;
    }
    section.unlink = (foreign.get(section.name) ?? []).flatMap((fk) => {
      const closes = fk.ref_table !== section.name && dropped.has(fk.ref_table) && reaches(fk.ref_table, section.name);
      const statement = closes ? dropForeignKeySql(dialect, section.name, fk) : null;
      return statement === null ? [] : [statement];
    });
  }
  const tables = items.filter((item) => item.kind === "table").map((item) => item.name);
  const views = items.filter((item) => item.kind === "view").map((item) => item.name);
  return [...dependencyOrder(tables, parents), ...views].map((name) => byName.get(name) as Section);
}

interface ResultPick {
  label: string;
  result: GridResult;
  // The fields written, by index; null for all of them.
  pick: number[] | null;
  table: string;
}

// The results' sections. `server`: the server reads every row again, a
// data tab's under its filter and sort (`tab`) or a query's by running its
// SQL again; otherwise the page writes the rows it holds.
async function resultSections(
  conn: string,
  dialect: SqlDialect,
  entries: ResultPick[],
  tab: DataTab | null,
  server: boolean,
  planning?: Pick<PendingExport, "prepare" | "signal">,
): Promise<Section[]> {
  const sections: Section[] = [];
  const details = await detailsOf(
    conn,
    entries.flatMap((entry) => (entry.result.meta.sourceTable === null ? [] : [entry.result.meta.sourceTable])),
    false,
    planning,
  );
  for (const entry of entries) {
    const source = entry.result.meta.sourceTable;
    const detail = source === null ? null : (details.get(source) ?? null);
    const columns = entry.result.meta.columns;
    // The columns that only tell rows apart (ClickHouse's _part) aren't data.
    const identity = dialect.rowIdentity ?? [];
    const pick =
      entry.pick ??
      (columns.some((name) => identity.includes(name))
        ? columns.flatMap((name, index) => (identity.includes(name) ? [] : [index]))
        : null);
    const names = pick === null ? columns : pick.map((index) => columns[index]);
    let expected = entry.result.source.baseRowCount;
    let select: string | null = null;
    if (server && tab !== null) {
      select = dataTabSelect(dialect, tab, names);
      expected = countFor(tab, dialect) ?? expected;
    } else if (server) {
      select = entry.result.sql;
    }
    sections.push({
      name: entry.label,
      table: entry.table,
      expected,
      detail,
      drop: null,
      unlink: [],
      structure: null,
      data: true,
      indexes: [],
      foreignKeys: [],
      select,
      names,
      ownSession: server && tab !== null,
      native: false,
      held: server ? null : { source: entry.result.source, pick },
    });
  }
  return sections;
}

// ── The window ───────────────────────────────────────────────────────────

export function ExportModal({ target, meta, dialect, onClose, onRefreshSchema }: ExportModalProps) {
  const kind = meta.kind;
  const [opened] = useState(() => new Date());
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [csv, setCsv] = useState<CsvOptions>(() => {
    const settings = getSettings();
    return {
      header: settings.csvHeader,
      bom: false,
      delimiter: settings.csvDelimiter,
      quote: '"',
      lineBreak: "\r\n",
      decimal: ".",
      nullAsEmpty: true,
      lineBreakAsSpace: false,
    };
  });
  const [gzip, setGzip] = useState(false);
  // null: the suggested name, which follows what is picked.
  const [fileName, setFileName] = useState<string | null>(null);
  const [folder, setFolder] = useSaveFolder();
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  // Tables; until the views are listed a picked name's kind isn't known.
  const [views, setViews] = useState<string[]>([]);
  const [listed, setListed] = useState(() => target.mode !== "tables" || target.columnPick);
  const [checked, setChecked] = useState<Set<string>>(() =>
    new Set(target.mode === "tables" ? target.picked : []),
  );
  const [flags, setFlags] = useState<Record<string, ItemFlags>>({});
  const [query, setQuery] = useState("");
  // Results
  const [scope, setScope] = useState<"loaded" | "all">("loaded");
  const [which, setWhich] = useState<"current" | "every">("current");
  const [insertTable, setInsertTable] = useState(() =>
    target.mode === "results" ? (target.dataTab?.table ?? target.result.meta.sourceTable ?? "exported") : "",
  );
  // The fields checklist: a result's columns, or the one table's.
  const [fields, setFields] = useState<string[] | null>(() =>
    target.mode === "results" ? target.result.meta.columns : null,
  );
  // The columns that only tell rows apart (SqlDialect.rowIdentity) start
  // unchecked: they aren't the table's data.
  const [fieldOff, setFieldOff] = useState<Set<number>>(() => {
    const identity = dialect.rowIdentity ?? [];
    const columns = target.mode === "results" ? target.result.meta.columns : [];
    return new Set(columns.flatMap((name, index) => (identity.includes(name) ? [index] : [])));
  });

  const running = jobId !== null;
  const columnPick = target.mode === "tables" && target.columnPick;
  const pickedTable = target.mode === "tables" ? (target.picked[0] ?? null) : null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape" && !running) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [running, onClose]);

  useEffect(() => {
    if (jobId === null) {
      setJob(null);
      return;
    }
    return subscribeJobs((list) => setJob(list.find((entry) => entry.id === jobId) ?? null));
  }, [jobId]);

  useEffect(() => {
    if (target.mode !== "tables" || columnPick) {
      return;
    }
    let live = true;
    store
      .fetchObjects(target.conn)
      .then((objects) => {
        if (live) {
          setViews(objects.views);
          setListed(true);
        }
      })
      .catch(() => {
        // Tables still export; the list just has no views.
        if (live) {
          setListed(true);
        }
      });
    return () => {
      live = false;
    };
  }, [target.conn, target.mode, columnPick]);

  useEffect(() => {
    if (!columnPick || pickedTable === null) {
      return;
    }
    let live = true;
    store
      .fetchTableDetail(target.conn, pickedTable)
      .then((detail) => {
        if (live) {
          setFields(detail.columns.map((column) => column.name));
        }
      })
      .catch((err) => {
        if (live) {
          setError(errorOf(err, t("테이블 구조를 불러오지 못했습니다")));
          setFields([]);
        }
      });
    return () => {
      live = false;
    };
  }, [columnPick, pickedTable, target.conn]);

  const items: Item[] = useMemo(() => {
    if (target.mode !== "tables") {
      return [];
    }
    const tableSet = new Set(meta.tables);
    const all: Item[] = [
      ...meta.tables.map((name): Item => ({ name, kind: "table" })),
      ...views.filter((name) => !tableSet.has(name)).map((name): Item => ({ name, kind: "view" })),
    ];
    // A picked table neither list has (a system table, say) still shows.
    for (const name of target.picked) {
      if (!all.some((item) => item.name === name)) {
        all.push({ name, kind: "table" });
      }
    }
    return columnPick ? all.filter((item) => item.name === pickedTable) : all;
  }, [target, meta.tables, views, columnPick, pickedTable]);

  const chosen = items.filter((item) => checked.has(item.name));
  const results = target.mode === "results" ? (target.results ?? []) : [];
  const every = target.mode === "results" && which === "every" && results.length > 1;
  const showFields = columnPick || (target.mode === "results" && !every);
  const pick = fields === null ? null : fields.map((_, index) => index).filter((index) => !fieldOff.has(index));

  function flagsOf(item: Item): ItemFlags {
    return flags[item.name] ?? defaultFlags(item.kind);
  }

  const dataTab = target.mode === "results" ? target.dataTab : null;
  const current = target.mode === "results" ? target.result : null;
  const currentRerun = current !== null && rerunnable(current.sql, dialect);
  // A statement that changes data isn't run again, so rows past those loaded are out of reach.
  const allDisabled = current !== null && dataTab === null && current.meta.truncated && !currentRerun;
  // The server reads the rows and writes the file itself: tables, and every
  // row of a data tab or of a query it may run again. Rows only the page
  // holds are written here.
  const server =
    target.mode === "tables" ||
    (scope === "all" &&
      (every
        ? results.every((entry) => rerunnable(entry.result.sql, dialect))
        : dataTab !== null || (current !== null && current.meta.truncated && currentRerun)));

  const many = target.mode === "tables" ? chosen.length > 1 : every;
  // Several CSV or JSON files go into one zip; the server writes several
  // items as one workbook, a sheet each.
  const zipped = many && (format === "csv" || format === "json" || (format === "xlsx" && !server));
  const canGzip = format !== "xlsx" && !zipped;
  const extension = zipped ? ".zip" : `.${format}${canGzip && gzip ? ".gz" : ""}`;
  const suggested =
    target.mode === "tables"
      ? exportBaseName(chosen.length === 1 ? chosen[0].name : databaseName(meta), opened)
      : exportBaseName(target.title, opened);
  const base = fileName ?? suggested;

  let problem: string | null = null;
  if (target.mode === "tables") {
    if (!listed) {
      problem = t("목록을 불러오는 중…");
    } else if (chosen.length === 0) {
      problem = t("내보낼 항목을 고르세요");
    } else if (format === "sql" && chosen.every((item) => !Object.values(flagsOf(item)).some(Boolean))) {
      problem = t("구조·DROP·데이터 중 하나 이상을 고르세요");
    }
  }
  if (showFields && (pick === null || pick.length === 0)) {
    problem = fields === null ? t("필드를 불러오는 중…") : t("필드를 하나 이상 고르세요");
  }
  if (base.trim() === "") {
    problem = t("파일 이름을 입력하세요");
  } else if (safeFileName(base) !== base.trim()) {
    problem = t("파일 이름에 쓸 수 없는 문자가 있습니다");
  } else if (folder === null) {
    problem = t("저장 위치를 불러오는 중…");
  }

  function toggleChecked(names: string[], on: boolean): void {
    setChecked((prev) => {
      const next = new Set(prev);
      for (const name of names) {
        if (on) {
          next.add(name);
        } else {
          next.delete(name);
        }
      }
      return next;
    });
  }

  function setFlag(targets: Item[], key: FlagKey, on: boolean): void {
    setFlags((prev) => {
      const next = { ...prev };
      for (const item of targets) {
        next[item.name] = { ...(prev[item.name] ?? defaultFlags(item.kind)), [key]: on };
      }
      return next;
    });
  }

  // The results to write, each with its fields and INSERT target.
  function resultPicks(): ResultPick[] {
    if (target.mode !== "results") {
      return [];
    }
    if (every) {
      return results.map((entry) => ({
        label: entry.label,
        result: entry.result,
        pick: null,
        // The label is the UI's ("결과 1"); a table name comes from the result.
        table: entry.result.meta.sourceTable ?? "exported",
      }));
    }
    return [{ label: target.title, result: target.result, pick, table: insertTable.trim() || "exported" }];
  }

  async function start(): Promise<void> {
    if (running || problem !== null || folder === null) {
      return;
    }
    const conn = target.conn;
    const path = joinPath(folder, `${base.trim()}${extension}`);
    const setup: ExportSetup = {
      format,
      kind,
      dialect,
      csv,
      gzip: canGzip && gzip,
      dump: target.mode === "tables",
    };
    setError(null);
    if (server) {
      // The export dock shows it from here, the plan's reading of every
      // table's structure included; this window's work is done.
      const picks = resultPicks();
      const planning = beginServerExport(t("내보내기"), path, target.mode === "tables" ? chosen.length : picks.length, true);
      const picked = columnPick && fields !== null && pick !== null ? pick.map((index) => fields[index]) : null;
      const items = chosen;
      const itemFlags = chosen.map(flagsOf);
      onClose();
      try {
        const sections =
          target.mode === "tables"
            ? await tableSections(conn, dialect, format, items, itemFlags, picked, planning)
            : await resultSections(conn, dialect, picks, every ? null : dataTab, true, planning);
        planning.signal.throwIfAborted();
        const sql = format === "sql" ? await sqlText(setup, sections) : null;
        await planning.start(conn, serverPlan(setup, sections, sql, path));
      } catch (err) {
        planning.fail(err);
      }
      return;
    }
    const handle = startJob(t("내보내기"), `${base.trim()}${extension}`, 0, { cancellable: true });
    setJobId(handle.id);
    try {
      const sections = await resultSections(conn, dialect, resultPicks(), null, false);
      const blob = await pageFile(setup, sections, handle);
      handle.signal.throwIfAborted();
      const saved = await savePageFile(path, blob);
      if (saved === null) {
        // The user kept the file that was there.
        cancelJob(handle.id);
        if (mountedRef.current) {
          setJobId(null);
        }
        return;
      }
      handle.finish(saved);
      if (mountedRef.current) {
        onClose();
      } else {
        store.setInfo(t("내보내기를 마쳤습니다: {file}", { file: saved }));
      }
    } catch (err) {
      if (handle.signal.aborted) {
        return;
      }
      const message = errorOf(err, t("내보내기에 실패했습니다"));
      handle.fail(message);
      if (mountedRef.current) {
        setError(message);
        setJobId(null);
      } else {
        notifyError(message);
      }
    }
  }

  function stop(): void {
    if (jobId !== null) {
      cancelJob(jobId);
      setJobId(null);
    }
  }

  function renderItems() {
    const lower = query.trim().toLowerCase();
    const shown = lower === "" ? items : items.filter((item) => item.name.toLowerCase().includes(lower));
    const sql = format === "sql";
    const groups: { kind: ItemKind; label: string; items: Item[] }[] = [
      { kind: "table", label: t("테이블"), items: shown.filter((item) => item.kind === "table") },
      { kind: "view", label: t("뷰"), items: shown.filter((item) => item.kind === "view") },
    ];
    return (
      <div className={`export-items${sql ? " sql" : ""}`}>
        {groups
          .filter((group) => group.items.length > 0)
          .map((group) => {
            const names = group.items.map((item) => item.name);
            const on = names.filter((name) => checked.has(name)).length;
            return (
              <div className="export-group" key={group.kind}>
                <div className="export-item head">
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={on === names.length}
                      ref={(input) => {
                        if (input !== null) {
                          input.indeterminate = on > 0 && on < names.length;
                        }
                      }}
                      disabled={running || columnPick}
                      onChange={(event) => toggleChecked(names, event.target.checked)}
                    />
                    <span>{group.label}</span>
                    <span className="panel-count">{`${on} / ${names.length}`}</span>
                  </label>
                  {sql
                    ? FLAG_COLUMNS.map((column) => {
                        const all = group.items.every((item) => flagsOf(item)[column.key]);
                        return (
                          <label className="export-flag" key={column.key} title={t(column.label)}>
                            <span>{t(column.label)}</span>
                            <input
                              type="checkbox"
                              checked={all}
                              disabled={running}
                              onChange={(event) => setFlag(group.items, column.key, event.target.checked)}
                            />
                          </label>
                        );
                      })
                    : null}
                </div>
                {group.items.map((item) => {
                  const itemFlags = flagsOf(item);
                  return (
                    <div className="export-item" key={item.name}>
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={checked.has(item.name)}
                          disabled={running || columnPick}
                          onChange={(event) => toggleChecked([item.name], event.target.checked)}
                        />
                        <span className="mono export-item-name" title={item.name}>
                          {item.name}
                        </span>
                      </label>
                      {sql
                        ? FLAG_COLUMNS.map((column) => (
                            <label className="export-flag" key={column.key}>
                              <input
                                type="checkbox"
                                aria-label={`${item.name} ${t(column.label)}`}
                                checked={itemFlags[column.key]}
                                disabled={running}
                                onChange={(event) => setFlag([item], column.key, event.target.checked)}
                              />
                            </label>
                          ))
                        : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        {items.length === 0 ? <div className="panel-empty-inline">{t("테이블이 없습니다")}</div> : null}
      </div>
    );
  }

  function renderFields() {
    if (fields === null) {
      return <div className="panel-empty-inline">{t("필드를 불러오는 중…")}</div>;
    }
    return (
      <section className="export-section">
        <div className="section-title">
          {t("필드")}
          <span className="panel-count">{`${fields.length - fieldOff.size} / ${fields.length}`}</span>
          <span className="spacer" />
          <button type="button" className="link-button" disabled={running} onClick={() => setFieldOff(new Set())}>
            {t("모두 선택")}
          </button>
          <button
            type="button"
            className="link-button"
            disabled={running}
            onClick={() => setFieldOff(new Set(fields.map((_, index) => index)))}
          >
            {t("모두 해제")}
          </button>
        </div>
        <div className="export-fields">
          {fields.map((name, index) => (
            <label className="check-row" key={`${index}:${name}`}>
              <input
                type="checkbox"
                checked={!fieldOff.has(index)}
                disabled={running}
                onChange={(event) =>
                  setFieldOff((prev) => {
                    const next = new Set(prev);
                    if (event.target.checked) {
                      next.delete(index);
                    } else {
                      next.add(index);
                    }
                    return next;
                  })
                }
              />
              <span className="mono export-item-name" title={name}>
                {name}
              </span>
            </label>
          ))}
        </div>
      </section>
    );
  }

  function renderResultScope() {
    if (current === null) {
      return null;
    }
    const loadedLabel = dataTab
      ? t("현재 페이지 ({count}행)", { count: current.meta.rowCount.toLocaleString(uiLocale()) })
      : t("로드된 행 ({count}행)", { count: current.meta.rowCount.toLocaleString(uiLocale()) });
    let allHelp: string;
    if (every) {
      allHelp = server
        ? t("결과마다 SQL을 다시 실행해 모든 행을 서버가 파일에 바로 씁니다")
        : t("데이터를 바꾸는 문장이 있어 다시 실행하지 않고 로드된 행을 씁니다");
    } else if (dataTab !== null) {
      allHelp = t("필터·정렬을 적용한 모든 행을 서버가 파일에 바로 씁니다. 행 수 제한이 없습니다.");
    } else if (!current.meta.truncated) {
      allHelp = t("결과의 모든 행이 이미 로드되어 있습니다");
    } else if (currentRerun) {
      allHelp = t("SQL을 다시 실행해 모든 행을 서버가 파일에 바로 씁니다. 행 수 제한이 없습니다.");
    } else {
      allHelp = t("데이터를 바꾸는 문장은 다시 실행하지 않습니다");
    }
    return (
      <>
        {results.length > 1 ? (
          <section className="export-section">
            <div className="section-title">{t("결과")}</div>
            <label className="check-row">
              <input
                type="radio"
                name="export-which"
                checked={which === "current"}
                disabled={running}
                onChange={() => setWhich("current")}
              />
              <span>{t("현재 결과")}</span>
            </label>
            <label className="check-row">
              <input
                type="radio"
                name="export-which"
                checked={which === "every"}
                disabled={running}
                onChange={() => setWhich("every")}
              />
              <span>{t("모든 탭 결과 ({count}개)", { count: results.length })}</span>
            </label>
          </section>
        ) : null}
        <section className="export-section">
          <div className="section-title">{t("범위")}</div>
          <label className="check-row">
            <input
              type="radio"
              name="export-scope"
              checked={scope === "loaded"}
              disabled={running}
              onChange={() => setScope("loaded")}
            />
            <span>{every ? t("로드된 행") : loadedLabel}</span>
          </label>
          <label className="check-row">
            <input
              type="radio"
              name="export-scope"
              checked={scope === "all"}
              disabled={running || (!every && allDisabled)}
              onChange={() => setScope("all")}
            />
            <span>{dataTab && !every ? t("모든 행 (필터·정렬 적용)") : t("모든 행 (SQL 다시 실행)")}</span>
          </label>
          <p className="helper">{allHelp}</p>
        </section>
      </>
    );
  }

  function renderOptions() {
    // Several files go into a zip, which compresses already.
    const gzipRow = canGzip ? (
      <label className="check-row">
        <input type="checkbox" checked={gzip} disabled={running} onChange={(event) => setGzip(event.target.checked)} />
        <span>{`${t("Gzip으로 압축")} (.${format}.gz)`}</span>
      </label>
    ) : null;
    if (format === "csv") {
      const set = (patch: Partial<CsvOptions>) => setCsv((prev) => ({ ...prev, ...patch }));
      return (
        <div className="export-options-grid">
          <label className="field">
            <span>{t("구분자")}</span>
            <Select value={csv.delimiter} disabled={running} onChange={(event) => set({ delimiter: event.target.value })}>
              <option value=",">{t("쉼표 (,)")}</option>
              <option value=";">{t("세미콜론 (;)")}</option>
              <option value={"\t"}>{t("탭")}</option>
              <option value="|">{t("파이프 (|)")}</option>
            </Select>
          </label>
          <label className="field">
            <span>{t("따옴표")}</span>
            <Select value={csv.quote} disabled={running} onChange={(event) => set({ quote: event.target.value })}>
              <option value={'"'}>{t('큰따옴표 (")')}</option>
              <option value="'">{t("작은따옴표 (')")}</option>
              <option value="">{t("없음")}</option>
            </Select>
          </label>
          <label className="field">
            <span>{t("줄바꿈")}</span>
            <Select value={csv.lineBreak} disabled={running} onChange={(event) => set({ lineBreak: event.target.value })}>
              <option value={"\r\n"}>CRLF (\r\n)</option>
              <option value={"\n"}>LF (\n)</option>
              <option value={"\r"}>CR (\r)</option>
            </Select>
          </label>
          <label className="field">
            <span>{t("소수점")}</span>
            <Select value={csv.decimal} disabled={running} onChange={(event) => set({ decimal: event.target.value })}>
              <option value=".">{t("마침표 (.)")}</option>
              <option value=",">{t("쉼표 (,)")}</option>
            </Select>
          </label>
          <div className="export-checks">
            <label className="check-row">
              <input
                type="checkbox"
                checked={csv.header}
                disabled={running}
                onChange={(event) => set({ header: event.target.checked })}
              />
              <span>{t("첫 줄에 필드 이름 쓰기")}</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={csv.nullAsEmpty !== false}
                disabled={running}
                onChange={(event) => set({ nullAsEmpty: event.target.checked })}
              />
              <span>{t("NULL을 빈 값으로")}</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={csv.lineBreakAsSpace === true}
                disabled={running}
                onChange={(event) => set({ lineBreakAsSpace: event.target.checked })}
              />
              <span>{t("값 안의 줄바꿈을 공백으로")}</span>
            </label>
            {dialect.nativeExport === true ? (
              <label
                className="check-row"
                title={t("끄면 데이터베이스가 쓰는 모양(예: ['a','b'])으로, 켜면 그리드처럼 JSON(예: [\"a\",\"b\"])으로 씁니다")}
              >
                <input
                  type="checkbox"
                  checked={csv.nestedJson === true}
                  disabled={running}
                  onChange={(event) => set({ nestedJson: event.target.checked })}
                />
                <span>{t("배열·맵·튜플을 JSON으로")}</span>
              </label>
            ) : null}
            <label className="check-row">
              <input
                type="checkbox"
                checked={csv.bom}
                disabled={running}
                onChange={(event) => set({ bom: event.target.checked })}
              />
              <span>{t("UTF-8 BOM (Excel에서 한글이 깨지지 않게)")}</span>
            </label>
            {gzipRow}
          </div>
        </div>
      );
    }
    if (format === "json") {
      return (
        <div className="export-checks">
          <p className="helper">{t("행마다 필드 이름을 키로 하는 객체의 배열로 씁니다")}</p>
          {gzipRow}
        </div>
      );
    }
    if (format === "xlsx") {
      return (
        <p className="helper">
          {server
            ? t("항목마다 시트 하나씩, .xlsx 파일 하나에 씁니다. 시트 하나에 1,048,576행이 넘으면 다음 시트로 이어집니다.")
            : t("항목마다 .xlsx 파일 하나를 씁니다. 시트 하나에 1,048,576행이 넘으면 다음 시트로 이어집니다.")}
        </p>
      );
    }
    return (
      <div className="export-checks">
        {target.mode === "results" && !every ? (
          <label className="field">
            <span>{t("INSERT 대상 테이블")}</span>
            <input
              value={insertTable}
              disabled={running}
              spellCheck={false}
              onChange={(event) => setInsertTable(event.target.value)}
            />
          </label>
        ) : null}
        {target.mode === "tables" ? (
          <p className="helper">{t("항목마다 구조(CREATE), DROP, 데이터(INSERT)를 고릅니다. 모든 항목이 SQL 파일 하나에 들어갑니다.")}</p>
        ) : (
          <p className="helper">{t("행을 INSERT 문으로 씁니다. 모든 결과가 SQL 파일 하나에 들어갑니다.")}</p>
        )}
        {gzipRow}
      </div>
    );
  }

  const progress = job !== null && job.status === "running" ? job : null;
  const percent =
    progress !== null && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null;

  return (
    <div className="modal-backdrop" onClick={() => (running ? undefined : onClose())}>
      <div className="modal export-window" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <span className="modal-title">{target.mode === "tables" ? t("테이블 내보내기") : t("결과 내보내기")}</span>
          <span className="modal-path">
            {target.mode === "tables" ? `${kind} · ${databaseName(meta)}` : target.title}
          </span>
        </div>
        <div className="export-format-tabs" role="tablist">
          <div className="segmented">
            {FORMATS.map((entry) => (
              <button
                type="button"
                role="tab"
                key={entry.value}
                aria-selected={format === entry.value}
                className={format === entry.value ? "active" : ""}
                disabled={running}
                onClick={() => setFormat(entry.value)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>
        <div className="export-panes">
          <div className="export-pane export-pick">
            {target.mode === "tables" ? (
              <>
                {columnPick ? (
                  <div className="section-title">
                    <span className="mono">{pickedTable}</span>
                  </div>
                ) : (
                  <div className="export-search">
                    <SearchIcon size={11} />
                    <input
                      value={query}
                      placeholder={t("테이블·뷰 검색")}
                      spellCheck={false}
                      disabled={running}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </div>
                )}
                {columnPick ? renderFields() : renderItems()}
              </>
            ) : (
              <>
                {renderResultScope()}
                {showFields ? renderFields() : null}
              </>
            )}
          </div>
          <div className="export-pane export-settings">
            <div className="section-title">{t("{format} 옵션", { format: FORMATS.find((entry) => entry.value === format)?.label ?? "" })}</div>
            {renderOptions()}
          </div>
        </div>
        <div className="export-file">
          <SaveLocation
            folder={folder}
            name={base}
            extension={extension}
            disabled={running}
            onFolder={setFolder}
            onName={setFileName}
          />
          {zipped ? <p className="helper">{t("항목마다 파일 하나씩 담은 ZIP 하나로 저장합니다")}</p> : null}
          {progress !== null ? (
            <div className="export-progress">
              <div className="job-bar">
                <div className="job-bar-fill" style={{ width: `${percent ?? 5}%` }} />
              </div>
              <span className="helper">
                {progress.detail}
                {progress.total > 0
                  ? ` — ${progress.done.toLocaleString(uiLocale())} / ${progress.total.toLocaleString(uiLocale())}`
                  : ""}
              </span>
            </div>
          ) : null}
          {error ? (
            <ErrorNotice
              error={error}
              context="export"
              onFix={{
                "refresh-schema": () => {
                  // The failure was about the old list; the new one replaces it.
                  setError(null);
                  onRefreshSchema();
                },
              }}
            />
          ) : null}
          {problem !== null && !running ? <p className="helper">{problem}</p> : null}
        </div>
        <div className="modal-foot">
          <span className="spacer" />
          {running ? (
            <>
              <button type="button" onClick={stop}>
                {t("중지")}
              </button>
              <button type="button" className="primary" onClick={onClose}>
                {t("백그라운드에서 계속")}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={onClose}>
                {t("닫기")}
              </button>
              <button type="button" className="primary" disabled={problem !== null} onClick={() => void start()}>
                {t("내보내기")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
