import { moveItem, movedIndex } from "./grid/columnMove";
import type { PkPair, StagedExpr, WindowedRowSource } from "./grid/windowSource";
import { cellToString } from "./rowOps";
import {
  TablePeekSocket,
  TablePeekSocketError,
  type ConsoleUpdate,
  type LinkState,
  type QueryMeta,
  type SeenValue,
} from "./net/socket";
import type { DefinitionKind } from "./sqlTools";
import type { Lexing } from "./sqlSplit";
import type { InstalledFont } from "./fonts";
import { t } from "./i18n";
import { appErrorFromBody, toAppError, type AppError, type UndoReport } from "./errorHelp";
// The TX controls' failures belong to no tab: they go to the error toasts.
import { notifyError } from "./components/ErrorNotice";
import { capabilitiesOf, engineById, type Capabilities, type EngineDescriptor, type FieldValue } from "./engines";
import { authToken as tokenValue } from "./token";
import { stringifyJson } from "./engines/mongodb/bson";

export interface EngineMeta {
  // The engine's id.
  kind: string;
  path: string | null;
  demo: boolean;
  tables: string[];
  // What this connection can actually do; absent from servers that predate it.
  capabilities?: Capabilities;
}

export interface FsEntry {
  name: string;
  path: string;
  kind: "dir" | "file";
  size: number | null;
}

export interface FsListing {
  path: string;
  parent: string | null;
  entries: FsEntry[];
}

export interface PathStat {
  path: string;
  exists: boolean;
  is_file: boolean;
  readable: boolean;
}

export interface TableSchemaColumn {
  name: string;
  decl_type: string | null;
  not_null: boolean;
  pk: boolean;
}

export interface TableSchema {
  name: string;
  columns: TableSchemaColumn[];
}

// A foreign key: `table`(`columns`) refers to `ref_table`(`ref_columns`),
// tables named as /api/schema names them.
export interface Relation {
  table: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
}

export interface TableDetailColumn {
  name: string;
  decl_type: string | null;
  not_null: boolean;
  pk: boolean;
  default: string | null;
  // An enum's (or MySQL set's) labels, in order, when the driver knows them.
  enum_values?: string[];
  // How the column numbers new rows by itself, where the engine says:
  // PostgreSQL's "always", "by default" and "serial", SQL Server's
  // "IDENTITY(seed,increment)".
  identity?: string | null;
}

export interface TableDetailIndex {
  name: string;
  unique: boolean;
  primary: boolean;
  columns: string[];
  // The engine's own statement for the index (PostgreSQL, CockroachDB, SQLite).
  definition?: string;
  // A partial (filtered) index's predicate, without WHERE.
  where?: string;
  // The key parts in order (PostgreSQL, CockroachDB, MySQL, SQL Server): a
  // column, with MySQL's prefix length, or an expression; descending or not.
  parts?: { column?: string; expression?: string; prefix_length?: number; descending?: boolean }[];
  // Non-key columns the index carries (INCLUDE).
  included?: string[];
}

export interface TableDetailForeignKey {
  name: string;
  columns: string[];
  ref_table: string;
  ref_columns: string[];
}

// A trigger on a table; the statement that makes it, when the driver gives it.
export interface TableDetailTrigger {
  name: string;
  timing?: string | null;
  event?: string | null;
  definition: string | null;
}

export interface TableDetail {
  name: string;
  schema: string | null;
  row_count_estimate: number | null;
  // Total of data and indexes; the parts and the comment when the driver knows them.
  size_bytes: number | null;
  data_bytes?: number | null;
  index_bytes?: number | null;
  comment?: string | null;
  columns: TableDetailColumn[];
  indexes: TableDetailIndex[];
  foreign_keys: TableDetailForeignKey[];
  ddl: string | null;
  // Absent from servers that predate it.
  triggers?: TableDetailTrigger[];
  // How the table is stored, where the engine says more than its columns
  // (ClickHouse's engine, ORDER BY, PARTITION BY, TTL); absent when nothing.
  properties?: { name: string; value: string }[];
}

export interface ServerSession {
  id: string;
  user: string | null;
  database: string | null;
  state: string | null;
  query: string | null;
  elapsed_ms: number | null;
  is_current: boolean;
}

export interface ServerInfo {
  driver: string;
  version: string | null;
  database: string | null;
  encoding: string | null;
  uptime: string | null;
  size_bytes: number | null;
  sessions: ServerSession[] | null;
  can_kill: boolean;
  // Document stores: "standalone", "replica_set", "sharded"…, and the host it reached.
  topology?: string | null;
  host?: string | null;
}

export interface ObjectList {
  views: string[];
  functions: string[];
  triggers: string[];
  sequences: string[];
  procedures: string[];
  // Left out by the server where the engine has none.
  materialized_views?: string[];
  dictionaries?: string[];
  types?: string[];
  aggregates?: string[];
  synonyms?: string[];
  packages?: string[];
}

export interface DefinitionDetail {
  name: string;
  kind: string;
  ddl: string | null;
}

// An engine's connection settings, keyed by its form's field keys (see the
// engine's `connection.fields`), e.g. { host, port, user, database, ssl_mode }.
export type ConnConfig = Record<string, FieldValue>;

export interface SshInput {
  host: string;
  port: number;
  user: string;
  password?: string;
  private_key_path?: string;
}

export interface HttpTunnelInput {
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export interface ConnectInput {
  // The engine's id.
  driver: string;
  config: ConnConfig;
  ssh?: SshInput;
  http_tunnel?: HttpTunnelInput;
}

export interface SavedSsh {
  host: string;
  port: number;
  user: string;
  private_key_path?: string;
}

export interface SavedHttpTunnel {
  host: string;
  port: number;
  username?: string;
}

// A saved profile as the server lists it: its settings without the secrets,
// which stay in the keychain (`has_password` tells whether one is kept).
export interface SavedConnection {
  id: string;
  name: string;
  driver: string;
  config: ConnConfig;
  ssh?: SavedSsh;
  http_tunnel?: SavedHttpTunnel;
  persist_password: boolean;
  has_password: boolean;
  last_used?: number;
}

export interface ConnSummary {
  id: string;
  label: string;
  saved_id?: string;
  is_default: boolean;
  kind: string;
  path?: string | null;
  demo: boolean;
  table_count: number;
  // This connection's own safe mode; null when the app-wide default applies.
  safe_mode?: number | null;
}

export interface LiveConn {
  conn: string;
  meta: EngineMeta;
}

// One statement run from the editor, or made by a change committed from the
// grid, structure or user views, on a connection; `at` is in seconds.
export interface HistoryEntry {
  id: string;
  sql: string;
  at: number;
  ms: number;
  ok: boolean;
  rows: number;
  error?: string;
}

// A saved query (the sidebar's "Queries"), shared by every connection.
export interface Favorite {
  id: string;
  name: string;
  sql: string;
  keyword?: string | null;
  folder?: string | null;
  // Unix seconds.
  created_at: number;
  updated_at: number;
}

export interface FavoriteFolder {
  id: string;
  name: string;
  created_at: number;
}

export interface FavoriteChanges {
  name?: string;
  sql?: string;
  keyword?: string | null;
  folder?: string | null;
}

export interface GridResult {
  queryId: string;
  sql: string;
  meta: QueryMeta;
  source: WindowedRowSource;
  conn: string;
}

export type Status = "idle" | "running" | "error";
export type Connection = "connecting" | "open" | "closed";
export type TxState = "none" | "active";

// Whether this page can reach the TablePeek server: "down" while neither REST
// nor the socket gets through (retried by itself), "restarted" when the server
// answers but no longer knows this page's token (it was started again).
export type ServerReach = "up" | "down" | "restarted";

export interface ServerState {
  reach: ServerReach;
  // When the next automatic try starts (ms since the epoch), while "down".
  retryAt: number | null;
  checking: boolean;
  // Counts the returns from "down": panels read again on a change.
  epoch: number;
}

// A batch of staged changes that failed at one row (and cell, for an edit):
// the grid marks it until the changes are applied, discarded or replaced.
export interface EditFailure {
  result: GridResult;
  row: number;
  col: number | null;
  error: AppError;
}

export interface StoreState {
  status: Status;
  // The error of the tab in front (its run, reload or apply); each tab keeps
  // its own, and errors outside a tab go to the error toasts instead.
  error: AppError | null;
  editFailure: EditFailure | null;
  info: string | null;
  meta: EngineMeta | null;
  result: GridResult | null;
  connection: Connection;
  tx: TxState;
  connId: string | null;
  tabId: string | null;
  // The system's file dialog was asked for and isn't on screen yet.
  filePickOpening: boolean;
  server: ServerState;
}

export interface TabSnapshot {
  id: string;
  sql: string;
  source: WindowedRowSource | null;
  meta: QueryMeta | null;
  info: string | null;
  error: AppError | null;
}

export type QueryOutcome =
  | { kind: "ok"; result: GridResult }
  | { kind: "cancelled" }
  | { kind: "error"; error: AppError };

const UNKNOWN_ERROR = "알 수 없는 오류가 발생했습니다";
const NETWORK_ERROR = "서버에 연결할 수 없습니다";
const QUERY_WINDOW = 1000;
const CANCELLED_INFO = "쿼리가 취소되었습니다";

let state: StoreState = {
  status: "idle",
  error: null,
  editFailure: null,
  info: null,
  meta: null,
  result: null,
  connection: "closed",
  tx: "none",
  connId: null,
  tabId: null,
  filePickOpening: false,
  server: { reach: "up", retryAt: null, checking: false, epoch: 0 },
};

const listeners = new Set<() => void>();

function setState(patch: Partial<StoreState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

function errorOf(error: unknown): AppError {
  return toAppError(error, t(UNKNOWN_ERROR));
}

// A failed REST call, with what the server said about it (see AppError).
export class ApiRequestError extends Error {
  readonly code: string;
  readonly sqlstate?: string;
  readonly position?: AppError["position"];
  readonly server_code?: number;
  readonly code_name?: string;
  readonly details?: unknown;
  readonly raw?: string;

  constructor(error: AppError) {
    super(error.message);
    this.code = error.code;
    this.sqlstate = error.sqlstate;
    this.position = error.position;
    this.server_code = error.server_code;
    this.code_name = error.code_name;
    this.details = error.details;
    this.raw = error.raw;
  }
}

export type MissingSecret = "db" | "ssh" | "http";

// Which stored secret the server needs typed in, if that is why a connect failed.
export function missingSecretOf(error: unknown): MissingSecret | null {
  if (!(error instanceof ApiRequestError)) {
    return null;
  }
  switch (error.code) {
    case "password_required":
      return "db";
    case "ssh_password_required":
      return "ssh";
    case "http_password_required":
      return "http";
    default:
      return null;
  }
}

function networkError(): ApiRequestError {
  return new ApiRequestError({ code: "network", message: t(NETWORK_ERROR) });
}

// A request that reached nothing marks the server down; one refused for its
// token marks it restarted. Every REST call (and the Mongo workbench's) goes
// through here, so the app banner is the one place that says so.
async function serverFetch(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        "content-type": "application/json",
        "x-tablepeek-token": tokenValue,
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    // An aborted request (a cancelled export, say) says nothing about the server.
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    serverUnreachable();
    throw networkError();
  }
  if (response.status === 401) {
    serverRestarted();
  } else if (state.server.reach !== "up") {
    serverReached();
  }
  return response;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await serverFetch(path, init);
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    throw new ApiRequestError(appErrorFromBody(body, response.status));
  }
  return body as T;
}

// Waits between automatic tries while the server is down, growing to the last.
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000];
let retryTimer: number | undefined;
let retryCount = 0;

function setServer(patch: Partial<ServerState>): void {
  setState({ server: { ...state.server, ...patch } });
}

function serverUnreachable(): void {
  if (state.server.reach === "restarted") {
    return;
  }
  if (state.server.reach === "up") {
    retryCount = 0;
    setServer({ reach: "down" });
  }
  if (retryTimer === undefined && !state.server.checking) {
    scheduleRetry();
  }
}

function scheduleRetry(): void {
  const delay = RETRY_DELAYS_MS[Math.min(retryCount, RETRY_DELAYS_MS.length - 1)];
  retryCount += 1;
  retryTimer = window.setTimeout(() => void reconnect(), delay);
  setServer({ retryAt: Date.now() + delay });
}

function serverRestarted(): void {
  window.clearTimeout(retryTimer);
  retryTimer = undefined;
  if (state.server.reach !== "restarted") {
    setServer({ reach: "restarted", retryAt: null, checking: false });
  }
}

function serverReached(): void {
  window.clearTimeout(retryTimer);
  retryTimer = undefined;
  retryCount = 0;
  if (state.server.reach === "down") {
    setServer({ reach: "up", retryAt: null, checking: false, epoch: state.server.epoch + 1 });
  }
}

// One try at the server now (the banner's 다시 연결, or the timer): a cheap
// authenticated call, then the socket.
async function reconnect(): Promise<void> {
  if (state.server.reach !== "down" || state.server.checking) {
    return;
  }
  window.clearTimeout(retryTimer);
  retryTimer = undefined;
  setServer({ checking: true, retryAt: null });
  try {
    // Any reply marks the server reached (or restarted); then the socket.
    await serverFetch("/api/engines");
    await ensureSocket().connect();
  } catch {
    // Still down: the next try is planned below.
  }
  setServer({ checking: false });
  // Read afresh: the awaits above moved it.
  if (getState().server.reach === "down" && retryTimer === undefined) {
    scheduleRetry();
  }
}

// The address the restarted server printed (or just its token): this page
// opens again with it.
function openNewAddress(text: string): boolean {
  const trimmed = text.trim();
  let next: string | null = null;
  try {
    next = new URL(trimmed).searchParams.get("token");
  } catch {
    next = /^[0-9a-f]{16,}$/i.test(trimmed) ? trimmed : null;
  }
  if (next === null || next === "") {
    return false;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("token", next);
  window.location.assign(url.toString());
  return true;
}

let socket: TablePeekSocket | null = null;
let activeRunner: (() => void) | null = null;

function ensureSocket(): TablePeekSocket {
  if (!socket) {
    const created = new TablePeekSocket(tokenValue);
    created.onStatus((status) => {
      setState({ connection: status });
      if (status === "closed") {
        serverUnreachable();
      }
    });
    created.onRowChange((change) => {
      if (change.invalidate) {
        const resultConn = state.result?.conn ?? null;
        if (
          change.conn !== null &&
          resultConn !== null &&
          change.conn !== resultConn
        ) {
          return;
        }
        activeRunner?.();
      }
    });
    socket = created;
  }
  return socket;
}

function token(): string {
  return tokenValue;
}

function getState(): StoreState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function refreshMeta(conn: string): Promise<EngineMeta> {
  return api<EngineMeta>(`/api/meta?conn=${encodeURIComponent(conn)}`);
}

const resultCache = new WeakMap<WindowedRowSource, GridResult>();
const inflight = new Set<string>();

function showSnapshot(conn: string, snapshot: TabSnapshot): void {
  let result: GridResult | null = null;
  if (snapshot.source !== null && snapshot.meta !== null) {
    const cached = resultCache.get(snapshot.source);
    if (cached) {
      result = cached;
    } else {
      result = {
        queryId: snapshot.meta.id,
        sql: snapshot.sql,
        meta: snapshot.meta,
        source: snapshot.source,
        conn,
      };
      resultCache.set(snapshot.source, result);
    }
  }
  const status: Status = inflight.has(conn)
    ? "running"
    : snapshot.error !== null
      ? "error"
      : "idle";
  setState({
    connId: conn,
    tabId: snapshot.id,
    result,
    info: snapshot.info,
    error: snapshot.error,
    // A failed apply's mark belongs to the rows it failed on.
    editFailure: state.editFailure?.result === result ? state.editFailure : null,
    status,
  });
}

// A result's column moved from `from` to index `to` (dragged in the grid), as
// if it had been read that way: the source moves its rows and staged changes,
// and the result to show from now on carries a meta in the same order, so
// every column index (an edit's, a key's, the grid's) still means the same
// column. Results kept elsewhere for the same source are the caller's to swap.
function moveResultColumn(result: GridResult, from: number, to: number): GridResult {
  const { source, meta } = result;
  source.moveColumn(from, to);
  const kinds = meta.columnKinds;
  const columnKinds = kinds === undefined ? undefined : meta.columns.map((_, index) => kinds[index] ?? null);
  if (columnKinds !== undefined) {
    moveItem(columnKinds, from, to);
  }
  const moved: GridResult = { ...result, meta: { ...meta, columns: source.columns, columnKinds } };
  resultCache.set(source, moved);
  if (state.result === result) {
    const failure = state.editFailure;
    setState({
      result: moved,
      editFailure:
        failure?.result === result
          ? { ...failure, result: moved, col: failure.col === null ? null : movedIndex(failure.col, from, to) }
          : failure,
    });
  }
  return moved;
}

// A result to show from now on with its rows in another order, read from
// `source` (WindowedRowSource.sorted). Results kept elsewhere are the caller's
// to swap, as for a moved column.
function resortResult(result: GridResult, source: WindowedRowSource): GridResult {
  const sorted: GridResult = { ...result, source };
  resultCache.set(source, sorted);
  if (state.result === result) {
    setState({ result: sorted, editFailure: null });
  }
  return sorted;
}

async function runQuery(
  conn: string,
  sql: string,
  maxRows: number,
  ownerId?: string,
  // True for statements the user ran from the editor, which go into history.
  record = false,
  // The rest of an earlier read's rows (QueryMeta.nextPage), on an engine
  // that pages by the server's token.
  page?: string,
): Promise<QueryOutcome> {
  inflight.add(conn);
  if (state.connId === conn) {
    setState({ status: "running", error: null, editFailure: null, info: null });
  }
  const isView = (): boolean =>
    state.connId === conn && (ownerId === undefined || state.tabId === ownerId);
  try {
    const { meta, source, queryId } = await ensureSocket().query(conn, sql, {
      maxRows,
      window: QUERY_WINDOW,
      history: record,
      page,
    });
    const result: GridResult = { queryId, sql, meta, source, conn };
    resultCache.set(source, result);
    inflight.delete(conn);
    followTx(conn, meta.inTx);
    txEnded(conn, ownerId, meta.txEnded, meta.invalidated);
    if (isView()) {
      setState({ status: "idle", error: null, editFailure: null, info: null, result });
    } else if (state.connId === conn) {
      setState({ status: "idle" });
    }
    return { kind: "ok", result };
  } catch (error) {
    inflight.delete(conn);
    if (error instanceof TablePeekSocketError) {
      followTx(conn, error.inTx);
      txEnded(conn, ownerId, error.txEnded, error.invalidated);
    }
    if (error instanceof TablePeekSocketError && error.cancelled) {
      if (isView()) {
        setState({ status: "idle", error: null, editFailure: null, info: t(CANCELLED_INFO) });
      } else if (state.connId === conn) {
        setState({ status: "idle" });
      }
      return { kind: "cancelled" };
    }
    const message = errorOf(error);
    if (isView()) {
      setState({ status: "error", error: message, editFailure: null, info: null });
    } else if (state.connId === conn) {
      setState({ status: "idle" });
    }
    return { kind: "error", error: message };
  }
}

// A statement from the editor ended the transaction: the other tabs' rows on
// this connection may hold what was rolled back (or be gone on the server).
function txEnded(
  conn: string,
  ownerId: string | undefined,
  ended: "committed" | "rolledback" | undefined,
  invalidated: boolean | undefined,
): void {
  if (ended === undefined && invalidated !== true) {
    return;
  }
  window.dispatchEvent(
    new CustomEvent("tablepeek:tx-ended", {
      detail: { conn, ownerId: ownerId ?? null, rolledBack: ended === "rolledback", invalidated: invalidated === true },
    }),
  );
}

// The TX controls follow BEGIN, COMMIT and ROLLBACK typed in the editor too.
function followTx(conn: string, inTx: boolean | undefined): void {
  // A job's transaction (an import's) is its own: it never becomes the user's.
  if (inTx === undefined || state.connId !== conn || inOwnTx(conn)) {
    return;
  }
  const tx: TxState = inTx ? "active" : "none";
  if (state.tx !== tx) {
    setState({ tx });
    // A transaction the editor committed files its held changes in History.
    if (tx === "none") {
      historyChanged(conn);
    }
  }
}

function cancelQuery(conn?: string): void {
  const target = conn === undefined ? state.connId : conn;
  if (target !== null) {
    socket?.cancel(target);
  }
}

// A background job's Stop: interrupts its statement running now (an import
// chunk waiting on a row lock, a long export read), which then fails and
// lets the job wind down.
function cancelJobStatement(conn: string): void {
  socket?.cancel(conn, true);
}

// A COMMIT the server says was rolled back, for certain; a dropped
// connection or an unknown outcome is not that.
function isDefiniteRollback(error: unknown): boolean {
  return error instanceof TablePeekSocketError && error.rolledBack && error.outcomeUnknown !== true;
}

export interface EditOutcome {
  row: number;
  col: number;
  value: string | null;
}

function rowKey(result: GridResult, row: number, fetch = true): PkPair[] | null {
  const meta = result.meta;
  if (!meta.pk || meta.pk.length === 0) {
    return null;
  }
  const pairs: PkPair[] = [];
  for (const name of meta.pk) {
    const index = meta.columns.indexOf(name);
    if (index < 0) {
      return null;
    }
    const value = result.source.baseCell(row, index, fetch);
    if (value === undefined) {
      return null;
    }
    pairs.push({ column: name, value: value as string | number | null });
  }
  return pairs;
}

let applying = false;

function isApplying(): boolean {
  return applying;
}

// Staging is refused while the result can still be replaced (a run is in flight)
// or while a batch is being written, so no change is silently dropped.
function stagingBlocked(result: GridResult): boolean {
  if (applying) {
    setState({ info: t("변경사항을 적용하는 중입니다") });
    return true;
  }
  if (state.status === "running" && state.connId === result.conn) {
    setState({ info: t("쿼리 실행 중에는 편집할 수 없습니다") });
    return true;
  }
  return false;
}

// Cell edits, inserts and deletes are staged on the result's row source and only
// reach the database through applyPending().
async function editCell(
  row: number,
  col: number,
  value: string | null,
): Promise<EditOutcome | null> {
  const result = state.result;
  if (!result || !result.meta.sourceTable) {
    setState({ info: t("편집할 수 없는 결과입니다") });
    return null;
  }
  if (stagingBlocked(result)) {
    return null;
  }
  const source = result.source;
  if (source.isDeleted(row)) {
    setState({ info: t("삭제 예정인 행은 편집할 수 없습니다") });
    return null;
  }
  if (source.isInserted(row)) {
    return source.stageEdit(row, col, value, null) ? { row, col, value } : null;
  }
  if (!result.meta.pk || result.meta.pk.length === 0) {
    setState({ info: t("기본 키가 없어 편집할 수 없습니다") });
    return null;
  }
  const key = rowKey(result, row);
  if (key === null) {
    setState({ info: t("아직 로드되지 않은 행입니다") });
    return null;
  }
  return source.stageEdit(row, col, value, key) ? { row, col, value } : null;
}

async function runDetached(
  conn: string,
  sql: string,
  maxRows: number,
  // See runQuery's page.
  page?: string,
): Promise<{ meta: QueryMeta; source: WindowedRowSource }> {
  // While an import or restore holds the connection its rows aren't
  // committed yet: an export or backup would read them as if they were.
  if (inOwnTx(conn)) {
    throw new Error(t(BUSY_ERROR));
  }
  // A job's read: it runs beside the page's queries, and the server keeps its
  // rows only until the source is disposed.
  return ensureSocket().query(conn, sql, { maxRows, window: QUERY_WINDOW, job: true, page });
}

// DEFAULT or the current time for a cell, written by the database on apply.
function setCellExpr(row: number, col: number, staged: StagedExpr): boolean {
  const result = state.result;
  if (!result || !result.meta.sourceTable) {
    setState({ info: t("편집할 수 없는 결과입니다") });
    return false;
  }
  if (stagingBlocked(result)) {
    return false;
  }
  const source = result.source;
  if (source.isDeleted(row)) {
    return false;
  }
  if (source.isInserted(row)) {
    return source.stageExpr(row, col, staged, null);
  }
  const key = rowKey(result, row);
  return key !== null && source.stageExpr(row, col, staged, key);
}

// An amount added to a stored row's counter on apply, in one write the
// database applies atomically (CQL's c = c + n).
function addToCell(row: number, col: number, amount: string): boolean {
  const result = state.result;
  if (!result || !result.meta.sourceTable) {
    setState({ info: t("편집할 수 없는 결과입니다") });
    return false;
  }
  if (stagingBlocked(result)) {
    return false;
  }
  const source = result.source;
  if (source.isDeleted(row)) {
    return false;
  }
  if (source.isInserted(row)) {
    return source.stageAdd(row, col, amount, null);
  }
  const key = rowKey(result, row);
  return key !== null && source.stageAdd(row, col, amount, key);
}

// A staged cell back to what it was: an edited cell to its value, a new row's
// cell to DEFAULT (left out of the INSERT).
function revertCell(row: number, col: number): void {
  const result = state.result;
  if (!result || stagingBlocked(result)) {
    return;
  }
  result.source.revertCell(row, col);
}

function stageInsert(values?: Map<number, string | null>): number | null {
  const result = state.result;
  if (!result || !result.meta.sourceTable || stagingBlocked(result)) {
    return null;
  }
  return result.source.stageInsert(values);
}

function stageDelete(rows: number[]): { changed: number; skipped: number } | null {
  const result = state.result;
  if (!result || !result.meta.sourceTable || stagingBlocked(result)) {
    return null;
  }
  return result.source.stageDelete(rows, (row) => rowKey(result, row, false));
}

export interface ApplyOutcome {
  structural: boolean;
}

function requireRow(rowsAffected: number): void {
  if (rowsAffected === 0) {
    throw new Error(
      t("대상 행을 찾지 못했습니다. 다른 곳에서 변경·삭제되었을 수 있습니다. 새로고침 후 다시 시도하세요."),
    );
  }
}

// Whether a connection's engine has transactions; `kind` (a result's
// engine) answers for a connection not in front. CQL engines have none.
function transactional(conn: string, kind?: string): boolean {
  const meta = state.connId === conn ? state.meta : null;
  const caps = meta !== null ? capabilitiesOf(meta) : kind !== undefined ? engineById(kind)?.capabilities : undefined;
  return caps?.transactions !== "none";
}

// A change a transaction-less apply made, kept so a later failure can take
// it back (compensating rollback, docs/ENGINES.md §4.1).
type AppliedChange =
  | { kind: "cell"; row: number; column: string; col: number; before: string | null; add?: string }
  | { kind: "delete"; row: number; seen: SeenValue[] | null }
  | { kind: "insert"; row: number; key: PkPair[] | null; values: SeenValue[] };

// A row an apply is changing, as the database holds it now: the key it is
// found by (null once the database picked a key value) and every column's
// value (a column whose value only the database knows left out).
interface LiveRow {
  key: PkPair[] | null;
  seen: SeenValue[] | null;
}

// Every column of a row as the grid read it, as text; null when its window
// can't be read.
async function seenOf(source: WindowedRowSource, columns: string[], row: number): Promise<SeenValue[] | null> {
  try {
    await source.ensureRow(row);
  } catch {
    return null;
  }
  const seen: SeenValue[] = [];
  for (const [col, column] of columns.entries()) {
    const value = source.baseCell(row, col, false);
    if (value === undefined) {
      return null;
    }
    seen.push({ column, value: cellToString(value) });
  }
  return seen;
}

// The row's values with `column` now `value`, or without it (undefined:
// only the database knows what it became).
function seenWith(seen: SeenValue[] | null, column: string, value: string | null | undefined): SeenValue[] | null {
  if (seen === null) {
    return null;
  }
  return value === undefined
    ? seen.filter((entry) => entry.column !== column)
    : seen.map((entry) => (entry.column === column ? { column, value } : entry));
}

// A counter's increment taken back: the same amount the other way.
function negated(amount: string): string {
  const text = amount.trim();
  return text.startsWith("-") ? text.slice(1) : `-${text.replace(/^\+/, "")}`;
}

function changeLabel(change: AppliedChange): string {
  switch (change.kind) {
    case "cell":
      return t("{row}행 {column}", { row: change.row + 1, column: change.column });
    case "delete":
      return t("{row}행 삭제", { row: change.row + 1 });
    case "insert":
      return t("추가한 {row}행", { row: change.row + 1 });
  }
}

// Takes back, newest first, what a transaction-less apply wrote before a
// statement failed: cells get their old values, deleted rows are inserted
// again, new rows deleted. Answers what was undone and what is left, each
// with why.
async function undoApplied(
  result: GridResult,
  table: string,
  changes: AppliedChange[],
  live: Map<number, LiveRow>,
): Promise<UndoReport> {
  const sock = ensureSocket();
  const meta = result.meta;
  const pkNames = new Set(meta.pk ?? []);
  const identity = new Set(engineById(meta.kind)?.sql?.rowIdentity ?? []);
  const undone: string[] = [];
  const left: UndoReport["left"] = [];
  for (const change of [...changes].reverse()) {
    const label = changeLabel(change);
    try {
      if (change.kind === "cell") {
        const row = live.get(change.row);
        if (row === undefined || row.key === null) {
          throw new Error(t("키 값을 데이터베이스가 정해 이 행을 다시 찾을 수 없습니다"));
        }
        const outcome = await sock.edit(result.conn, {
          session: result.queryId,
          table,
          pk: row.key,
          column: change.column,
          ...(change.add !== undefined ? { value: negated(change.add), add: true } : { value: change.before }),
          ...result.source.storedCell(change.row, change.col),
          ...(row.seen !== null ? { seen: row.seen } : {}),
        });
        requireRow(outcome.rowsAffected);
        if (change.add === undefined) {
          row.seen = seenWith(row.seen, change.column, change.before);
          if (pkNames.has(change.column)) {
            row.key = row.key.map((pair) =>
              pair.column === change.column ? { column: change.column, value: change.before } : pair,
            );
          }
        }
      } else if (change.kind === "delete") {
        if (change.seen === null) {
          throw new Error(t("지운 행의 값을 읽지 못해 다시 넣을 수 없습니다"));
        }
        await sock.insertRow(result.conn, {
          session: result.queryId,
          table,
          values: change.seen.filter((entry) => !identity.has(entry.column)),
        });
      } else {
        if (change.key === null) {
          throw new Error(t("키 값을 데이터베이스가 정해 새 행을 찾을 수 없습니다"));
        }
        const outcome = await sock.deleteRow(result.conn, {
          session: result.queryId,
          table,
          pk: change.key.map((pair) => ({ column: pair.column, value: cellToString(pair.value) })),
          seen: change.values,
        });
        requireRow(outcome.rowsAffected);
      }
      undone.push(label);
    } catch (error) {
      left.push({ change: label, reason: errorOf(error).message });
    }
  }
  return { undone, left };
}

async function applyPending(result: GridResult): Promise<ApplyOutcome | null> {
  const source = result.source;
  const meta = result.meta;
  const table = meta.sourceTable;
  if (applying || table === null || !source.hasPending()) {
    return applying ? null : { structural: false };
  }
  if (inOwnTx(result.conn)) {
    // The changes would go into the import's transaction, and be undone with it.
    setState({ error: { code: "", message: t(BUSY_ERROR) } });
    return null;
  }
  const ops = source.pendingOps();
  const pkNames = new Set(meta.pk ?? []);
  const identity = new Set(engineById(meta.kind)?.sql?.rowIdentity ?? []);
  const conn = result.conn;
  const sock = ensureSocket();
  // CQL and ClickHouse have no transactions: each change stands on its own,
  // and is taken back by hand if a later one fails.
  const txless = !transactional(conn, meta.kind);
  const ownTx = !txless && !(state.connId === conn && state.tx === "active");
  const applied: { row: number; col: number; value: string | null }[] = [];
  const changes: AppliedChange[] = [];
  const live = new Map<number, LiveRow>();
  let expressions = false;
  let phase: "begin" | "write" | "commit" = "begin";
  // The row (and cell) being written when a statement failed.
  let at: { row: number; col: number | null } | null = null;
  applying = true;
  try {
    if (ownTx) {
      await sock.begin(conn);
    }
    phase = "write";
    for (const edit of ops.edits) {
      // The row as the database holds it, edit by edit: the key the next
      // edit finds it by, and (without transactions) every value, which
      // finds a row whose identity moved and lets a failure undo the edit.
      const row: LiveRow = { key: edit.key, seen: txless ? await seenOf(source, meta.columns, edit.row) : null };
      live.set(edit.row, row);
      // Key columns go last so the other edits still find the row by its
      // original key; a key set to DEFAULT or NOW() goes after those, since
      // only the database knows the key it leaves.
      const order = (cell: { col: number; expr?: string }): number =>
        pkNames.has(meta.columns[cell.col]) ? (cell.expr !== undefined ? 2 : 1) : 0;
      const cells = [...edit.cells].sort((a, b) => order(a) - order(b));
      for (const cell of cells) {
        const column = meta.columns[cell.col];
        at = { row: edit.row, col: cell.col };
        const before = row.seen?.find((entry) => entry.column === column)?.value ?? cellToString(source.baseCell(edit.row, cell.col, false));
        const outcome = await sock.edit(conn, {
          session: result.queryId,
          table,
          pk: row.key ?? edit.key,
          column,
          value: cell.value,
          ...(cell.expr !== undefined ? { expr: cell.expr } : {}),
          ...(cell.add === true ? { add: true } : {}),
          ...source.storedCell(edit.row, cell.col),
          ...(row.seen !== null ? { seen: row.seen } : {}),
        });
        requireRow(outcome.rowsAffected);
        if (txless) {
          changes.push({
            kind: "cell",
            row: edit.row,
            column,
            col: cell.col,
            before,
            ...(cell.add === true && cell.value !== null ? { add: cell.value } : {}),
          });
        }
        // What DEFAULT, the time or an increment became is read back with
        // the rows.
        if (cell.expr !== undefined || cell.add === true) {
          expressions = true;
          row.seen = seenWith(row.seen, column, undefined);
          if (pkNames.has(column)) {
            row.key = null;
          }
          continue;
        }
        applied.push({ row: edit.row, col: cell.col, value: cell.value });
        row.seen = seenWith(row.seen, column, cell.value);
        if (pkNames.has(column) && row.key !== null) {
          row.key = row.key.map((pair) => (pair.column === column ? { column, value: cell.value } : pair));
        }
      }
    }
    // Deletes before inserts, so a deleted key can be re-used by a new row.
    for (const entry of ops.deletes) {
      at = { row: entry.row, col: null };
      const seen = txless ? await seenOf(source, meta.columns, entry.row) : null;
      const change = await sock.deleteRow(conn, {
        session: result.queryId,
        table,
        pk: entry.key.map((pair) => ({ column: pair.column, value: cellToString(pair.value) })),
        ...(seen !== null ? { seen } : {}),
      });
      requireRow(change.rowsAffected);
      if (txless) {
        changes.push({ kind: "delete", row: entry.row, seen });
      }
    }
    const firstInserted = source.rowCount - ops.inserts.length;
    for (const [index, values] of ops.inserts.entries()) {
      at = { row: firstInserted + index, col: null };
      await sock.insertRow(conn, {
        session: result.queryId,
        table,
        values: values.map((entry) => ({
          column: meta.columns[entry.col],
          value: entry.value,
          ...(entry.expr !== undefined ? { expr: entry.expr } : {}),
        })),
      });
      if (txless) {
        // The new row is found again by the values it was given; a key
        // column the database fills in leaves it unfindable.
        const given = values
          .filter((entry) => entry.expr === undefined)
          .map((entry) => ({ column: meta.columns[entry.col], value: entry.value }));
        const keyNames = (meta.pk ?? []).filter((name) => !identity.has(name));
        const key = keyNames.map((name) => given.find((entry) => entry.column === name) ?? null);
        changes.push({
          kind: "insert",
          row: firstInserted + index,
          key: keyNames.length > 0 && key.every((pair) => pair !== null) ? (key as PkPair[]) : null,
          values: given,
        });
      }
    }
    at = null;
    if (ownTx) {
      phase = "commit";
      await sock.commit(conn);
    }
  } catch (error) {
    let message = errorOf(error);
    const failed = (shown: AppError): void => {
      setState({
        error: shown,
        editFailure: at === null ? null : { result, row: at.row, col: at.col, error: shown },
      });
    };
    if (error instanceof TablePeekSocketError && error.rolledBack) {
      // COMMIT found the transaction failed and the server rolled it back.
      setState({ tx: ownTx ? state.tx : "none" });
      failed(message);
      return null;
    }
    if (ownTx && phase !== "begin") {
      try {
        await sock.rollback(conn);
      } catch {
        // The server may still hold the transaction open; surface the TX controls.
        setState({ tx: "active" });
        message = { ...message, message: t("{message} — 롤백하지 못했습니다. 트랜잭션을 확인하세요.", { message: message.message }) };
      }
    } else if (txless && phase === "write" && changes.length > 0) {
      // No transaction to roll back: what went through is written back, and
      // the error lists it (ErrorNotice shows the report under its title).
      message = { ...message, undo: await undoApplied(result, table, changes, live) };
    } else if (!ownTx && !txless && phase === "write") {
      message = {
        ...message,
        message: t("{message} — 일부 변경이 진행 중인 트랜잭션에 반영되었을 수 있습니다. 롤백 후 다시 적용하세요.", {
          message: message.message,
        }),
      };
    }
    failed(message);
    return null;
  } finally {
    applying = false;
  }
  for (const entry of applied) {
    source.setCell(entry.row, entry.col, entry.value);
  }
  source.discardPending();
  setState({ editFailure: null });
  // The server filed the committed statements under this connection's history.
  historyChanged(conn);
  // Rows added, removed, or holding values only the database knows yet are
  // read again.
  return { structural: ops.inserts.length > 0 || ops.deletes.length > 0 || expressions };
}

// The History tab reloads on this; editor runs bump their own version instead.
function historyChanged(conn: string): void {
  window.dispatchEvent(new CustomEvent("tablepeek:history-changed", { detail: conn }));
}

function setActiveRunner(runner: (() => void) | null): void {
  activeRunner = runner;
}

function activeConnOrThrow(): string {
  if (state.connId === null) {
    throw new Error(t("열린 연결이 없습니다"));
  }
  return state.connId;
}

async function beginTx(): Promise<void> {
  if (refuseWhileJob()) {
    return;
  }
  try {
    await ensureSocket().begin(activeConnOrThrow());
    setState({ tx: "active" });
  } catch (error) {
    notifyError(error);
  }
}

async function commitTx(): Promise<void> {
  if (refuseWhileJob()) {
    return;
  }
  try {
    const conn = activeConnOrThrow();
    await ensureSocket().commit(conn);
    setState({ tx: "none" });
    // Changes held for the transaction go to History now.
    historyChanged(conn);
  } catch (error) {
    if (error instanceof TablePeekSocketError && error.rolledBack) {
      // The server rolled the failed transaction back instead.
      setState({ tx: "none" });
      notifyError(error);
      state.result?.source.clearWindows();
      return;
    }
    notifyError(error);
  }
}

async function rollbackTx(): Promise<void> {
  if (refuseWhileJob()) {
    return;
  }
  try {
    await ensureSocket().rollback(activeConnOrThrow());
    setState({ tx: "none" });
    state.result?.source.clearWindows();
  } catch (error) {
    notifyError(error);
  }
}

// Connections a background job (an import, a restore) holds, from its first
// statement to its last. Its statements share the connection's one session
// with the page's, so while it runs nothing else may write there: a write
// would join an import's transaction (and be undone with it), its COMMIT or
// ROLLBACK would end that transaction, and MySQL's DDL would commit it. The
// page's reads carry on.
const ownTxConns = new Set<string>();

const BUSY_ERROR = "가져오기가 진행 중입니다. 끝난 뒤 다시 실행하세요.";

function inOwnTx(conn: string): boolean {
  return ownTxConns.has(conn);
}

// The TX controls act on the active connection.
function refuseWhileJob(): boolean {
  if (state.connId !== null && inOwnTx(state.connId)) {
    notifyError(t(BUSY_ERROR));
    return true;
  }
  return false;
}

// Before a job's first statement. Refused while a transaction is open there
// (the job's COMMIT or ROLLBACK, or MySQL's CREATE TABLE, would end it) or
// another job holds the connection; the server checks too, for what other
// tabs have open.
async function claimConn(conn: string): Promise<void> {
  if (state.connId === conn && state.tx === "active") {
    throw new Error(t("트랜잭션이 열려 있습니다. 커밋하거나 롤백한 뒤 다시 시도하세요."));
  }
  if (inOwnTx(conn)) {
    throw new Error(t(BUSY_ERROR));
  }
  ownTxConns.add(conn);
  try {
    await jobOnServer(conn, "start");
  } catch (error) {
    ownTxConns.delete(conn);
    throw error;
  }
}

// After a job's last statement. A transaction it leaves open (a ROLLBACK
// that failed) is the user's from now on, on the server as here.
async function releaseConn(conn: string): Promise<void> {
  try {
    await jobOnServer(conn, "end");
  } catch {
    // The server lets a job go by itself a minute after its last statement.
  } finally {
    ownTxConns.delete(conn);
  }
}

async function jobOnServer(conn: string, action: "start" | "end"): Promise<void> {
  await api<{ ok: boolean }>(`/api/job?conn=${encodeURIComponent(conn)}`, {
    method: "POST",
    body: JSON.stringify({ action }),
  });
}

// A claimed job's own transaction, on the connection's one session as
// applyPending's is; the TX controls don't show it. A ROLLBACK that fails
// (refused, the socket gone) may leave it open: it becomes the user's to
// see in the TX controls and end there, once the job lets go.
async function ownTx(conn: string, action: "begin" | "commit" | "rollback"): Promise<void> {
  // Nothing to open or end where the engine has no transactions (CQL).
  if (!transactional(conn)) {
    return;
  }
  const sock = ensureSocket();
  if (action === "begin") {
    await sock.begin(conn, true);
    return;
  }
  if (action === "commit") {
    await sock.commit(conn, true);
    return;
  }
  try {
    await sock.rollback(conn, true);
  } catch (error) {
    if (state.connId === conn) {
      setState({ tx: "active" });
    }
    throw error;
  }
}

function activate(
  conn: string | null,
  meta: EngineMeta | null,
  snapshot: TabSnapshot | null,
  tx: TxState,
): void {
  setState({ connId: conn, meta, tx });
  if (snapshot) {
    showSnapshot(conn as string, snapshot);
  } else {
    setState({
      tabId: null,
      result: null,
      info: null,
      error: null,
      editFailure: null,
      status: "idle",
    });
  }
}

function warmSocket(): void {
  void ensureSocket()
    .connect()
    .catch(() => {});
}

async function openDb(path: string | null): Promise<LiveConn> {
  return api<LiveConn>("/api/open", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
}

async function connect(input: ConnectInput): Promise<LiveConn> {
  return watchOidcLogins(
    api<LiveConn>("/api/connect", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}

// A MongoDB OIDC browser login the server waits for: its provider's page.
export interface OidcLogin {
  id: string;
  url: string;
  issuer: string;
}

const oidcListeners = new Set<(logins: OidcLogin[]) => void>();
let oidcWatchers = 0;

// Calls `listener` with the browser logins waiting while a connect runs
// (empty once none is); returns the unsubscribe.
export function onOidcLogins(listener: (logins: OidcLogin[]) => void): () => void {
  oidcListeners.add(listener);
  return () => oidcListeners.delete(listener);
}

function emitOidcLogins(logins: OidcLogin[]): void {
  for (const listener of oidcListeners) {
    listener(logins);
  }
}

// While `request` (a connect) is slower than a second, asks the server
// every second for browser logins it is waiting on, so the page can send
// the user to the provider.
async function watchOidcLogins<T>(request: Promise<T>): Promise<T> {
  let done = false;
  oidcWatchers += 1;
  void (async () => {
    while (!done) {
      // The lib target (ES2022) has no Promise.withResolvers.
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      if (done) {
        break;
      }
      try {
        emitOidcLogins(await api<OidcLogin[]>("/api/oidc/logins"));
      } catch {
        // The connect's own result says what went wrong.
      }
    }
  })();
  try {
    return await request;
  } finally {
    done = true;
    oidcWatchers -= 1;
    if (oidcWatchers === 0) {
      emitOidcLogins([]);
    }
  }
}

async function cancelOidcLogin(id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/oidc/logins?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

// How a build was made: the "release" CLI binary, the "desktop" app, the
// "android" app, or a "source" build.
export type BuildDist = "release" | "desktop" | "android" | "source";

// What this build is: its version, commit and how it was built.
export interface VersionInfo {
  version: string;
  commit: string;
  dist: BuildDist;
  target: string;
}

// Whether a newer release is out (see crates/tablepeek-server/src/update.rs).
export interface UpdateStatus {
  enabled: boolean;
  setting: boolean;
  env_disabled: boolean;
  current: string;
  latest: string | null;
  newer: boolean;
  url: string | null;
  notes: string | null;
  published_at: string | null;
  checked_at: number | null;
  error: string | null;
  skipped: string | null;
  dist: BuildDist;
  target: string;
  asset_name: string | null;
  asset_url: string | null;
  // This build installs updates itself (the desktop app): installUpdate.
  installable: boolean;
  // Where its own update has got to: it downloads a newer release on its own.
  install: InstallState;
}

// The desktop app's own update (InstallState in update.rs): asking the
// updater what to download, downloading it (bytes, of total when known),
// downloaded and verified, installing, or what failed. After a failed
// install ("apply") the download is still there to install again.
export type InstallState =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "downloading"; version: string; downloaded: number; total: number | null }
  | { state: "ready"; version: string }
  | { state: "installing"; version: string }
  | { state: "error"; during: "prepare" | "apply"; version: string | null; code: string; message: string };

async function fetchVersion(): Promise<VersionInfo> {
  return api<VersionInfo>("/api/version");
}

// The server checks GitHub only when checks are on and a day has passed.
async function fetchUpdate(): Promise<UpdateStatus> {
  return api<UpdateStatus>("/api/update");
}

async function checkUpdateNow(): Promise<UpdateStatus> {
  return api<UpdateStatus>("/api/update/check", { method: "POST" });
}

async function configureUpdate(patch: { enabled?: boolean; skipped?: string | null }): Promise<UpdateStatus> {
  return api<UpdateStatus>("/api/update", { method: "PUT", body: JSON.stringify(patch) });
}

// Installs the update the desktop app downloaded, answering its version; the
// app restarts right after.
async function installUpdate(): Promise<string> {
  const answer = await api<{ installed: string }>("/api/update/install", { method: "POST" });
  return answer.installed;
}

// ---- AI SQL (off until turned on in Settings) ----

// One model is used, picked across the connections that work, each its own
// provider id: the ChatGPT sign-in (`chatgpt`), the Codex CLI installed and
// signed in on this computer (`codex`) and a Claude or Gemini API key
// (`anthropic`, `gemini`). The other API keys and local model servers are
// listed as coming soon: they can't be picked.
export type AiProvider =
  | "chatgpt"
  | "codex"
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter"
  | "ollama"
  | "lmstudio";

// The providers requests go through a CLI of the user's own.
export type AiCliProvider = "codex";

// The providers connected with an API key (kept in the OS keychain).
export type AiKeyProvider = "openai" | "anthropic" | "gemini" | "openrouter";

// The ChatGPT sign-in (provider "chatgpt"): the account, and the browser
// login in progress or the reason the last one failed.
export interface ChatGptStatus {
  signed_in: boolean;
  email: string | null;
  login: "idle" | "pending" | "failed";
  login_error: string | null;
}

// A CLI as found on this computer: where and which version, and whether it
// is signed in (`account` the kind of sign-in, never an email).
export interface AiCliStatus {
  installed: boolean;
  path: string | null;
  version: string | null;
  signed_in: boolean;
  account: string | null;
  // The signed-in account's email and workspace, when the CLI says them.
  email?: string | null;
  workspace?: string | null;
}

// A provider other than ChatGPT: `available` false while it is coming soon;
// `cli` for the CLI providers, `has_key` for the key providers (whether a
// key is saved, never the key).
export interface AiProviderStatus {
  available: boolean;
  cli?: AiCliStatus;
  has_key?: boolean;
}

// `provider` and `model` are the model picked (`model` "" when none is).
// `autocomplete`: whether the editor suggests as the user types, with
// `complete_model` (null: the model picked above).
export interface AiStatus {
  enabled: boolean;
  provider: AiProvider;
  model: string;
  autocomplete: boolean;
  // Whether the AI may run small read-only queries to see real values.
  data: boolean;
  complete_model: AiModelRef | null;
  providers: Record<Exclude<AiProvider, "chatgpt">, AiProviderStatus>;
  chatgpt: ChatGptStatus;
}

export interface AiModelRef {
  provider: AiProvider;
  model: string;
}

// A model is picked with its provider, together. `complete_model: null`
// makes suggestions use the main model again.
export interface AiPatch {
  enabled?: boolean;
  provider?: AiProvider;
  model?: string;
  autocomplete?: boolean;
  data?: boolean;
  complete_model?: AiModelRef | null;
}

export interface AiModel {
  id: string;
  name: string;
}

// The last status heard, shared so App and Settings agree without refetching.
let aiStatus: AiStatus | null = null;
let aiLoading: Promise<AiStatus> | null = null;
const aiListeners = new Set<(status: AiStatus | null) => void>();

function setAiStatus(status: AiStatus): AiStatus {
  aiStatus = status;
  for (const listener of aiListeners) {
    listener(status);
  }
  // A login started from this page, once seen pending, has ended: signed in,
  // or failed (the status says why).
  const login = status.chatgpt?.login;
  if (login === "pending") {
    chatGptLoginSawPending = chatGptLoginFromHere;
  } else if (chatGptLoginFromHere && chatGptLoginSawPending) {
    chatGptLoginFromHere = false;
    chatGptLoginSawPending = false;
    if (login === "idle" && status.chatgpt.signed_in) {
      for (const listener of chatGptSignInListeners) {
        listener();
      }
    }
  }
  return status;
}

function getAiStatus(): AiStatus | null {
  return aiStatus;
}

function subscribeAi(listener: (status: AiStatus | null) => void): () => void {
  aiListeners.add(listener);
  return () => {
    aiListeners.delete(listener);
  };
}

async function fetchAi(): Promise<AiStatus> {
  if (aiLoading === null) {
    aiLoading = api<AiStatus>("/api/ai")
      .then(setAiStatus)
      .finally(() => {
        aiLoading = null;
      });
  }
  return aiLoading;
}

// The status with the CLIs looked at again (installed, signed in) instead
// of as the server last saw them.
async function refreshAi(): Promise<AiStatus> {
  return setAiStatus(await api<AiStatus>("/api/ai?refresh=true"));
}

async function configureAi(patch: AiPatch): Promise<AiStatus> {
  return setAiStatus(await api<AiStatus>("/api/ai", { method: "PUT", body: JSON.stringify(patch) }));
}

// A connection's account and how much of its limits is used, as the server
// last learned them (`source`: read live from the CLI, from the last answer,
// counted here, or nothing yet). `windows` come most urgent first.
export interface AiUsageWindow {
  kind: string;
  minutes: number | null;
  used_percent: number;
  resets_at: number | null;
}

export interface AiUsage {
  provider: AiProvider;
  account: { email: string | null; plan: string | null; workspace: string | null } | null;
  windows: AiUsageWindow[];
  credits: { has_credits: boolean; unlimited: boolean; balance: string | null } | null;
  // The requests TablePeek sent today, per model (Gemini's quota day).
  today: { model: string; requests: number }[];
  // The last rate limit the provider reported.
  limit: {
    model: string | null;
    limit: number | null;
    per_day: boolean;
    free_tier: boolean;
    retry_after_s: number | null;
    at: number;
  } | null;
  as_of: number | null;
  source: "live" | "last_answer" | "local" | "none";
}

// `refresh`: read the CLI again instead of the server's last minute's answer.
async function fetchAiUsage(provider: AiProvider, refresh = false): Promise<AiUsage> {
  return api<AiUsage>(`/api/ai/usage?provider=${encodeURIComponent(provider)}${refresh ? "&refresh=true" : ""}`);
}

// Told the connection an answer (or a rate limit) came from, so what is shown
// of its usage can be read again.
const aiAnswerListeners = new Set<(provider: AiProvider) => void>();

function subscribeAiAnswers(listener: (provider: AiProvider) => void): () => void {
  aiAnswerListeners.add(listener);
  return () => {
    aiAnswerListeners.delete(listener);
  };
}

function aiAnswered(provider: AiProvider | undefined): void {
  if (provider !== undefined) {
    for (const listener of aiAnswerListeners) {
      listener(provider);
    }
  }
}

// Saves a provider's API key in the OS keychain; the model picked stays.
async function saveAiKey(provider: AiKeyProvider, key: string): Promise<AiStatus> {
  return setAiStatus(await api<AiStatus>(`/api/ai/providers/${provider}`, { method: "PUT", body: JSON.stringify({ key }) }));
}

async function clearAiKey(provider: AiKeyProvider): Promise<AiStatus> {
  return setAiStatus(
    await api<AiStatus>(`/api/ai/providers/${provider}`, { method: "PUT", body: JSON.stringify({ clear_key: true }) }),
  );
}

// The models a provider offers now (the ChatGPT account's, the CLI's,
// Gemini's API), in the server's order.
async function listAiModels(provider: AiProvider): Promise<AiModel[]> {
  const body = await api<{ models: AiModel[] }>(`/api/ai/models?provider=${encodeURIComponent(provider)}`);
  return body.models;
}

// ---- ChatGPT sign-in (provider "chatgpt") ----

// While a browser login is pending the shared status is read again this
// often, for at most this long after the watch began.
const CHATGPT_POLL_MS = 1_500;
const CHATGPT_POLL_LIMIT_MS = 10 * 60_000;

// The login page last handed out, to open again; set by a login started here.
let chatGptLoginUrl: string | null = null;
// A login started from this page that hasn't ended yet, and whether the
// status has shown it pending (a second account's login keeps signed_in).
let chatGptLoginFromHere = false;
let chatGptLoginSawPending = false;
const chatGptSignInListeners = new Set<() => void>();
// The screens waiting for a pending login to end; the poll runs while any is.
const chatGptWatchers = new Set<AbortSignal>();
let chatGptPollTimer: number | undefined;
let chatGptPollUntil = 0;

// Starts a browser login and returns the page to open. `newAccount` signs in
// with another account instead of the last one. The status is read again at
// once, and every watcher's poll gets a fresh time limit.
async function startChatGptLogin(newAccount = false): Promise<string> {
  const { url } = await api<{ url: string }>("/api/ai/chatgpt/login", {
    method: "POST",
    body: JSON.stringify(newAccount ? { new_account: true } : {}),
  });
  chatGptLoginUrl = url;
  chatGptLoginFromHere = true;
  chatGptLoginSawPending = false;
  chatGptPollUntil = Date.now() + CHATGPT_POLL_LIMIT_MS;
  await fetchAi().catch(() => undefined);
  scheduleChatGptPoll();
  return url;
}

function getChatGptLoginUrl(): string | null {
  return chatGptLoginUrl;
}

// Calls `listener` once a login started from this page ends signed in.
function onChatGptSignIn(listener: () => void): () => void {
  chatGptSignInListeners.add(listener);
  return () => {
    chatGptSignInListeners.delete(listener);
  };
}

// Keeps the shared status current while a browser login is pending, until
// it ends, `signal` aborts (the screen closed), or ten minutes pass.
function watchChatGptLogin(signal: AbortSignal): void {
  if (signal.aborted) {
    return;
  }
  if (chatGptWatchers.size === 0 && chatGptPollTimer === undefined) {
    chatGptPollUntil = Date.now() + CHATGPT_POLL_LIMIT_MS;
  }
  chatGptWatchers.add(signal);
  signal.addEventListener(
    "abort",
    () => {
      chatGptWatchers.delete(signal);
      if (chatGptWatchers.size === 0) {
        window.clearTimeout(chatGptPollTimer);
        chatGptPollTimer = undefined;
      }
    },
    { once: true },
  );
  scheduleChatGptPoll();
}

function scheduleChatGptPoll(): void {
  if (chatGptPollTimer !== undefined || chatGptWatchers.size === 0) {
    return;
  }
  if (aiStatus?.chatgpt?.login !== "pending" || Date.now() >= chatGptPollUntil) {
    return;
  }
  chatGptPollTimer = window.setTimeout(() => {
    void api<AiStatus>("/api/ai")
      .then(setAiStatus)
      .catch(() => undefined)
      .finally(() => {
        chatGptPollTimer = undefined;
        scheduleChatGptPoll();
      });
  }, CHATGPT_POLL_MS);
}

// Signs out. `revoked` false: the tokens here are gone but OpenAI didn't
// confirm it let go of them.
async function chatGptLogout(): Promise<{ revoked: boolean }> {
  const answer = await api<{ revoked: boolean; status: AiStatus }>("/api/ai/chatgpt/logout", { method: "POST" });
  chatGptLoginFromHere = false;
  setAiStatus(answer.status);
  return { revoked: answer.revoked };
}

// Stops waiting for the browser login (abandoned there).
async function cancelChatGptLogin(): Promise<void> {
  const status = await api<AiStatus>("/api/ai/chatgpt/login", { method: "DELETE" });
  chatGptLoginFromHere = false;
  chatGptLoginUrl = null;
  setAiStatus(status);
}

export interface GeneratedSql {
  sql: string;
  read_only: boolean;
  // Where the time went, in milliseconds from the request.
  timing?: { schema_ms: number; first_ms: number | null; total_ms: number; steps?: number };
  // The SQL checked on the database (EXPLAIN); absent when not checked.
  check?: { ok: true } | { ok: false; message: string };
}

// What the server is doing before the SQL starts to come. `tool`: a lookup
// the model makes (`tool` may be a name this page does not know).
export type AiProgress =
  | { status: "schema" }
  | { status: "model"; tables: number }
  | { status: "tool"; tool: string; detail: string };

type AiLine =
  | AiProgress
  | { partial: string }
  | { done: GeneratedSql }
  | { error: AppError };

// Asks the provider for SQL against `conn`'s schema. `onProgress` hears the
// step (reading the schema, waiting on the model); `onPartial` gets the SQL so
// far (whole, not a delta) as it streams; aborting `signal` cancels the
// provider's request too. Nothing is run.
async function generateSql(
  conn: string | null,
  prompt: string,
  context: string | undefined,
  onProgress: (progress: AiProgress) => void,
  onPartial: (sql: string) => void,
  signal: AbortSignal,
): Promise<GeneratedSql> {
  const body: { conn: string | null; prompt: string; context?: string } = { conn, prompt };
  if (context !== undefined && context !== "") {
    body.context = context;
  }
  const provider = aiStatus?.provider;
  const response = await serverFetch("/api/ai/sql", { method: "POST", body: JSON.stringify(body), signal });
  if (!response.ok || response.body === null) {
    throw new ApiRequestError(appErrorFromBody(await response.json().catch(() => null), response.status));
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<string>;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (signal.aborted) {
          throw error instanceof DOMException && error.name === "AbortError"
            ? error
            : new DOMException("Aborted", "AbortError");
        }
        throw networkError();
      }
      if (chunk.done) {
        throw networkError();
      }
      pending += chunk.value;
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const text = pending.slice(0, newline).trim();
        pending = pending.slice(newline + 1);
        if (text !== "") {
          const line = JSON.parse(text) as AiLine;
          if ("status" in line) {
            onProgress(line);
          } else if ("partial" in line) {
            onPartial(line.partial);
          } else if ("done" in line) {
            aiAnswered(provider);
            return line.done;
          } else if ("error" in line) {
            aiAnswered(provider);
            // The whole error: a rate limit's details (model, limit, wait) and raw text.
            throw new ApiRequestError(line.error);
          }
        }
        newline = pending.indexOf("\n");
      }
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

// The text to insert at the cursor, from the text before and after it
// (the server is sent at most the last 6000 and the first 2000 characters);
// "" when the model has nothing to add. Aborting `signal` cancels the
// provider's request. Nothing is run and no row data is sent.
async function completeSql(conn: string | null, before: string, after: string, signal: AbortSignal): Promise<string> {
  const provider = aiStatus?.complete_model?.provider ?? aiStatus?.provider;
  const body = await api<{ completion: string }>("/api/ai/complete", {
    method: "POST",
    body: JSON.stringify({ conn, before: before.slice(-6000), after: after.slice(0, 2000) }),
    signal,
  }).catch((error: unknown) => {
    // A rate limit changes what is known of the limits.
    if (error instanceof ApiRequestError && error.code === "ai_rate_limited") {
      aiAnswered(provider);
    }
    throw error;
  });
  aiAnswered(provider);
  return typeof body.completion === "string" ? body.completion : "";
}

// Whether the server's machine can keep passwords in a keychain (not on
// Android); read with the engines, before the first render.
let keychain = true;

function hasKeychain(): boolean {
  return keychain;
}

// Every engine the server can connect to, as it describes them.
async function listEngines(): Promise<EngineDescriptor[]> {
  const body = await api<{ engines: EngineDescriptor[]; keychain: boolean }>("/api/engines");
  keychain = body.keychain;
  return body.engines;
}

export interface ConnectSecrets {
  password?: string;
  ssh_password?: string;
  http_password?: string;
}

// Secrets passed here are used for this connect only and never stored.
async function connectSaved(id: string, secrets?: ConnectSecrets): Promise<LiveConn> {
  return watchOidcLogins(
    api<LiveConn>(`/api/connections/${encodeURIComponent(id)}/connect`, {
      method: "POST",
      ...(secrets !== undefined ? { body: JSON.stringify(secrets) } : {}),
    }),
  );
}

async function listConns(): Promise<ConnSummary[]> {
  const body = await api<{ conns: ConnSummary[] }>("/api/conns");
  return body.conns;
}

// The settings a live connection was opened with, secrets left out (the
// saved profile, or the request for an unsaved one); null for a file or demo.
async function connectionInfo(conn: string): Promise<{ driver: string; config: Record<string, unknown> } | null> {
  const body = await api<{ driver: string | null; config: Record<string, unknown> | null }>(
    `/api/connection-info?conn=${encodeURIComponent(conn)}`,
  );
  return body.driver === null || body.config === null ? null : { driver: body.driver, config: body.config };
}

// The font families installed on this machine (Settings lists them all).
async function listFonts(): Promise<InstalledFont[]> {
  const body = await api<{ families: InstalledFont[] }>("/api/fonts");
  return body.families;
}

async function closeConn(id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/conns/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

async function listConnections(): Promise<SavedConnection[]> {
  const body = await api<{ connections: SavedConnection[] }>(
    "/api/connections",
  );
  return body.connections;
}

async function createConnection(
  name: string,
  input: ConnectInput,
  persistPassword: boolean,
): Promise<string> {
  const body = await api<{ id: string }>("/api/connections", {
    method: "POST",
    body: JSON.stringify({
      name,
      connect: input,
      persist_password: persistPassword,
    }),
  });
  return body.id;
}

export interface ExportConnectionsRequest {
  ids: string[];
  // Color, tags and group name per saved id (the page keeps these, not the server).
  meta: Record<string, { color: string; tags: string[]; group: string }>;
  groups: { name: string; color: string }[];
  include_passwords: boolean;
  passphrase: string;
}

export interface ImportedConnection {
  id: string;
  name: string;
  color: string;
  tags: string[];
  // Group name, or "" for none.
  group: string;
}

export interface ImportConnectionsResult {
  groups: { name: string; color: string }[];
  connections: ImportedConnection[];
}

export interface ExportConnectionsResult {
  // The sealed ".tablepeek" file's text.
  file: string;
  count: number;
  // How many connections carried a password into the file.
  secrets: number;
}

async function exportConnections(request: ExportConnectionsRequest): Promise<ExportConnectionsResult> {
  return api<ExportConnectionsResult>("/api/connections/export", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

// label: the word put after a clashing name ("가져옴" → "name (가져옴)").
async function importConnections(file: string, passphrase: string, label: string): Promise<ImportConnectionsResult> {
  return api<ImportConnectionsResult>("/api/connections/import", {
    method: "POST",
    body: JSON.stringify({ file, passphrase, label }),
  });
}

async function updateConnection(
  id: string,
  name: string,
  input: ConnectInput,
  persistPassword: boolean,
): Promise<void> {
  await api<{ id: string }>(`/api/connections/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({
      name,
      connect: input,
      persist_password: persistPassword,
    }),
  });
}

export interface ConnectionTestResult {
  ok: boolean;
  elapsed_ms: number;
  kind: string;
  tables: number;
}

async function testConnection(
  input: ConnectInput,
  savedId?: string,
): Promise<ConnectionTestResult> {
  // A test of an OIDC browser login waits for the provider's page too.
  return watchOidcLogins(
    api<ConnectionTestResult>("/api/connections/test", {
      method: "POST",
      body: JSON.stringify({ connect: input, saved_id: savedId }),
    }),
  );
}

async function deleteConnection(id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/connections/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

async function fetchSchema(
  conn: string,
  includeSystem = false,
): Promise<TableSchema[]> {
  const system = includeSystem ? "&system=1" : "";
  return api<TableSchema[]>(
    `/api/schema?conn=${encodeURIComponent(conn)}${system}`,
  );
}

// Every foreign key of the connection at once (autocomplete's joins, the ER diagram).
async function fetchRelations(conn: string, includeSystem = false): Promise<Relation[]> {
  const system = includeSystem ? "&system=1" : "";
  const body = await api<{ relations: Relation[] }>(
    `/api/relations?conn=${encodeURIComponent(conn)}${system}`,
  );
  return body.relations;
}

async function fetchTableDetail(
  conn: string,
  name: string,
): Promise<TableDetail> {
  return api<TableDetail>(
    `/api/table?name=${encodeURIComponent(name)}&conn=${encodeURIComponent(conn)}`,
  );
}

// Many tables' structures, read by the server on a few connections side by
// side. `onRead` hears of each as it lands (`done` of the names so far); a
// table that failed maps to its error instead of a structure.
async function fetchTableDetails(
  conn: string,
  names: string[],
  onRead: (done: number, name: string) => void,
  signal?: AbortSignal,
): Promise<Map<string, TableDetail | ApiRequestError>> {
  const read = new Map<string, TableDetail | ApiRequestError>();
  if (names.length === 0) {
    return read;
  }
  const response = await serverFetch(`/api/tables?conn=${encodeURIComponent(conn)}`, {
    method: "POST",
    body: JSON.stringify({ names }),
    signal,
  });
  if (!response.ok || response.body === null) {
    const body: unknown = await response.json().catch(() => null);
    throw new ApiRequestError(appErrorFromBody(body, response.status));
  }
  let finished = false;
  const handle = (line: string) => {
    const item = JSON.parse(line) as { name?: string; detail?: TableDetail; error?: unknown; done?: boolean };
    if (item.done === true) {
      finished = true;
      return;
    }
    const name = item.name ?? "";
    read.set(name, item.detail ?? new ApiRequestError(appErrorFromBody({ error: item.error }, 500)));
    onRead(read.size, name);
  };
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    rest += chunk.value;
    let from = 0;
    for (let nl = rest.indexOf("\n"); nl !== -1; nl = rest.indexOf("\n", from)) {
      handle(rest.slice(from, nl));
      from = nl + 1;
    }
    rest = rest.slice(from);
  }
  // The server went away halfway through.
  if (!finished) {
    throw networkError();
  }
  return read;
}

async function fetchServer(conn: string): Promise<ServerInfo> {
  return api<ServerInfo>(`/api/server?conn=${encodeURIComponent(conn)}`);
}

async function fetchObjects(
  conn: string,
  includeSystem = false,
): Promise<ObjectList> {
  const system = includeSystem ? "&system=1" : "";
  return api<ObjectList>(
    `/api/objects?conn=${encodeURIComponent(conn)}${system}`,
  );
}

async function fetchCount(conn: string, table: string): Promise<number> {
  const body = await api<{ count: number }>(
    `/api/count?table=${encodeURIComponent(table)}&conn=${encodeURIComponent(conn)}`,
  );
  return body.count;
}

async function fetchDatabases(conn: string): Promise<string[]> {
  const body = await api<{ databases: string[] }>(
    `/api/databases?conn=${encodeURIComponent(conn)}`,
  );
  return body.databases;
}

async function switchDatabase(
  conn: string,
  database: string,
): Promise<LiveConn> {
  // The switch reconnects the session the job is running on.
  if (inOwnTx(conn)) {
    throw new Error(t(BUSY_ERROR));
  }
  return api<LiveConn>(`/api/switch-db?conn=${encodeURIComponent(conn)}`, {
    method: "POST",
    body: JSON.stringify({ database }),
  });
}

export interface ExecResult {
  ok: boolean;
  columns: string[];
  rows: unknown[][];
  row_count: number;
  // The rows stop at the server's cap (10,000) and more were there.
  truncated: boolean;
  elapsed_ms: number;
}

// history: file the statement under the connection's history, as a change the
// user committed from a view (structure, table actions, users).
// job: a claimed job's own statement (see claimConn); anything else is
// refused while a job holds the connection.
async function exec(conn: string, sql: string, options?: { history?: boolean; job?: boolean }): Promise<ExecResult> {
  const history = options?.history ?? false;
  const job = options?.job ?? false;
  if (!job && inOwnTx(conn)) {
    throw new Error(t(BUSY_ERROR));
  }
  try {
    return await api<ExecResult>(`/api/exec?conn=${encodeURIComponent(conn)}`, {
      method: "POST",
      body: JSON.stringify({ sql, history, ...(job ? { job: true } : {}) }),
    });
  } finally {
    if (history) {
      historyChanged(conn);
    }
  }
}

// How far one /api/sql/skip call walked a data tab's statement on the
// server (engines that page by token): the token where it stopped (null:
// the rows ended first), the rows it passed, and the tokens it noted at
// multiples of the page size, as [row offset, token].
export interface SkipOutcome {
  page: string | null;
  skipped: number;
  marks: [number, string][];
}

// Passes `rows` rows of `sql` from `page` (row `offset` of it; none: the
// first row) on the server, for a jump to a far page. One call works about
// a second and a half; the caller calls again from where it stopped.
async function skipRows(
  conn: string,
  sql: string,
  from: { page?: string; offset: number },
  rows: number,
  markEvery: number,
): Promise<SkipOutcome> {
  if (inOwnTx(conn)) {
    throw new Error(t(BUSY_ERROR));
  }
  return api<SkipOutcome>(`/api/sql/skip?conn=${encodeURIComponent(conn)}`, {
    method: "POST",
    body: JSON.stringify({ sql, page: from.page, offset: from.offset, rows, mark_every: markEvery }),
  });
}

// One step of an exact count the server splits (capabilities.count_steps):
// the rows of the parts counted this time, where the next step starts
// (null: done) and how much of the whole is counted, 0 to 1.
export interface CountStepResult {
  rows: number;
  cursor: string | null;
  done: number;
}

async function countStep(conn: string, sql: string, cursor: string | null): Promise<CountStepResult> {
  if (inOwnTx(conn)) {
    throw new Error(t(BUSY_ERROR));
  }
  return api<CountStepResult>(`/api/sql/count?conn=${encodeURIComponent(conn)}`, {
    method: "POST",
    body: JSON.stringify({ sql, cursor }),
  });
}

async function fetchDefinition(
  conn: string,
  kind: DefinitionKind,
  name: string,
): Promise<DefinitionDetail> {
  return api<DefinitionDetail>(
    `/api/definition?kind=${encodeURIComponent(kind)}&name=${encodeURIComponent(name)}&conn=${encodeURIComponent(conn)}`,
  );
}

// What the database writes itself for a native export (see
// SqlDialect.nativeExport): CSV with the page's options, or a JSON array.
export interface NativeExportOptions {
  format: "csv" | "json";
  header: boolean;
  delimiter: string;
  crlf: boolean;
  null_word: boolean;
  // CSV: arrays, maps and tuples as JSON text, as the grid shows them.
  nested_json: boolean;
}

// One cell of a saved row by its table's key, as /api/sql/cell names it.
export interface CellRef {
  table: string;
  pk: PkPair[];
  column: string;
}

// The shown result's cell as a CellRef: null unless it is a saved row of a
// table with a key, loaded already.
function binaryCellRef(row: number, col: number): CellRef | null {
  const result = state.result;
  const column = result?.meta.columns[col];
  if (!result || !result.meta.sourceTable || column === undefined) {
    return null;
  }
  if (result.source.isInserted(row) || result.source.isDeleted(row)) {
    return null;
  }
  const pk = rowKey(result, row);
  return pk === null ? null : { table: result.meta.sourceTable, pk, column };
}

// The pictures added for the background (background.ts), the first added
// first: their ids.
async function listBackgrounds(): Promise<string[]> {
  return (await api<{ pictures: string[] }>("/api/backgrounds")).pictures;
}

// Adds `file` to the background pictures; resolves to its id.
async function addBackground(file: Blob): Promise<string> {
  const body = await api<{ id: string }>("/api/backgrounds", {
    method: "POST",
    headers: { "content-type": file.type || "application/octet-stream" },
    body: file,
  });
  return body.id;
}

async function removeBackground(id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/backgrounds/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// Replaces a binary cell with `data`, which the browser sends from memory
// or straight from the file as it uploads; `onProgress` gets the bytes sent
// so far. Resolves to the rows changed.
function writeBinaryCell(
  conn: string,
  cell: CellRef,
  data: Blob,
  onProgress: (sent: number) => void,
  signal: AbortSignal,
): Promise<number> {
  // Executor form: the lib target (ES2022) has no Promise.withResolvers.
  return new Promise<number>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(
      "POST",
      `/api/sql/cell/write?conn=${encodeURIComponent(conn)}&cell=${encodeURIComponent(JSON.stringify(cell))}`,
    );
    request.setRequestHeader("x-tablepeek-token", tokenValue);
    request.setRequestHeader("content-type", "application/octet-stream");
    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(request.responseText);
      } catch {
        body = null;
      }
      if (request.status >= 200 && request.status < 300) {
        const rows = body !== null && typeof body === "object" && "rows" in body ? body.rows : 0;
        resolve(typeof rows === "number" ? rows : 0);
      } else {
        if (request.status === 401) {
          serverRestarted();
        }
        reject(new ApiRequestError(appErrorFromBody(body, request.status)));
      }
    };
    request.onerror = () => reject(networkError());
    request.onabort = () => reject(new DOMException(t("취소했습니다"), "AbortError"));
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(data);
  });
}

// One item of a file the server writes (POST /api/export): `before` as
// given, then every row of `select` (null: none) in the file's format, then
// `after`. The read's columns are matched to `columns` by name; `quoted` is
// how an INSERT names one, `numeric` marks numbers held as text, `binary`
// bytes and `declared` is the declared type, for literals that depend on it.
// `own_session`: the rows are read on a session of the job's own, so the
// page keeps its connection meanwhile.
export interface ExportItemPlan {
  name: string;
  entry: string;
  before: string;
  after: string;
  select: string | null;
  // The rows come as the file the database writes itself (top-level `native`).
  native: boolean;
  target: string;
  columns: { name: string; quoted: string | null; numeric: boolean; binary: boolean; declared: string | null }[];
  // One row per INSERT, for an engine whose VALUES takes one.
  single_row: boolean;
  expected_rows: number | null;
  own_session: boolean;
  // Where the bytes come from when they aren't SQL rows (a "raw" plan).
  source?: ExportItemSource;
}

// A source a "raw" export reads (crates/tablepeek-server/src/export_sources.rs):
// a MongoDB find or aggregation and an Elasticsearch/OpenSearch search, which
// the server formats as `file` says, and files the database holds as they are.
export type ExportItemSource =
  | { kind: "docs"; request: unknown; file: unknown }
  | { kind: "hits"; request: unknown; file: unknown }
  | { kind: "key"; request: { db: number; key: unknown; format: string } }
  | { kind: "grid_fs"; file: { db: string; bucket: string; id: unknown } }
  | { kind: "cell"; cell: CellRef };

export interface ExportCsvPlan {
  header: boolean;
  bom: boolean;
  delimiter: string;
  quote: string;
  line_break: string;
  decimal: string;
  null_as_empty: boolean;
  line_break_as_space: boolean;
}

// The whole file, written by the server straight to `path`: `head`, each
// item in order, then `tail`.
export interface ExportPlan {
  path: string;
  overwrite: boolean;
  // "raw": every item's bytes come from its `source`, written as they come.
  format: "csv" | "json" | "sql" | "xlsx" | "raw";
  gzip: boolean;
  csv: ExportCsvPlan;
  native: NativeExportOptions | null;
  head: string;
  tail: string;
  items: ExportItemPlan[];
}

// How far an export has got; `rows` and `expected_rows` are the current
// item's, `rows_total` and `expected_total` the whole export's.
export interface ExportProgress {
  state: "running" | "done" | "failed" | "stopped";
  item: string | null;
  items_done: number;
  items: number;
  rows: number;
  expected_rows: number | null;
  bytes: number;
  path: string;
  error: ApiRequestError | null;
  rows_total: number;
  // 0-based: the item being written.
  item_index: number;
  // Null when an item has no estimate.
  expected_total: number | null;
  // The current item has started but no row has come yet.
  waiting: boolean;
  elapsed_ms: number;
}

// Starts the server writing an export; fails with code "file_exists" when
// the file is there and `overwrite` is off.
async function startExport(conn: string, plan: ExportPlan): Promise<{ id: string; path: string }> {
  return api<{ id: string; path: string }>(`/api/export?conn=${encodeURIComponent(conn)}`, {
    method: "POST",
    // Written in the order the page holds keys: a MongoDB sort or filter
    // with number-like field names keeps its order (JSON.stringify would
    // move them first).
    body: stringifyJson(plan),
  });
}

async function exportProgress(conn: string, id: string): Promise<ExportProgress> {
  const body = await api<Omit<ExportProgress, "error"> & { error: unknown }>(
    `/api/export/progress?conn=${encodeURIComponent(conn)}&id=${encodeURIComponent(id)}`,
  );
  return {
    ...body,
    error: body.error === null || body.error === undefined ? null : new ApiRequestError(appErrorFromBody({ error: body.error }, 500)),
  };
}

async function stopExport(conn: string, id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/export/stop?conn=${encodeURIComponent(conn)}&id=${encodeURIComponent(id)}`, {
    method: "POST",
  });
}

// Writes a file the page made to `path` on this machine.
async function saveFile(path: string, blob: Blob, overwrite: boolean): Promise<{ path: string; bytes: number }> {
  return api<{ path: string; bytes: number }>(
    `/api/fs/save?path=${encodeURIComponent(path)}&overwrite=${overwrite}`,
    { method: "POST", headers: { "content-type": "application/octet-stream" }, body: blob },
  );
}

// Shows the file in the system's file manager.
async function revealFile(path: string): Promise<void> {
  await api<{ ok: boolean }>("/api/fs/reveal", { method: "POST", body: JSON.stringify({ path }) });
}

// A system notification (Notification Center, notify-send), for news the
// user may be away from the window for.
async function notify(title: string, body: string): Promise<void> {
  await api<{ ok: boolean }>("/api/notify", { method: "POST", body: JSON.stringify({ title, body }) });
}

// The Downloads folder, or the home folder without one.
async function downloadsDir(): Promise<string> {
  return (await api<{ path: string }>("/api/fs/downloads")).path;
}

export interface PickSaveOptions {
  title: string;
  dir: string | null;
  name: string;
  extensions: string[];
}

// What a restore did: the statements it ran, whether a stop ended it,
// whether the transaction it ran in was rolled back, and what ended it
// early: a statement (its number from 1 and the line it starts on), the
// file that couldn't be read, or the closing commit.
export interface RestoreOutcome {
  statements: number;
  stopped: boolean;
  rolledBack: boolean;
  failure: {
    stage: "statement" | "read" | "commit";
    error: ApiRequestError;
    statement: number | null;
    line: number | null;
  } | null;
}

// Runs an SQL file's statements on the server, in order, as the claimed
// job's (see claimConn); with `transaction`, in one transaction the server
// opens, committed at the end and rolled back on a failure or a stop. The
// browser sends the file straight from disk; the server decodes it with
// `encoding`, splits it as `lexing` says and replies once it has finished.
// `id` names the run for restoreProgress and stopRestore.
function restoreSql(
  conn: string,
  id: string,
  file: Blob,
  encoding: string,
  lexing: Lexing,
  transaction: boolean,
): Promise<RestoreOutcome> {
  // Executor form: the lib target (ES2022) has no Promise.withResolvers.
  return new Promise<RestoreOutcome>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const query = new URLSearchParams({
      conn,
      id,
      encoding,
      lexing: JSON.stringify(lexing),
      transaction: String(transaction),
    });
    request.open("POST", `/api/sql/restore?${query}`);
    request.setRequestHeader("x-tablepeek-token", tokenValue);
    request.setRequestHeader("content-type", "application/octet-stream");
    request.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(request.responseText);
      } catch {
        body = null;
      }
      if (request.status >= 200 && request.status < 300 && body !== null && typeof body === "object") {
        const reply = body as {
          statements?: number;
          stopped?: boolean;
          rolled_back?: boolean;
          failure?: {
            stage: "statement" | "read" | "commit";
            error: unknown;
            statement: number | null;
            line: number | null;
          } | null;
        };
        const failure = reply.failure ?? null;
        resolve({
          statements: reply.statements ?? 0,
          stopped: reply.stopped === true,
          rolledBack: reply.rolled_back === true,
          failure:
            failure === null
              ? null
              : {
                  stage: failure.stage,
                  error: new ApiRequestError(appErrorFromBody({ error: failure.error }, 500)),
                  statement: failure.statement ?? null,
                  line: failure.line ?? null,
                },
        });
      } else {
        if (request.status === 401) {
          serverRestarted();
        }
        reject(new ApiRequestError(appErrorFromBody(body, request.status)));
      }
    };
    request.onerror = () => reject(networkError());
    request.send(file);
  });
}

// How far a running restore has got: statements run and file bytes read.
async function restoreProgress(conn: string, id: string): Promise<{ statements: number; bytes: number }> {
  return api<{ statements: number; bytes: number }>(
    `/api/sql/restore/progress?conn=${encodeURIComponent(conn)}&id=${encodeURIComponent(id)}`,
  );
}

// Stops a restore after (or by cancelling) the statement running; its
// reply then says it was stopped.
async function stopRestore(conn: string, id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/sql/restore/stop?conn=${encodeURIComponent(conn)}&id=${encodeURIComponent(id)}`, {
    method: "POST",
  });
}

async function killSession(conn: string, sessionId: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/kill?conn=${encodeURIComponent(conn)}`, {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });
}

async function fetchHistory(conn: string, limit?: number): Promise<HistoryEntry[]> {
  const query = limit === undefined ? "" : `&limit=${limit}`;
  const body = await api<{ history: HistoryEntry[] }>(
    `/api/history?conn=${encodeURIComponent(conn)}${query}`,
  );
  return body.history;
}

async function clearHistory(conn: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/history?conn=${encodeURIComponent(conn)}`, { method: "DELETE" });
}

async function deleteHistoryEntry(conn: string, id: string): Promise<void> {
  await api<{ ok: boolean }>(
    `/api/history/${encodeURIComponent(id)}?conn=${encodeURIComponent(conn)}`,
    { method: "DELETE" },
  );
}

async function clearConsole(conn: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/console?conn=${encodeURIComponent(conn)}`, { method: "DELETE" });
}

function watchConsole(conn: string, since: number | null): Promise<void> {
  return ensureSocket().watchConsole(conn, since);
}

function unwatchConsole(conn: string): void {
  socket?.unwatchConsole(conn);
}

function onConsole(listener: (update: ConsoleUpdate) => void): () => void {
  return ensureSocket().onConsole(listener);
}

// A connection's engine checking or reconnecting its connection, as it happens.
function onLink(listener: (conn: string, state: LinkState) => void): () => void {
  return ensureSocket().onLink(listener);
}

// null returns the connection to the app-wide default.
async function setSafeMode(conn: string, mode: number | null): Promise<void> {
  await api<{ ok: boolean }>("/api/safe-mode", {
    method: "PUT",
    body: JSON.stringify({ conn, mode }),
  });
}

async function fetchFavorites(): Promise<Favorite[]> {
  return (await fetchSavedQueries()).favorites;
}

async function fetchSavedQueries(): Promise<{ favorites: Favorite[]; folders: FavoriteFolder[] }> {
  const body = await api<{ favorites: Favorite[]; folders?: FavoriteFolder[] }>("/api/favorites");
  return { favorites: body.favorites, folders: body.folders ?? [] };
}

// Saved queries feed the editor's keyword completion: tell it they changed.
function favoritesChanged(): void {
  window.dispatchEvent(new Event("tablepeek:favorites-changed"));
}

async function createFavorite(
  name: string,
  sql: string,
  keyword?: string,
  folder?: string | null,
): Promise<string> {
  const body = await api<{ id: string }>("/api/favorites", {
    method: "POST",
    body: JSON.stringify({ name, sql, keyword: keyword ?? null, folder: folder ?? null }),
  });
  favoritesChanged();
  return body.id;
}

// keepalive: still sent while the page unloads.
async function updateFavorite(
  id: string,
  changes: FavoriteChanges,
  options?: { keepalive?: boolean },
): Promise<Favorite> {
  const updated = await api<Favorite>(`/api/favorites/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(changes),
    keepalive: options?.keepalive ?? false,
  });
  favoritesChanged();
  return updated;
}

async function deleteFavorite(id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/favorites/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  favoritesChanged();
}

async function createFavoriteFolder(name: string): Promise<string> {
  const body = await api<{ id: string }>("/api/favorite-folders", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  favoritesChanged();
  return body.id;
}

async function renameFavoriteFolder(id: string, name: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/favorite-folders/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({ name }),
  });
  favoritesChanged();
}

// Takes the queries inside with it.
async function deleteFavoriteFolder(id: string): Promise<void> {
  await api<{ ok: boolean }>(`/api/favorite-folders/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  favoritesChanged();
}

async function listDir(path?: string, hidden = false): Promise<FsListing> {
  const params = new URLSearchParams();
  if (path !== undefined) {
    params.set("path", path);
  }
  if (hidden) {
    params.set("hidden", "true");
  }
  const query = params.toString();
  return api<FsListing>(`/api/fs/list${query === "" ? "" : `?${query}`}`);
}

async function statPath(path: string): Promise<PathStat> {
  return api<PathStat>(`/api/fs/stat?path=${encodeURIComponent(path)}`);
}

export interface PickFileOptions {
  title: string;
  filter?: { name: string; extensions: string[] };
  // Folder to open in; a leading "~" is the home folder.
  dir?: string;
  hidden?: boolean;
}

type PickLine =
  | { shown: true }
  | { path: string | null }
  | { error: { code: string; message: string } };

// The system's own open-file dialog, shown by the server on this machine:
// the picked path, or null when cancelled. `filePickOpening` holds until the
// dialog is on screen. Fails with code "native_picker_unavailable" where the
// system has no such dialog, "picker_busy" while one is already up.
async function pickFile(options: PickFileOptions): Promise<string | null> {
  return pickPath("/api/fs/pick", options);
}

// The system's own save-file dialog, as pickFile: the chosen path, or null
// when cancelled.
async function pickSavePath(options: PickSaveOptions): Promise<string | null> {
  return pickPath("/api/fs/pick-save", options);
}

async function pickPath(url: string, options: PickFileOptions | PickSaveOptions): Promise<string | null> {
  setState({ filePickOpening: true });
  try {
    const response = await serverFetch(url, { method: "POST", body: JSON.stringify(options) });
    if (!response.ok || response.body === null) {
      throw new ApiRequestError(appErrorFromBody(await response.json().catch(() => null), response.status));
    }
    // One JSON line as the dialog comes up, one when it closes.
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    for (;;) {
      let chunk: ReadableStreamReadResult<string>;
      try {
        chunk = await reader.read();
      } catch {
        throw networkError();
      }
      if (chunk.done) {
        throw networkError();
      }
      pending += chunk.value;
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const line = JSON.parse(pending.slice(0, newline)) as PickLine;
        pending = pending.slice(newline + 1);
        if ("shown" in line) {
          setState({ filePickOpening: false });
        } else if ("error" in line) {
          throw new ApiRequestError({ code: line.error.code, message: line.error.message });
        } else {
          return line.path;
        }
        newline = pending.indexOf("\n");
      }
    }
  } finally {
    setState({ filePickOpening: false });
  }
}

// The tab in front's error is done with (closed, its changes discarded).
function clearError(): void {
  setState({ error: null, editFailure: null, status: state.status === "error" ? "idle" : state.status });
}

function setInfo(message: string | null): void {
  setState({ info: message });
}

export const store = {
  token,
  historyChanged,
  getState,
  subscribe,
  refreshMeta,
  showSnapshot,
  activate,
  runQuery,
  runDetached,
  cancelQuery,
  editCell,
  moveResultColumn,
  resortResult,
  setCellExpr,
  addToCell,
  revertCell,
  stageInsert,
  stageDelete,
  applyPending,
  isApplying,
  setActiveRunner,
  beginTx,
  commitTx,
  rollbackTx,
  ownTx,
  transactional,
  inOwnTx,
  claimConn,
  releaseConn,
  cancelJobStatement,
  isDefiniteRollback,
  openDb,
  listDir,
  statPath,
  pickFile,
  reconnect,
  openNewAddress,
  serverUnreachable,
  serverRestarted,
  setInfo,
  clearError,
  warmSocket,
  connect,
  listEngines,
  hasKeychain,
  connectSaved,
  cancelOidcLogin,
  listConns,
  connectionInfo,
  closeConn,
  listFonts,
  listConnections,
  createConnection,
  exportConnections,
  importConnections,
  updateConnection,
  testConnection,
  deleteConnection,
  fetchSchema,
  fetchRelations,
  fetchTableDetail,
  fetchTableDetails,
  fetchServer,
  fetchObjects,
  fetchCount,
  fetchDatabases,
  switchDatabase,
  exec,
  skipRows,
  countStep,
  fetchDefinition,
  startExport,
  exportProgress,
  stopExport,
  saveFile,
  revealFile,
  notify,
  downloadsDir,
  pickSavePath,
  binaryCellRef,
  writeBinaryCell,
  listBackgrounds,
  addBackground,
  removeBackground,
  restoreSql,
  restoreProgress,
  stopRestore,
  killSession,
  fetchHistory,
  clearHistory,
  deleteHistoryEntry,
  clearConsole,
  watchConsole,
  unwatchConsole,
  onConsole,
  onLink,
  setSafeMode,
  fetchFavorites,
  fetchSavedQueries,
  createFavorite,
  updateFavorite,
  deleteFavorite,
  createFavoriteFolder,
  renameFavoriteFolder,
  deleteFavoriteFolder,
  fetchVersion,
  fetchUpdate,
  checkUpdateNow,
  configureUpdate,
  installUpdate,
  getAiStatus,
  subscribeAi,
  fetchAi,
  refreshAi,
  configureAi,
  saveAiKey,
  clearAiKey,
  fetchAiUsage,
  subscribeAiAnswers,
  listAiModels,
  generateSql,
  completeSql,
  startChatGptLogin,
  getChatGptLoginUrl,
  onChatGptSignIn,
  watchChatGptLogin,
  chatGptLogout,
  cancelChatGptLogin,
};
