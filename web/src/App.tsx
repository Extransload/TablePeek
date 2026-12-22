import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { appAreaWidth, useNarrowWindow } from "./dock";
import { Collapse } from "./components/Collapse";
import { CommandPalette, type PaletteAction, type PaletteSource } from "./components/CommandPalette";
import { ColumnPicker, type ColumnEntry } from "./components/ColumnPicker";
import { ConnectModal } from "./components/ConnectModal";
import { CreateTableModal } from "./components/CreateTableModal";
import { ConnSwitcher, nextLinkMark, type LinkMark } from "./components/ConnSwitcher";
import { ContextMenu, type ContextMenuItem } from "./components/ContextMenu";
import { DataTabToolbar, type DataProgress, type DataTotal } from "./components/DataToolbar";
import { EditorActions, LIMITS } from "./components/EditorActions";
import { PhoneBar } from "./components/PhoneBar";
import { PhoneFilterChips, PhoneFilterSheet } from "./components/PhoneFilter";
import { PhoneReview, PhoneRowCard } from "./components/PhoneRowCard";
import { PhoneMenu, PhoneSheet } from "./components/PhoneSheet";
import { PhoneSqlKeys } from "./components/PhoneSqlKeys";
import { PhoneTabs, type PhonePane } from "./components/PhoneTabs";
import { useKeyboardOpen, usePhoneFold } from "./phone";
import { PULL_ENOUGH } from "./grid/touch";
import { dragGridZoom, gridZoom, keepGridZoom, ZOOM_STEPS } from "./grid/zoom";
import {
  dropTableSql,
  laravelSchemaScript,
  quoteIdent,
  renameTableSql,
  truncateTableSql,
} from "./ddl";
import { adoptDrafts, listDrafts, removeDraft, saveDraft, type QueryDraft } from "./drafts";
import { subscribeConnMeta } from "./connMeta";
import * as uiState from "./persist";
import { dragPanelEdge, keyPanelEdge, storedWidth, storeWidth } from "./panelEdge";
import { DefinitionPanel } from "./components/DefinitionPanel";
import { ExplainPlanPanel } from "./components/ExplainPlanPanel";
import { ConnectionPickerModal, type PickTarget } from "./components/ConnectionPickerModal";
import { DriverPickerModal } from "./components/DriverPickerModal";
import { DumpModal } from "./components/DumpModal";
import { EmptyWorkspace } from "./components/EmptyWorkspace";
import { ErrorNotice, ErrorToasts, notifyError } from "./components/ErrorNotice";
import { isAppServerDown, toAppError, type AppError } from "./errorHelp";
import { ExportDock } from "./components/ExportDock";
import { ExportModal, type ExportTarget } from "./components/ExportModal";
import { FilterBar } from "./components/FilterBar";
import { ServerBanner } from "./components/ServerBanner";
import { OidcLoginBanner } from "./components/OidcLoginBanner";
import { UpdateBanner } from "./components/UpdateBanner";
import { UpdatePill } from "./components/UpdatePill";
import { FsModal } from "./components/FsModal";
import { GridHost, type GridHostHandle } from "./components/GridHost";
import { PeekStrip, usePeekModel } from "./components/PeekStrip";
import { gridPeek } from "./peek";
import type { SelectedRows } from "./grid/CanvasGrid";
import type { RowSource } from "./grid/rowSource";
import { HomeScreen, type NewConnectionOptions } from "./components/HomeScreen";
import { DRAG_REGION } from "./titlebar";
import { HoverTooltip } from "./components/HoverTooltip";
import { capabilitiesOf, engineById, requireSqlDialect, unsupportedEngine, type SqlDialect } from "./engines";
import { fieldVisible, valuesFromConfig } from "./engines/connection";
import { SQLITE_EXTENSIONS } from "./engines/sqlite";
import { t, tServer, tTableCount, uiLocale } from "./i18n";
import { ImportModal, type ImportFormat } from "./components/ImportModal";
import { JobsModal } from "./components/JobsModal";
import { ParamModal } from "./components/ParamModal";
import { ReviewModal } from "./components/ReviewModal";
import { ConsistencyMenu } from "./components/ConsistencyMenu";
import { SAFE_MODE_LABELS, SafeModeMenu } from "./components/SafeModeMenu";
import { SettingsSheet, type SettingsPage } from "./components/SettingsSheet";
import type { AiCompleteSource } from "./aiEditor";
import { ConsolePanel } from "./components/ConsolePanel";
import { ActivityModal } from "./components/ActivityModal";
import { BrandLogo } from "./components/BrandLogo";
import { MetricsModal } from "./components/MetricsModal";
import { LockScreen } from "./components/LockScreen";
import { LaunchIntro, takeLaunchIntro } from "./components/LaunchIntro";
import { OverviewPanel } from "./components/OverviewPanel";
import { ErDiagram } from "./components/ErDiagram";
import { CellInspector, type CellAnchor, type FkReference } from "./components/CellInspector";
import { RowDetailPanel } from "./components/RowDetailPanel";
import { usePanelMotion } from "./components/panelMotion";
import { ResultBar, StatementMessages, statementStatus, type ResultView, type ShownResult, type StatementMessage } from "./components/ResultBar";
import { RollingNumber } from "./components/RollingNumber";
import { AnalysisPane } from "./components/AnalysisPane";
import { LoadingState } from "./components/Spinner";
import { Gauge, LOADING_DELAY, type GaugeOutcome } from "./components/Gauge";
import { DURATION, reducedMotion } from "./motion";
import { SchemaSidebar, type TableAction } from "./components/SchemaSidebar";
import { SidebarPanel } from "./components/SidebarPanel";
import { QueriesPane } from "./components/QueriesPane";
import { HistoryPane } from "./components/HistoryPane";
import { PromptModal } from "./components/PromptModal";
import { DiscardModal } from "./components/DiscardModal";
import { ConfirmDialogHost, confirmDialog, promptDialog } from "./components/ConfirmDialog";
import { ChatGptWelcomeHost } from "./components/ChatGpt";
import { BinaryCellDialogHost, binaryCellDialog } from "./components/BinaryCellModal";
import { ServerInfoPanel } from "./components/ServerInfoPanel";
import { SqlEditor, type SqlEditorHandle } from "./components/SqlEditor";
import { StructurePanel } from "./components/StructurePanel";
import { UserManagerModal } from "./components/UserManagerModal";
import { TabStrip } from "./components/TabStrip";
import { DetailSlotContext, type DetailSlot } from "./engines/mongodb/ui/DocDetailPanel";
import { DocSidebar } from "./engines/mongodb/ui/DocSidebar";
import { DocumentWorkbench } from "./engines/mongodb/ui/DocumentWorkbench";
import { DocAdminDialogs, type DocAdminEffect, type DocAdminRequest } from "./engines/mongodb/ui/ManageModals";
import { ShellTab } from "./engines/mongodb/ui/ShellTab";
import { PerfTab } from "./engines/mongodb/ui/PerfTab";
import { ChangeStreamTab } from "./engines/mongodb/ui/ChangeStreamPanel";
import { GridFsTab } from "./engines/mongodb/ui/GridFsTab";
import { SearchAdminDialogs } from "./engines/elasticsearch/ui/AdminDialogs";
import { ClusterTab } from "./engines/elasticsearch/ui/ClusterTab";
import { SearchConfirmModal, useConfirm, type SearchHost } from "./engines/elasticsearch/ui/common";
import { ConsoleTab } from "./engines/elasticsearch/ui/ConsoleTab";
import { SearchSidebar } from "./engines/elasticsearch/ui/SearchSidebar";
import { SecurityTab } from "./engines/elasticsearch/ui/SecurityTab";
import { SearchWorkbench } from "./engines/elasticsearch/ui/SearchWorkbench";
import { DEFAULT_REDIS_STATE, RedisWorkbench, type RedisRequest, type RedisState } from "./engines/redis/ui/RedisWorkbench";
import type { SearchAdminEffect, SearchAdminRequest, TargetKind } from "./engines/elasticsearch/ui/types";
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  CodeIcon,
  ColumnsIcon,
  CopyIcon,
  DiagramIcon,
  DownloadIcon,
  FilterIcon,
  HomeIcon,
  JobsIcon,
  LinkIcon,
  ListIcon,
  LogIcon,
  MoreIcon,
  PanelIcon,
  PanelLeftIcon,
  PanelBottomIcon,
  PlayIcon,
  PlusIcon,
  PlugIcon,
  RefreshIcon,
  SettingsIcon,
  SnippetIcon,
  SparkleIcon,
  ZoomIcon,
  StarIcon,
  StopIcon,
  TableIcon,
} from "./components/icons";
import {
  buildCountSql,
  buildDataSql,
  firstRowsSql,
  buildWhere,
  cycleSort,
  EMPTY_FILTER,
  filterKey,
  inEffect,
  quoteLiteral,
  selectList,
  type FilterState,
  type SortState,
} from "./dataQuery";
import { buildUpdateSql, collectRows, isBlobPlaceholder, SqlExpression } from "./export";
import { COPY_MAX_ROWS, copyValue, formatCopy, type CopyFormat } from "./copyFormats";
import { subscribeJobs } from "./jobs";
import {
  loadTableColors,
  moveTableColor,
  saveTableColors,
  withTableColor,
  type TableColorMap,
} from "./tableColors";
import { columnWidthsKey } from "./columnWidths";
import {
  activeThemeId,
  getPasscodeHash,
  getSettings,
  saveSettings,
  subscribeSettings,
  zoomFonts,
  type AppSettings,
  type FontArea,
} from "./settings";
import { writeClipboard as copyText } from "./clipboard";
import { cellToString, fkFilterFor, quickFilterFor } from "./rowOps";
import {
  bindParams,
  extractParams,
  formatSql,
  isExplainSql,
  uppercaseSql,
  planSqlFor,
  snippetList,
  reviewStatements,
  changesSchema,
  type DefinitionKind,
  type ReviewItem,
  type SafeMode,
} from "./sqlTools";
import { forgetSchema, loadRelations, loadSchema, peekSchema } from "./schemaCache";
import type { CompletionColumn, CompletionRelation } from "./sqlComplete";
import { splitSqlStatements } from "./sqlSplit";
import { defaultCluster, onCluster } from "./components/ClusterPicker";
import { loadAutoSave } from "./savedQueries";
import { isDateKind, specsForTable, withResultKinds } from "./grid/columns";
import { cellMenuItems, deleteRowsLabel, type CellValueChoice } from "./grid/cellMenu";
import {
  IN_DESKTOP_APP,
  IS_MAC,
  actionForEvent,
  ariaKeyshortcuts,
  formatBinding,
  matchesBinding,
  shortcutHint,
  withHint,
  type KeyAction,
} from "./shortcuts";
import { closeAppWindow } from "./appWindow";
import type { GridSelection, SortIndicator } from "./grid/CanvasGrid";
import { subscribePendingChanges, type StagedExpr, type WindowedRowSource } from "./grid/windowSource";
import { movedIndex } from "./grid/columnMove";
import {
  ApiRequestError,
  missingSecretOf,
  store,
  type AiStatus,
  type ConnSummary,
  type CountStepResult,
  type EngineMeta,
  type Favorite,
  type GridResult,
  type LiveConn,
  type QueryOutcome,
  type MissingSecret,
  type SavedConnection,
  type TableDetail,
  type TxState,
} from "./store";
import {
  activeTabOf,
  addTab,
  activateTab,
  closeTab,
  countFor,
  createDataTab,
  createDefinitionTab,
  createDiagramTab,
  createOverviewTab,
  createQueryTab,
  createCollectionTab,
  createMongoshTab,
  createPerfTab,
  createWatchTab,
  createGridFsTab,
  createSearchClusterTab,
  createSearchConsoleTab,
  createSearchSecurityTab,
  createSearchIndexTab,
  createServerTab,
  createRedisTab,
  freeQueryNumber,
  migrateTabsState,
  patchFromOutcome,
  patchTab,
  queryNumberOf,
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  renameTab,
  seedSqlForMeta,
  snapshotOf,
  tabById,
  type DataTab,
  type DefinitionTab,
  type RedisTab,
  type TableView,
  type TabsState,
  type WorkbenchTab,
} from "./tabs";

const EMPTY_TABLES: string[] = [];
// Beautify; only in the SQL editor, so ⌘I keeps its keymap action elsewhere.
const BEAUTIFY_KEY = "Mod+i";
// How long a shortcut pressed mid-composition waits for the IME to commit
// before it runs anyway.
const IME_COMMIT_WAIT_MS = 600;
// Suggestion failures only Settings fixes: suggestions stop until the AI
// settings change.
const AI_COMPLETE_STOPS: Record<string, true> = {
  ai_disabled: true,
  ai_autocomplete_off: true,
  ai_not_configured: true,
  ai_signed_out: true,
  ai_usage_limit: true,
  // Pausing to type would only spend more of the limit.
  ai_rate_limited: true,
  // Suggestions take a ChatGPT model; Settings picks one.
  ai_complete_unsupported: true,
  unsupported_capability: true,
};
// Past this many rows (by the driver's estimate) a table's total isn't counted
// on its own: COUNT(*) would hold the connection too long.
const AUTO_COUNT_MAX = 1_000_000;
// With no row estimate (a view, a table never analyzed), a table this small
// on disk is still counted.
const AUTO_COUNT_BYTES = 128 * 1024 * 1024;
const CONSOLE_HEIGHT_KEY = "tablepeek.console-height";
// Which connections have the bottom console and the right panel open, kept
// across reloads.
const CONSOLE_PANELS_KEY = "tablepeek.console-panels";
const DETAIL_PANELS_KEY = "tablepeek.detail-panels";
const CONSOLE_DEFAULT = 180;
const CONSOLE_MIN = 90;
const SIDEBAR_WIDTH_KEY = "tablepeek.sidebar-width";
const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 560;

const DETAIL_WIDTH_KEY = "tablepeek.detail-width";
const DETAIL_MIN = 260;
const DETAIL_MAX = 720;
// The tabs of document and search connections whose views fill the detail
// panel with what they have selected (DocDetailPanel).
const DOC_PANEL_TABS: Record<string, true> = { collection: true, mongosh: true, watch: true, gridfs: true, searchIndex: true };

// Keeps the schema sidebar wide enough to read and the editor wide enough to use.
function clampSidebar(width: number): number {
  const max = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, window.innerWidth - 420));
  return Math.round(Math.min(Math.max(width, SIDEBAR_MIN), max));
}

// Same for the row detail panel on the right, which leaves the grid room.
function clampDetail(width: number): number {
  const max = Math.max(DETAIL_MIN, Math.min(DETAIL_MAX, window.innerWidth - 480));
  return Math.round(Math.min(Math.max(width, DETAIL_MIN), max));
}

const WORKSPACES_KEY = "tablepeek.workspaces";
const PINNED_KEY = "tablepeek.pinned-tables";
const PERSIST_DROP_KEYS = new Set(["source", "data", "detail", "pageMarks"]);
const TABLE_VIEWS: TableView[] = ["data", "structure", "index"];

interface DataRunSpec {
  offset: number;
  pageSize: number;
  filter: FilterState | null;
  sorts: SortState[] | null;
  // On an engine that pages by the server's token: tokens just found for
  // this statement (a far jump's, Next's), by the row each leads to, added
  // to the tab's.
  marks?: ReadonlyMap<number, string>;
}

// A walk to a far page or a count in steps, for the data tab it belongs to.
interface StepTask extends DataProgress {
  tabId: string;
}

interface DbMenuState {
  x: number;
  y: number;
  databases: string[];
}

interface MenuState {
  row: number;
  col: number;
  x: number;
  y: number;
  // What the menu acts on; the clicked cell is inside it.
  selection: GridSelection;
  // The rows it was opened on: another result closes it.
  result: GridResult;
}

interface Workspace {
  tabs: TabsState;
  meta: EngineMeta;
  tx: TxState;
}

interface PersistedPayload {
  activeConnId: string | null;
  workspaces: Record<string, Workspace>;
  // Each open connection's saved profile, to open it again after the server
  // restarts and gives it a new id.
  savedIds?: Record<string, string>;
}


function primaryKeyOf(detail: TableDetail | undefined): string[] | null {
  if (!detail) {
    return null;
  }
  const primary = detail.indexes.find((index) => index.primary);
  if (primary && primary.columns.length > 0) {
    return primary.columns;
  }
  const pkColumns = detail.columns
    .filter((column) => column.pk)
    .map((column) => column.name);
  return pkColumns.length > 0 ? pkColumns : null;
}

async function rowValues(source: WindowedRowSource, row: number, keywords = false): Promise<unknown[]> {
  if (source.cell(row, 0) === undefined) {
    await source.ensureRow(row);
  }
  return source.columns.map((_, c) => copyValue(source, row, c, keywords));
}

// Rows `from`…`to` (at most COPY_MAX_ROWS of them) in the columns `cols`,
// each window fetched as the walk reaches it.
async function rangeValues(
  source: WindowedRowSource,
  from: number,
  to: number,
  cols: number[],
  keywords = false,
): Promise<unknown[][]> {
  const rows: unknown[][] = [];
  const last = Math.min(to, from + COPY_MAX_ROWS - 1, source.rowCount - 1);
  for (let row = from; row <= last; row += 1) {
    if (source.cell(row, 0) === undefined) {
      await source.ensureRow(row);
    }
    rows.push(cols.map((col) => copyValue(source, row, col, keywords)));
  }
  return rows;
}

// Copies and row actions stop at COPY_MAX_ROWS; this says so when they did.
// Rows the foreign key viewer shows: a key names one, but a key that isn't
// unique can name more.
const FK_VIEW_ROWS = 100;

function noteCapped(rows: number, message: string): void {
  if (rows > COPY_MAX_ROWS) {
    store.setInfo(message);
  }
}

function rangeOf(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);
}

async function writeClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    notifyError(t("클립보드에 복사하지 못했습니다"));
  }
}

// The row open in a phone's card, and what finds it again in rows read anew:
// its key's values, null where the rows have none.
interface RowCard {
  tabId: string;
  result: GridResult;
  row: number;
  key: string | null;
}

function rowIdentity(result: GridResult, row: number): string | null {
  const { pk, columns } = result.meta;
  if (pk === null || pk.length === 0) {
    return null;
  }
  const values = pk.map((name) => (columns.includes(name) ? result.source.cell(row, columns.indexOf(name)) : undefined));
  return values.includes(undefined) ? null : JSON.stringify(values.map(cellToString));
}

// The row with that key; "loading" while rows it may be among are on their
// way, null when it isn't there.
function findRow(result: GridResult, key: string | null): number | "loading" | null {
  if (key === null || result.meta.pk === null) {
    return null;
  }
  for (let row = 0; row < result.source.rowCount; row += 1) {
    const identity = rowIdentity(result, row);
    if (identity === null || identity === key) {
      return identity === null ? "loading" : row;
    }
  }
  return null;
}

// Tabs that are typed in: SQL, a mongosh shell, a search console.
function isTypedTab(tab: WorkbenchTab | null): boolean {
  return tab !== null && (tab.kind === "query" || tab.kind === "mongosh" || tab.kind === "searchConsole");
}

function errorOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

// The pane a statement's outcome opens on: an EXPLAIN's plan, its rows, or
// the Message view for a failure or a statement without result columns
// (UPDATE, DDL), whose empty grid would say nothing. Null leaves it as it is.
function viewOfOutcome(outcome: QueryOutcome): "grid" | "message" | "plan" | null {
  if (outcome.kind === "cancelled") {
    return null;
  }
  if (outcome.kind === "error" || outcome.result.meta.columns.length === 0) {
    return "message";
  }
  return isExplainSql(outcome.result.sql) ? "plan" : "grid";
}

function sameSql(a: string | undefined, b: string | undefined): boolean {
  return (a ?? "").trim() === (b ?? "").trim();
}

function pendingTotal(tabs: WorkbenchTab[]): number {
  let total = 0;
  for (const tab of tabs) {
    if ((tab.kind === "query" || tab.kind === "data") && tab.source) {
      total += tab.source.pendingSummary().total;
    }
  }
  return total;
}

function persistReplacer(key: string, value: unknown): unknown {
  if (PERSIST_DROP_KEYS.has(key)) {
    return undefined;
  }
  return value;
}

function loadParamValues(): Record<string, string> {
  try {
    const raw = uiState.getItem("tablepeek.param-values");
    if (raw === null) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function loadTableMap(key: string): Record<string, string[]> {
  try {
    const raw = uiState.getItem(key);
    if (raw === null) {
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    if (parsed === null || typeof parsed !== "object") {
      return {};
    }
    const out: Record<string, string[]> = {};
    for (const [conn, list] of Object.entries(parsed)) {
      if (Array.isArray(list)) {
        out[conn] = list.filter((entry) => typeof entry === "string");
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadFlagMap(key: string): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(uiState.getItem(key) ?? "{}");
    if (parsed === null || typeof parsed !== "object") {
      return {};
    }
    const out: Record<string, boolean> = {};
    for (const [conn, open] of Object.entries(parsed)) {
      if (typeof open === "boolean") {
        out[conn] = open;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveFlagMap(key: string, map: Record<string, boolean>): void {
  uiState.setItem(key, JSON.stringify(map));
}

function saveTableMap(key: string, map: Record<string, string[]>): void {
  uiState.setItem(key, JSON.stringify(map));
}

function loadPersisted(): PersistedPayload | null {
  try {
    const raw = uiState.getItem(WORKSPACES_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw) as PersistedPayload;
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    if (typeof parsed.workspaces !== "object" || parsed.workspaces === null) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export default function App() {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  // Where in the editor each SQL error with a position points (line, column).
  const errorSpotsRef = useRef(new WeakMap<AppError, { line: number; column: number }>());
  const [conns, setConns] = useState<ConnSummary[]>([]);
  const [, setConnMetaVersion] = useState(0);
  const [workspaces, setWorkspaces] = useState<Record<string, Workspace>>({});
  const [activeConnId, setActiveConnId] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [busySaved, setBusySaved] = useState<string | null>(null);
  // How the last connect of a saved connection ended, for its row's gauge.
  const [savedOutcome, setSavedOutcome] = useState<{ id: string; outcome: GaugeOutcome } | null>(null);
  // An open connection being entered (its workspace read), for its tab's
  // gauge; outcome null while under way.
  const [entering, setEntering] = useState<{ id: string; outcome: GaugeOutcome | null } | null>(null);
  // What each connection's engine last said about its connection, for its
  // tab: checking it, or found it gone (red until it answers again).
  const [links, setLinks] = useState<Record<string, LinkMark>>({});
  useEffect(
    () =>
      store.onLink((conn, state) =>
        setLinks((prev) => {
          const next = { ...prev };
          const mark = nextLinkMark(prev[conn], state);
          if (mark === null) {
            delete next[conn];
          } else {
            next[conn] = mark;
          }
          return next;
        }),
      ),
    [],
  );
  const [fsOpen, setFsOpen] = useState(false);
  // The system's open dialog is up (it answers when it closes).
  const pickingFileRef = useRef(false);
  const [connectOpen, setConnectOpen] = useState(false);
  // A new connection's kind of database being picked (the group it goes into).
  const [driverPick, setDriverPick] = useState<{ group?: string } | null>(null);
  // The connections window from the bar's plug button: saved ones to open.
  const [openPicker, setOpenPicker] = useState<SavedConnection[] | null>(null);
  const [connectEditing, setConnectEditing] = useState<{
    saved: SavedConnection;
    notice: string | null;
    missingSecret: MissingSecret | null;
  } | null>(null);
  // What the home screen picked for a new connection (driver, group, URL).
  const [newConnOptions, setNewConnOptions] = useState<NewConnectionOptions | null>(null);
  const [savedVersion, setSavedVersion] = useState(0);
  const [schemaOpen, setSchemaOpen] = useState(true);
  // Bumped by refresh (F5) on a document connection: its sidebar and the
  // collection tab in front read again.
  const [docRefreshSeq, setDocRefreshSeq] = useState(0);
  const [resultView, setResultView] = useState<"grid" | "message" | "plan">("grid");
  const [runningTabId, setRunningTabId] = useState<string | null>(null);
  // With the editor beside the results, the editor's width.
  const [editorWidth, setEditorWidth] = useState<number | null>(null);
  // With the editor above the results, the results' height: the console
  // growing takes its room from the editor, and the results move up with it.
  const [resultHeight, setResultHeight] = useState<number | null>(null);
  const resultPaneRef = useRef<HTMLDivElement | null>(null);
  const [filterOpen, setFilterOpen] = useState<Record<string, boolean>>({});
  // A filter bar asked to take the keyboard (its button, ⌘F), with the column
  // a new condition starts on; cleared once the bar has done it.
  const [filterFocus, setFilterFocus] = useState<{ tab: string; seq: number; column: string | null } | null>(
    null,
  );
  // The row detail panel stays open or closed per connection, across its
  // tables; detailRows is the span of rows it describes (null until picked).
  const [detailPanels, setDetailPanels] = useState<Record<string, boolean>>(() => loadFlagMap(DETAIL_PANELS_KEY));
  const [detailRows, setDetailRows] = useState<SelectedRows | null>(null);
  // The same for the Structure and Index views' grids, with the rows they
  // read from; keyed "tab:view" so it only describes the grid it came from.
  const [structurePick, setStructurePick] = useState<{
    key: string;
    source: RowSource;
    rows: SelectedRows;
  } | null>(null);
  // Keyed by "conn:table" so a panel never shows another table's detail.
  const [rowDetailInfo, setRowDetailInfo] = useState<{ key: string; detail: TableDetail | null } | null>(
    null,
  );
  // Bumped whenever cached table details may be out of date.
  const [detailNonce, setDetailNonce] = useState(0);
  const [rowDetailLoading, setRowDetailLoading] = useState(false);
  const [cellQuickLook, setCellQuickLook] = useState<{ row: number; col: number; anchor: CellAnchor | null } | null>(
    null,
  );
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Safe mode belongs to each connection (kept by the server). One that never
  // chose its own follows the single app-wide setting older versions kept.
  const [defaultSafeMode] = useState<SafeMode>(() => {
    const raw = uiState.getItem("tablepeek.alert-mode");
    if (raw === "0" || raw === "1" || raw === "2") {
      return Number(raw) as SafeMode;
    }
    return uiState.getItem("tablepeek.safe-mode") === "0" ? 0 : 1;
  });
  // Choices made in this window win over connection lists fetched before the
  // server stored them; a failed save rolls its choice back.
  const [safeModeChoices, setSafeModeChoices] = useState<Record<string, SafeMode>>({});
  const safeModeSeqRef = useRef<Record<string, number>>({});
  const ownSafeMode =
    activeConnId === null
      ? undefined
      : (safeModeChoices[activeConnId] ?? conns.find((conn) => conn.id === activeConnId)?.safe_mode);
  const alertMode: SafeMode =
    ownSafeMode === 0 || ownSafeMode === 1 || ownSafeMode === 2 ? ownSafeMode : defaultSafeMode;
  const [snippetMenu, setSnippetMenu] = useState<{ x: number; y: number } | null>(null);
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number; anchor: Element } | null>(null);
  // A document connection's management dialog (create, import, export, rename, drop, stats).
  const [docAdmin, setDocAdmin] = useState<DocAdminRequest | null>(null);
  // A search connection's management dialog (create, import, export, delete, reindex, …).
  const [searchAdmin, setSearchAdmin] = useState<SearchAdminRequest | null>(null);
  // The search workbench's write confirmations (safe mode).
  const searchConfirm = useConfirm();
  // What the app asks of a key-value connection's workbench (palette, ⌘T).
  const [kvRequest, setKvRequest] = useState<RedisRequest | null>(null);
  const [metaNonce, setMetaNonce] = useState(0);
  const [pinnedTables, setPinnedTables] = useState<Record<string, string[]>>(() =>
    loadTableMap(PINNED_KEY),
  );
  const [countingTabId, setCountingTabId] = useState<string | null>(null);
  const countSeqRef = useRef(new Map<string, number>());
  // A far page jump or a count the server does in steps (token-paged
  // engines): how far it got, shown in the tab's footer with a stop.
  const [stepTask, setStepTask] = useState<StepTask | null>(null);
  // How to drop each tab's far-page walk still on its way, for a newer one.
  const stepStopRef = useRef(new Map<string, () => void>());
  // Tables whose structure couldn't be read: no automatic count asks again.
  const detailFailedRef = useRef(new Set<string>());
  const [columnsPickOpen, setColumnsPickOpen] = useState(false);
  const [createTableOpen, setCreateTableOpen] = useState(false);
  const [userMgrOpen, setUserMgrOpen] = useState(false);
  const [addQueryOpen, setAddQueryOpen] = useState(false);
  // Staged changes waiting on the discard warning, and what runs once dropped.
  const [discardPrompt, setDiscardPrompt] = useState<{
    sources: WindowedRowSource[];
    proceed(): void;
  } | null>(null);
  const [dbMenu, setDbMenu] = useState<DbMenuState | null>(null);
  // The import wizard: the format, and the destination when one was picked.
  const [importTarget, setImportTarget] = useState<{ format: ImportFormat; table: string | null } | null>(null);
  const [dumpTab, setDumpTab] = useState<"backup" | "restore" | null>(null);
  // Home's backup/restore: choosing which connection, then waiting for it to open.
  const [dumpPicker, setDumpPicker] = useState<{ kind: "backup" | "restore"; saved: SavedConnection[] } | null>(
    null,
  );
  const pendingDumpRef = useRef<{ target: PickTarget; kind: "backup" | "restore" } | null>(null);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [jobsRunning, setJobsRunning] = useState(0);
  // Finished exports still listed: the queue's button stays to show where
  // their files went.
  const [jobsSaved, setJobsSaved] = useState(0);
  const [settings, setSettings] = useState<AppSettings>(() => getSettings());
  // Rows a query run fetches at most (Settings → Data).
  const maxRows = settings.maxRows;
  const [settingsOpen, setSettingsOpen] = useState(false);
  // A page asked for when opening (the AI box's "open AI settings").
  const [settingsPage, setSettingsPage] = useState<{ id: SettingsPage } | undefined>(undefined);
  // The query tab whose AI edit box is open; switching tabs closes it.
  const [aiEditTab, setAiEditTab] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [, setPendingVersion] = useState(0);
  const [locked, setLocked] = useState<boolean>(() => getPasscodeHash() !== null);
  // Played once per launch as the app opens (Settings → Appearance), not over the lock screen.
  const [launchIntro, setLaunchIntro] = useState<boolean>(() => !locked && takeLaunchIntro(settings));
  // The bottom console stays open or closed per connection, like the row
  // detail panel. historyVersion bumps after each editor run so it refetches.
  const [consolePanels, setConsolePanels] = useState<Record<string, boolean>>(() =>
    loadFlagMap(CONSOLE_PANELS_KEY),
  );
  // Font colours picked for tables, per connection (sidebar names and tabs).
  const [tableColors, setTableColors] = useState<TableColorMap>(loadTableColors);
  const [consoleHeight, setConsoleHeight] = useState<number>(() => {
    const saved = Number(uiState.getItem(CONSOLE_HEIGHT_KEY));
    return Number.isFinite(saved) && saved >= CONSOLE_MIN ? saved : CONSOLE_DEFAULT;
  });
  const [historyVersion, setHistoryVersion] = useState(0);
  const [activityOpen, setActivityOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [paramPrompt, setParamPrompt] = useState<{
    conn: string;
    tabId: string;
    sql: string;
    params: string[];
    dialect: SqlDialect | undefined;
  } | null>(null);
  const [reviewPrompt, setReviewPrompt] = useState<{
    conn: string;
    tabId: string;
    sql: string;
    items: ReviewItem[];
  } | null>(null);
  // Several statements run at once in a tab: each one's result, and which is
  // shown. Per tab, so a run in another tab leaves them.
  const [resultSets, setResultSets] = useState<
    Record<
      string,
      {
        conn: string;
        tabId: string;
        entries: { label: string; sql: string; outcome: QueryOutcome }[];
        active: number;
      }
    >
  >({});
  // Statement results go with their tab (closed, or its connection closed).
  useEffect(() => {
    setResultSets((prev) => {
      const kept = Object.fromEntries(
        Object.entries(prev).filter(([tabId, set]) => {
          const tabs = workspaces[set.conn]?.tabs;
          return tabs !== undefined && tabById(tabs, tabId) !== null;
        }),
      );
      return Object.keys(kept).length === Object.keys(prev).length ? prev : kept;
    });
  }, [workspaces]);
  // A short note shown over the window for a moment ("nothing to run"): where
  // the result pane shows rows, the message view's note wouldn't be seen.
  const [flash, setFlash] = useState<string | null>(null);
  // A phone's width (dock.ts), and what only a phone shows: the row open in
  // its card, a held cell's menu, the filter and an edit waiting to be run.
  const narrow = useNarrowWindow();
  const keyboardOpen = useKeyboardOpen();
  const [rowCard, setRowCard] = useState<RowCard | null>(null);
  const [heldCell, setHeldCell] = useState<{ row: number; col: number; result: GridResult } | null>(null);
  const [phoneFilter, setPhoneFilter] = useState(false);
  const [phoneReview, setPhoneReview] = useState<{ sql: string; answer(run: boolean): void } | null>(null);
  const pullRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<HTMLDivElement | null>(null);
  const flashTimerRef = useRef(0);
  // What SQL completion knows of the connection: tables with their columns, and its foreign keys.
  const [schemaMap, setSchemaMap] = useState<Record<string, CompletionColumn[]>>({});
  const [relationList, setRelationList] = useState<CompletionRelation[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  // null keeps the stylesheet's default width.
  const [sidebarWidth, setSidebarWidth] = useState<number | null>(() =>
    storedWidth(SIDEBAR_WIDTH_KEY, clampSidebar),
  );
  const [detailWidth, setDetailWidth] = useState<number | null>(() =>
    storedWidth(DETAIL_WIDTH_KEY, clampDetail),
  );
  // The detail column while a document or search tab fills it: their views
  // portal what they have selected into this element (DocDetailPanel).
  const [docSlot, setDocSlot] = useState<HTMLElement | null>(null);
  // Those columns slide in and out as RowDetailPanel's does. A ref that
  // returns a cleanup is never called with null, so the cleanup clears the
  // slot itself.
  const detailMotion = usePanelMotion("right");
  const docSlotRef = useCallback(
    (element: HTMLElement | null) => {
      setDocSlot(element);
      const leave = detailMotion(element);
      return () => {
        setDocSlot(null);
        leave?.();
      };
    },
    [detailMotion],
  );
  const [splitSide, setSplitSide] = useState<"bottom" | "right">(() =>
    uiState.getItem("tablepeek.split-side") === "right" ? "right" : "bottom",
  );
  const favoriteSnippets = useMemo(
    () =>
      favorites
        .filter((favorite) => (favorite.keyword ?? "") !== "")
        .map((favorite) => ({
          keyword: favorite.keyword ?? "",
          name: favorite.name,
          sql: favorite.sql,
        })),
    [favorites],
  );
  useEffect(
    () =>
      subscribeJobs((jobs) => {
        setJobsRunning(jobs.filter((job) => job.status === "running").length);
        setJobsSaved(jobs.filter((job) => job.status === "done" && job.file !== undefined).length);
      }),
    [],
  );
  useEffect(() => subscribeSettings(setSettings), []);
  useEffect(() => {
    store.setActiveRunner(() => invalidateRef.current());
    return () => store.setActiveRunner(null);
  }, []);
  useEffect(
    () =>
      subscribePendingChanges(() => {
        setPendingVersion((value) => value + 1);
        keepChangedTabsRef.current();
      }),
    [],
  );
  useEffect(
    () => subscribeConnMeta(() => setConnMetaVersion((value) => value + 1)),
    [],
  );
  useEffect(() => {
    if (activeConnId !== null) {
      store.warmSocket();
    }
  }, [activeConnId]);
  useEffect(() => {
    // The console log used to live in the browser; history is on the server now.
    uiState.removeItem("tablepeek.query-log");
  }, []);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useEffect(() => {
    uiState.setItem("tablepeek.split-side", splitSide);
  }, [splitSide]);
  useEffect(() => {
    let alive = true;
    function load(): void {
      void store
        .fetchFavorites()
        .then((next) => {
          if (alive) {
            setFavorites(next);
            syncSavedQueryTabsRef.current(next);
          }
        })
        .catch(() => {});
    }
    load();
    window.addEventListener("tablepeek:favorites-changed", load);
    return () => {
      alive = false;
      window.removeEventListener("tablepeek:favorites-changed", load);
    };
  }, []);
  const editorRef = useRef<SqlEditorHandle | null>(null);
  const gridHostRef = useRef<GridHostHandle | null>(null);
  // The query result whose rows are being put in order (sortQueryResult).
  const sortingRef = useRef<WindowedRowSource | null>(null);
  const resultBodyRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const workspacesRef = useRef(workspaces);
  const activeConnIdRef = useRef(activeConnId);
  const prevConnRef = useRef<string | null>(null);
  const runningTabRef = useRef(runningTabId);
  const closedDuringRunRef = useRef<string | null>(null);
  // Data tabs whose open is still reading the table's structure.
  const openingTabsRef = useRef(new Set<string>());
  const focusRequestRef = useRef(false);
  const pendingEditorSqlRef = useRef<string | null>(null);
  // Saved-query write-backs waiting for typing to stop, by saved query id.
  const savedQueryWritesRef = useRef(new Map<string, { timer: number; sql: string }>());
  const syncSavedQueryTabsRef = useRef<(queries: Favorite[]) => void>(() => undefined);
  // The text a saved query's write last failed with, so a catch-up doesn't
  // retry (and report) it on every change.
  const failedWritesRef = useRef(new Map<string, string>());
  const keepChangedTabsRef = useRef<() => void>(() => undefined);
  // Closing the page mustn't lose the last edit to a saved query's tab.
  useEffect(() => {
    function onPageHide(): void {
      editorRef.current?.flush();
      for (const [id, pending] of savedQueryWritesRef.current) {
        window.clearTimeout(pending.timer);
        void store.updateFavorite(id, { sql: pending.sql }, { keepalive: true }).catch(() => undefined);
      }
      savedQueryWritesRef.current.clear();
    }
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);
  const connectOpenRef = useRef(connectOpen);
  const fsOpenRef = useRef(fsOpen);
  const detailPanelOpenRef = useRef(false);
  const cellQuickLookRef = useRef(cellQuickLook);
  const exportTargetRef = useRef(exportTarget);
  const importTargetRef = useRef(importTarget);
  const paramPromptRef = useRef(paramPrompt);
  const resultSetsRef = useRef(resultSets);
  const reviewPromptRef = useRef(reviewPrompt);
  const dumpTabRef = useRef(dumpTab);
  const jobsOpenRef = useRef(jobsOpen);
  const historyReadyRef = useRef(false);
  const historyNavRef = useRef(false);
  const paletteOpenRef = useRef(paletteOpen);
  const settingsOpenRef = useRef(settingsOpen);
  const lockedRef = useRef(locked);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const activityOpenRef = useRef(activityOpen);
  const metricsOpenRef = useRef(metricsOpen);
  const detailCacheRef = useRef(new Map<string, TableDetail>());
  const detailLoadsRef = useRef(new Map<string, Promise<TableDetail | null>>());
  const shortcutRef = useRef<(action: KeyAction) => void>(() => {});
  // Whether the app takes a key that is only its own in some places.
  const claimsKeyRef = useRef<(action: KeyAction, target: Element | null, modal: boolean) => boolean>(
    () => true,
  );
  // A result dropped by the server while changes were being applied.
  const missedInvalidateRef = useRef(false);
  const lastSelectionRef = useRef<SelectedRows | null>(null);
  // A drag changes the selection many times a frame; the panel follows once per frame.
  const selectionFrameRef = useRef(0);
  const lastStructurePickRef = useRef<{ key: string; source: RowSource; rows: SelectedRows } | null>(null);
  const structureFrameRef = useRef(0);
  const invalidateRef = useRef<() => void>(() => {});
  const applyingRef = useRef(false);
  const cycleViewRef = useRef<(delta: -1 | 1) => void>(() => {});
  const tabAtRef = useRef<(position: number) => boolean>(() => false);
  const formatRef = useRef<(mode: "beautify" | "minify") => void>(() => {});
  // Each query tab's last Beautify: the text it replaced and what it wrote, so
  // Beautify again on that result puts the text back.
  const beautifiedRef = useRef(new Map<string, { before: string; after: string }>());
  const serverConnRef = useRef(false);

  workspacesRef.current = workspaces;
  // What a connection's own UI state (panels, table colours) is kept under:
  // its saved connection (and the database it's on: tables of one database
  // aren't another's), else its file, which outlive the id a session gets
  // each time it opens.
  function stableKeyOf(connId: string): string {
    const conn = connsRef.current.find((entry) => entry.id === connId);
    if (conn?.saved_id) {
      const at = workspacesRef.current[connId]?.meta.path;
      return at ? `saved:${conn.saved_id}@${at}` : `saved:${conn.saved_id}`;
    }
    if (conn?.demo) {
      return "demo";
    }
    return conn?.path ? `file:${conn.path}` : connId;
  }
  const connsRef = useRef(conns);
  // Connections whose close is on its way to the server: no list fetched
  // meanwhile brings their tabs back.
  const closingConnsRef = useRef(new Set<string>());
  connsRef.current = conns;

  // A fetched connection list, seen at once by code that runs before the next
  // render (entering a connection just opened).
  function commitConns(list: ConnSummary[]): void {
    const shown = list.filter((conn) => !closingConnsRef.current.has(conn.id));
    connsRef.current = shown;
    setConns(shown);
  }

  // Where a connection's query drafts are kept: its saved connection, any
  // database on it (query tabs belong to the connection), else its stable key.
  function draftKeyOf(connId: string): string {
    const conn = connsRef.current.find((entry) => entry.id === connId);
    return conn?.saved_id ? `saved:${conn.saved_id}` : stableKeyOf(connId);
  }
  const activeKey = activeConnId !== null ? stableKeyOf(activeConnId) : null;

  activeConnIdRef.current = activeConnId;
  runningTabRef.current = runningTabId;
  connectOpenRef.current = connectOpen;
  fsOpenRef.current = fsOpen;
  // The side and bottom panels start open; closing one is what's remembered.
  detailPanelOpenRef.current = activeKey !== null && detailPanels[activeKey] !== false;
  const detailSlotOpen = detailPanelOpenRef.current;
  const detailSlot = useMemo<DetailSlot>(() => ({ element: docSlot, open: detailSlotOpen, setOpen: (open) => setDetailPanelOpen(open) }), [docSlot, detailSlotOpen]);
  cellQuickLookRef.current = cellQuickLook;
  exportTargetRef.current = exportTarget;
  importTargetRef.current = importTarget;
  paramPromptRef.current = paramPrompt;
  resultSetsRef.current = resultSets;
  reviewPromptRef.current = reviewPrompt;
  dumpTabRef.current = dumpTab;
  jobsOpenRef.current = jobsOpen;
  paletteOpenRef.current = paletteOpen;
  settingsOpenRef.current = settingsOpen;
  lockedRef.current = locked;
  activityOpenRef.current = activityOpen;
  metricsOpenRef.current = metricsOpen;

  const workspace = activeConnId !== null ? (workspaces[activeConnId] ?? null) : null;
  const tabs = workspace?.tabs ?? null;
  const meta = workspace?.meta ?? null;
  // The connected engine, what it can do, and its SQL (none for an engine
  // without SQL or one this page doesn't know).
  const activeEngine = meta !== null ? engineById(meta.kind) : undefined;
  // A document store (MongoDB): its own sidebar and tabs instead of the SQL ones.
  const documentConn = activeEngine?.workbench === "document";
  // A document database's collection names, from the connection's `db.collection` list.
  const collectionsOf = (db: string): string[] =>
    (meta?.tables ?? []).filter((name) => name.startsWith(`${db}.`)).map((name) => name.slice(db.length + 1));
  // A search engine (Elasticsearch, OpenSearch): its own sidebar and tabs too.
  const searchConn = activeEngine?.workbench === "search";
  const searchHost: SearchHost | null =
    searchConn && activeConnId !== null ? { conn: activeConnId, notify, confirm: searchConfirm.confirm, safeMode: alertMode, readOnly: false } : null;
  const caps = meta !== null ? capabilitiesOf(meta) : undefined;
  // A key-value store (Redis): key browser, key tabs, console, INFO.
  const kvConn = activeEngine?.workbench === "keyvalue";
  // The database it works in: the last part of `redis://host:port/<db>`.
  const kvDb = kvConn && meta?.path ? Number(/\/(\d+)$/.exec(meta.path)?.[1] ?? 0) : 0;
  const kvAddress = kvConn && meta?.path ? (/^\w+:\/\/(?:[^@/]*@)?([^/]+)/.exec(meta.path)?.[1] ?? "") : "";
  // Its workbench's state, kept in the connection's one tab.
  const kvState = (kvConn ? tabs?.tabs.find((tab): tab is RedisTab => tab.kind === "redis")?.redis : undefined) ?? DEFAULT_REDIS_STATE;
  const sqlDialect = activeEngine?.sql;
  const home = activeConnId === null || workspace === null;
  const activeTab = tabs !== null ? activeTabOf(tabs) : null;
  // AI writes SQL only while turned on in Settings, in a SQL connection's query tab.
  const aiStatus = useSyncExternalStore(store.subscribeAi, store.getAiStatus);
  const aiReady = aiStatus?.enabled === true && activeEngine?.workbench === "sql" && activeTab?.kind === "query";
  const aiEditOpen = aiReady && activeTab !== null && aiEditTab === activeTab.id;
  // Suggestions as the user types fail quietly in the editor; the latest
  // failure shows on its AI button. One only Settings fixes (AI or
  // suggestions off, no model, signed out, a usage limit) stops them until
  // the AI settings change (a new status).
  const [aiCompleteFailure, setAiCompleteFailure] = useState<{ error: unknown; stopped: AiStatus | null } | null>(null);
  const aiCompleteOn =
    aiReady && aiStatus?.autocomplete === true && (aiCompleteFailure?.stopped == null || aiCompleteFailure.stopped !== aiStatus);
  const aiComplete = useMemo<AiCompleteSource | null>(
    () =>
      aiCompleteOn
        ? (before, after, signal) =>
            store.completeSql(activeConnIdRef.current, before, after, signal).then(
              (completion) => {
                setAiCompleteFailure(null);
                return completion;
              },
              (error: unknown) => {
                if (!(error instanceof DOMException && error.name === "AbortError")) {
                  const code = error instanceof ApiRequestError ? error.code : "";
                  setAiCompleteFailure({ error, stopped: AI_COMPLETE_STOPS[code] ? store.getAiStatus() : null });
                }
                throw error;
              },
            )
        : null,
    [aiCompleteOn],
  );
  // The failure the AI button shows, while suggestions are on in Settings.
  const aiCompleteProblem = aiStatus?.autocomplete === true ? aiCompleteFailure : null;
  useEffect(() => {
    // Unknown or unreachable: AI stays hidden; the Settings page says why.
    store.fetchAi().catch(() => undefined);
  }, []);
  const activeDataTab = activeTab !== null && activeTab.kind === "data" ? activeTab : null;
  // What the result's table says about each column (key, type, foreign key):
  // the grid colours keys and puts ⌃⌄ and → on the cells that take them.
  const resultTable = activeDataTab?.table ?? state.result?.meta.sourceTable ?? null;
  const resultDetail =
    activeDataTab?.detail ??
    (activeConnId !== null && resultTable !== null
      ? detailCacheRef.current.get(`${activeConnId}:${resultTable}`)
      : undefined);
  // A transaction the editor ended: data tabs whose rows the server dropped load
  // again when shown; rolled-back ones read their reverted rows again.
  useEffect(() => {
    function onTxEnded(event: Event): void {
      const detail = (event as CustomEvent<{
        conn: string;
        ownerId: string | null;
        rolledBack: boolean;
        invalidated: boolean;
      }>).detail;
      const ws = workspacesRef.current[detail.conn];
      if (ws === undefined || (!detail.rolledBack && !detail.invalidated)) {
        return;
      }
      let tabsState = ws.tabs;
      for (const tab of ws.tabs.tabs) {
        if ((tab.kind !== "data" && tab.kind !== "query") || tab.id === detail.ownerId || tab.source === undefined) {
          continue;
        }
        // Staged edits stay: they target rows by key, and the next reload of
        // that tab asks before dropping them.
        if (tab.source.hasPending()) {
          continue;
        }
        if (detail.invalidated && tab.kind === "data") {
          tab.source.dispose();
          tabsState = patchTab(tabsState, tab.id, { source: undefined, meta: undefined });
          autoHydratedRef.current.delete(`${detail.conn}:${tab.id}`);
        } else if (detail.invalidated) {
          // A query's rows can't be read again from a dropped session, and a
          // query isn't re-run behind the user's back: it says so instead.
          tab.source.dispose();
          tabsState = patchTab(tabsState, tab.id, {
            source: undefined,
            meta: undefined,
            info: t("결과가 만료되었습니다. 다시 실행하세요"),
          });
        } else if (detail.rolledBack) {
          // Rows read again from the server's reverted copy.
          tab.source.clearWindows();
        }
      }
      if (tabsState !== ws.tabs) {
        commitWorkspaces({ ...workspacesRef.current, [detail.conn]: { ...ws, tabs: tabsState } });
      }
      // A run's other statements' results went with their sessions, or hold
      // rows the rollback reverted.
      if (detail.invalidated) {
        dropResultSets(detail.conn);
      } else {
        for (const set of Object.values(resultSetsRef.current)) {
          if (set.conn !== detail.conn || set.tabId === detail.ownerId) {
            continue;
          }
          for (const entry of set.entries) {
            if (entry.outcome.kind === "ok" && !entry.outcome.result.source.hasPending()) {
              entry.outcome.result.source.clearWindows();
            }
          }
        }
      }
    }
    window.addEventListener("tablepeek:tx-ended", onTxEnded);
    return () => window.removeEventListener("tablepeek:tx-ended", onTxEnded);
  }, []);

  // The connection's open transaction follows the store, so re-activating the
  // workspace (a refresh, a connection switch) brings the TX controls back.
  useEffect(() => {
    const conn = state.connId;
    const ws = conn !== null ? workspacesRef.current[conn] : undefined;
    if (conn !== null && ws !== undefined && ws.tx !== state.tx) {
      commitWorkspaces({ ...workspacesRef.current, [conn]: { ...ws, tx: state.tx } });
    }
  }, [state.connId, state.tx]);

  // A data tab without its table's structure (restored after a reload, opened
  // by a foreign key) reads it, so keys and cell buttons show.
  const missingDetail = activeDataTab !== null && activeDataTab.detail === undefined;
  useEffect(() => {
    const conn = activeConnId;
    const tab = activeDataTab;
    // A tab still being opened reads its structure itself.
    if (conn === null || tab === null || !missingDetail || openingTabsRef.current.has(tab.id)) {
      return;
    }
    void ensureDetail(conn, tab.table).then((detail) => {
      const latest = detail === null ? null : tabsOf(conn);
      const target = latest !== null ? tabById(latest, tab.id) : null;
      if (latest !== null && target !== null && target.kind === "data" && target.detail === undefined) {
        setTabsFor(conn, patchTab(latest, tab.id, { detail: detail ?? undefined }));
      }
    });
    // ensureDetail and the tab helpers read refs; the tab's id is what matters.
  }, [activeConnId, activeDataTab?.id, missingDetail]);
  // A menu belongs to the rows it was opened on.
  useEffect(() => {
    setMenu((current) => (current !== null && current.result !== state.result ? null : current));
  }, [state.result]);
  const gridSpecs = useMemo(
    () =>
      state.result === null || sqlDialect === undefined
        ? null
        : withResultKinds(
            specsForTable(state.result.meta.columns, resultDetail, sqlDialect),
            state.result.meta.columnKinds,
            state.result.meta.columns.length,
          ),
    [state.result, resultDetail, sqlDialect],
  );
  const dataView = activeDataTab !== null && (activeDataTab.view ?? "data") === "data";
  const schemaKey = meta
    ? `${meta.kind}:${meta.path ?? ""}:${meta.tables.length}:${metaNonce}`
    : `none:${metaNonce}`;
  useEffect(() => {
    // SQL completion's tables and joins; a document connection has none.
    if (activeConnId === null || sqlDialect === undefined) {
      setSchemaMap({});
      setRelationList([]);
      return;
    }
    let alive = true;
    // Shares the sidebar's cached/in-flight schema instead of a second request.
    void loadSchema(activeConnId, false, schemaKey)
      .then((tables) => {
        if (!alive) {
          return;
        }
        const map: Record<string, CompletionColumn[]> = {};
        for (const table of tables) {
          map[table.name] = table.columns.map((column) => ({
            name: column.name,
            type: column.decl_type,
            notNull: column.not_null,
            pk: column.pk,
          }));
        }
        setSchemaMap(map);
      })
      .catch(() => {});
    // A server without /api/relations still completes; joins then come from names alone.
    void loadRelations(activeConnId, false, schemaKey)
      .then((relations) => {
        if (alive) {
          setRelationList(
            relations.map((relation) => ({
              table: relation.table,
              columns: relation.columns,
              refTable: relation.ref_table,
              refColumns: relation.ref_columns,
            })),
          );
        }
      })
      .catch(() => {
        if (alive) {
          setRelationList([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [activeConnId, schemaKey]);

  // The connection picked for backup/restore is now active with its schema: open the dump window.
  useEffect(() => {
    const pending = pendingDumpRef.current;
    if (pending === null || activeConnId === null || meta === null) {
      return;
    }
    const active = conns.find((conn) => conn.id === activeConnId);
    const { connId, savedId } = pending.target;
    if (connId === activeConnId || (savedId !== undefined && active?.saved_id === savedId)) {
      pendingDumpRef.current = null;
      setDumpTab(pending.kind);
    }
  }, [activeConnId, meta, conns]);

  // A server holding several databases the connection can move between.
  const serverConn = caps?.databases === "switch";
  const tabIds = tabs !== null ? tabs.tabs.map((tab) => tab.id) : EMPTY_TABLES;
  const dataMeta = activeDataTab ? (activeDataTab.meta ?? null) : null;
  const sortIndicators: SortIndicator[] | undefined = dataMeta
    ? (activeDataTab?.sorts ?? [])
        .map((sort) => ({ columnIndex: dataMeta.columns.indexOf(sort.column), dir: sort.dir }))
        .filter((indicator) => indicator.columnIndex >= 0)
    : state.result?.source.sortMarks();
  const columnEntries: ColumnEntry[] = (() => {
    if (!activeDataTab) {
      return [];
    }
    const detailCols = (activeDataTab.detail?.columns ?? []).map((column) => ({
      name: column.name,
      pk: column.pk,
    }));
    const metaPk = activeDataTab.meta?.pk ?? [];
    const metaCols = (activeDataTab.meta?.columns ?? []).map((name) => ({
      name,
      pk: metaPk.includes(name),
    }));
    const base = detailCols.length > 0 ? detailCols : metaCols;
    if (base.length === 0) {
      return [];
    }
    const visible = activeDataTab.columns ?? null;
    if (visible === null) {
      return base.map((column) => ({ name: column.name, visible: true, pk: column.pk }));
    }
    const pkByName = new Map(base.map((column) => [column.name, column.pk]));
    const entries: ColumnEntry[] = visible.map((name) => ({
      name,
      visible: true,
      pk: pkByName.get(name) ?? false,
    }));
    for (const column of base) {
      if (!visible.includes(column.name)) {
        entries.push({ name: column.name, visible: false, pk: column.pk });
      }
    }
    return entries;
  })();

  // Closed query tabs this connection can bring back: SQL saved when they
  // closed (or last typed), not open now.
  function closedDrafts(conn: string): { tabId: string; draft: QueryDraft }[] {
    const key = draftKeyOf(conn);
    adoptDrafts(conn, key);
    const open = new Set((tabsOf(conn)?.tabs ?? []).map((tab) => tab.id));
    return listDrafts(key).filter((entry) => !open.has(entry.tabId));
  }

  // The closed numbered query tabs a new tab brings back, lowest number first;
  // renamed tabs, plans and saved queries stay in the palette's drafts.
  function reopenableDrafts(conn: string): { tabId: string; draft: QueryDraft }[] {
    return closedDrafts(conn)
      .filter((entry) => !entry.draft.favorite && queryNumberOf(entry.draft.title) !== null)
      .sort((a, b) => (queryNumberOf(a.draft.title) ?? 0) - (queryNumberOf(b.draft.title) ?? 0));
  }

  // A new query tab's number: the smallest one neither an open tab nor a
  // closed tab waiting to come back uses.
  function nextQueryNumber(conn: string): number {
    const open = (tabsOf(conn)?.tabs ?? []).filter((tab) => tab.kind === "query").map((tab) => tab.title);
    return freeQueryNumber([...open, ...reopenableDrafts(conn).map((entry) => entry.draft.title)]);
  }

  // The tab a connection opens with: a document connection's mongosh tab;
  // else the first closed query tab, else a new one seeded with a query on
  // its first table.
  function firstTabOf(conn: string, meta: EngineMeta): WorkbenchTab {
    if (engineById(meta.kind)?.workbench === "document") {
      return createMongoshTab(1, documentDbOf(meta), "");
    }
    if (engineById(meta.kind)?.workbench === "search") {
      return createSearchConsoleTab(1, "");
    }
    if (engineById(meta.kind)?.workbench === "keyvalue") {
      return createRedisTab(DEFAULT_REDIS_STATE);
    }
    const reopen = reopenableDrafts(conn)[0];
    if (reopen === undefined) {
      return createQueryTab(nextQueryNumber(conn), seedSqlForMeta(meta));
    }
    removeDraft(draftKeyOf(conn), reopen.tabId);
    return { ...createQueryTab(1, reopen.draft.sql), title: reopen.draft.title };
  }

  // The database a document connection works in first: the one its
  // collection list (`db.collection` names) starts with.
  function documentDbOf(meta: EngineMeta): string {
    const first = meta.tables[0];
    return first !== undefined && first.includes(".") ? first.slice(0, first.indexOf(".")) : "test";
  }

  // A collection tab: the open one for `db.coll`, else a new one; `newTab`
  // (the sidebar's middle-click, ⌘-click, 새 탭에서 열기) always a new one.
  function openCollectionTab(db: string, coll: string, view = false, newTab = false): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (conn === null || current === null) {
      return;
    }
    const open = newTab ? undefined : current.tabs.find((tab) => tab.kind === "collection" && tab.db === db && tab.coll === coll);
    if (open !== undefined) {
      activate(open.id);
      return;
    }
    const tab = createCollectionTab(db, coll, view);
    setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
  }

  // A database's 변경 보기 tab, or a GridFS bucket's tab: the open one, else
  // a new one (always, with `newTab`).
  function openDocDbTab(kind: "watch" | "gridfs", db: string, bucket = "", newTab = false): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (conn === null || current === null) {
      return;
    }
    const open = newTab ? undefined : current.tabs.find((tab) => (kind === "watch" ? tab.kind === "watch" && tab.db === db : tab.kind === "gridfs" && tab.db === db && tab.bucket === bucket));
    if (open !== undefined) {
      activate(open.id);
      return;
    }
    const tab = kind === "watch" ? createWatchTab(db) : createGridFsTab(db, bucket);
    setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
  }

  // A new mongosh tab on `db` (the database of the tab in front by default).
  function openMongoshTab(db?: string, text = ""): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    const ws = conn !== null ? workspacesRef.current[conn] : undefined;
    if (conn === null || current === null || ws === undefined) {
      return;
    }
    const front = activeTabOf(current);
    const target = db ?? (front !== null && (front.kind === "collection" || front.kind === "mongosh") ? front.db : documentDbOf(ws.meta));
    const used = new Set(current.tabs.filter((tab) => tab.kind === "mongosh").map((tab) => tab.title));
    let seq = 1;
    while (used.has(`mongosh ${seq}`)) {
      seq += 1;
    }
    const tab = createMongoshTab(seq, target, text);
    setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
  }

  // A search connection's index (alias, data stream) tab: the open one, else
  // a new one (always, with `newTab`).
  function openSearchIndexTab(index: string, target: TargetKind, newTab = false): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (conn === null || current === null) {
      return;
    }
    const open = newTab ? undefined : current.tabs.find((tab) => tab.kind === "searchIndex" && tab.index === index);
    if (open !== undefined) {
      activate(open.id);
      return;
    }
    const tab = createSearchIndexTab(index, target);
    setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
  }

  // A new Dev Tools console tab, numbered after the open ones.
  function openSearchConsoleTab(text = ""): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (conn === null || current === null) {
      return;
    }
    const used = new Set(current.tabs.flatMap((tab) => (tab.kind === "searchConsole" ? [Number(/(\d+)$/.exec(tab.title)?.[1] ?? 0)] : [])));
    let seq = 1;
    while (used.has(seq)) {
      seq += 1;
    }
    const tab = createSearchConsoleTab(seq, text);
    setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
  }

  function openSearchClusterTab(): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (conn === null || current === null) {
      return;
    }
    const open = current.tabs.find((tab) => tab.kind === "searchCluster");
    if (open !== undefined) {
      activate(open.id);
      return;
    }
    activateNewTab(conn, createSearchClusterTab());
  }

  function openSearchSecurityTab(): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (conn === null || current === null) {
      return;
    }
    const open = current.tabs.find((tab) => tab.kind === "searchSecurity");
    if (open !== undefined) {
      activate(open.id);
      return;
    }
    activateNewTab(conn, createSearchSecurityTab());
  }

  // A key-value connection's workbench state, kept in its one tab (tabs of
  // any other kind are dropped: the workbench has none).
  function setRedisState(redis: RedisState): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (conn === null || current === null) {
      return;
    }
    const tab = current.tabs.find((entry) => entry.kind === "redis");
    if (tab !== undefined) {
      setTabsFor(conn, patchTab(current, tab.id, { redis }));
      return;
    }
    const created = createRedisTab(redis);
    setTabsFor(conn, { tabs: [created], activeId: created.id });
  }

  function askRedis(kind: RedisRequest["kind"]): void {
    setKvRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, kind }));
  }

  // After a search management dialog: the sidebar reads again, a new index
  // opens, a deleted one's tabs close.
  function applySearchAdminEffect(effect: SearchAdminEffect): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    setDocRefreshSeq((value) => value + 1);
    void refreshActiveMeta();
    if (conn === null || current === null) {
      return;
    }
    if (effect.kind === "created") {
      openSearchIndexTab(effect.index, "index");
    } else if (effect.kind === "deleted") {
      for (const tab of current.tabs) {
        if (tab.kind === "searchIndex" && tab.index === effect.index) {
          closeTabById(tab.id, true);
        }
      }
    }
  }

  // After a management dialog: the sidebar and the collection tabs read
  // again, the connection's collection list (completion) is refreshed, and
  // tabs follow their collection — a new one opens, a renamed one's tabs
  // retarget, a dropped one's (or a dropped database's) tabs close.
  function applyDocAdminEffect(effect: DocAdminEffect): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    setDocRefreshSeq((value) => value + 1);
    void refreshActiveMeta();
    if (conn === null || current === null) {
      return;
    }
    if (effect.kind === "created") {
      openCollectionTab(effect.db, effect.coll, effect.view);
    } else if (effect.kind === "renamed") {
      let next = current;
      for (const tab of current.tabs) {
        if (tab.kind === "collection" && tab.db === effect.db && tab.coll === effect.from) {
          next = patchTab(next, tab.id, { coll: effect.to, title: effect.to });
        }
      }
      setTabsFor(conn, next);
    } else if (effect.kind === "dropped") {
      for (const tab of current.tabs) {
        if (tab.kind === "collection" && tab.db === effect.db && (effect.coll === null || tab.coll === effect.coll)) {
          closeTabById(tab.id, true);
        }
      }
    }
  }

  function tabsOf(conn: string): TabsState | null {
    return workspacesRef.current[conn]?.tabs ?? null;
  }

  function commitWorkspaces(next: Record<string, Workspace>): void {
    workspacesRef.current = next;
    setWorkspaces(next);
  }

  function setTabsFor(conn: string, next: TabsState): void {
    const ws = workspacesRef.current[conn];
    if (ws === undefined) {
      return;
    }
    commitWorkspaces({ ...workspacesRef.current, [conn]: { ...ws, tabs: next } });
  }

  function updateActiveTabs(updater: (tabsState: TabsState) => TabsState): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    setTabsFor(conn, updater(current));
  }

  function handleOutcome(conn: string, tabId: string, outcome: QueryOutcome): boolean {
    if (closedDuringRunRef.current === tabId) {
      closedDuringRunRef.current = null;
      if (outcome.kind === "ok") {
        outcome.result.source.dispose();
      }
      return false;
    }
    const current = tabsOf(conn);
    if (current === null) {
      if (outcome.kind === "ok") {
        outcome.result.source.dispose();
      }
      return false;
    }
    if (activeConnIdRef.current === conn && current.activeId === tabId) {
      const view = tabById(current, tabId)?.kind === "data" ? "grid" : viewOfOutcome(outcome);
      if (view !== null) {
        setResultView(view);
      }
    }
    const existing = tabById(current, tabId);
    // The tab closed (or was replaced) while its run was out: nothing shows it.
    if (existing === null) {
      if (outcome.kind === "ok") {
        outcome.result.source.dispose();
      }
      return false;
    }
    if (
      existing &&
      (existing.kind === "query" || existing.kind === "data") &&
      existing.source &&
      outcome.kind === "ok" &&
      existing.source !== outcome.result.source
    ) {
      existing.source.dispose();
    }
    setTabsFor(conn, patchFromOutcome(current, tabId, outcome));
    return true;
  }

  // False when nothing started: the connection is busy, staged changes are
  // waiting on the discard warning, or the workspace is gone.
  function runDataWith(conn: string, tab: DataTab, spec: DataRunSpec, detailAsked = false): boolean {
    const current = store.getState();
    if (current.status === "running" && current.connId === conn) {
      return false;
    }
    const known = tabsOf(conn);
    const live = known !== null ? tabById(known, tab.id) : null;
    if (live !== null && live.kind === "data" && !guardPending([live.source], () => runDataWith(conn, tab, spec))) {
      return false;
    }
    const dialect = sqlDialect;
    if (dialect === undefined) {
      return false;
    }
    const pk =
      tab.pkColumns ??
      primaryKeyOf(detailCacheRef.current.get(`${conn}:${tab.table}`)) ??
      tab.meta?.pk ??
      null;
    const cursor = caps?.cursor_paging === true;
    // Rows of a table with a key are read with what tells them apart where
    // the key doesn't (ClickHouse's part and offset).
    const schemaTable = (peekSchema(conn, false) ?? peekSchema(conn, true) ?? []).find(
      (schema) => schema.name === tab.table,
    );
    const keyed = (pk !== null && pk.length > 0) || schemaTable?.columns.some((column) => column.pk) === true;
    // A table the sidebar hasn't listed yet (made a moment ago): its key is
    // read first, so even the first page carries what tells its rows apart.
    if (
      !keyed &&
      !detailAsked &&
      dialect.rowIdentity !== undefined &&
      schemaTable === undefined &&
      !detailCacheRef.current.has(`${conn}:${tab.table}`)
    ) {
      void ensureDetail(conn, tab.table).then(() => runDataWith(conn, tab, spec, true));
      return true;
    }
    const sql = buildDataSql({
      dialect,
      table: tab.table,
      filter: spec.filter,
      sorts: spec.sorts,
      pk,
      columns: tab.columns ?? null,
      identity: keyed ? dialect.rowIdentity : undefined,
      limit: spec.pageSize,
      offset: cursor ? 0 : spec.offset,
    });
    // Tokens continue the statement they came from: the tab's are kept while
    // it reads the same statement (another page, another page size) and
    // dropped with a filter, sort or column change.
    let marks: Map<number, string> | undefined;
    if (cursor) {
      marks = new Map(tab.pageMarks?.sql === sql ? tab.pageMarks.at : []);
      for (const [at, token] of spec.marks ?? []) {
        marks.set(at, token);
      }
    }
    const offset = spec.offset;
    const token = marks !== undefined && offset > 0 ? marks.get(offset) : undefined;
    if (marks !== undefined && offset > 0 && token === undefined) {
      // No token leads to this page yet: the server walks there first.
      walkTo(conn, tab, spec, sql, marks);
      return true;
    }
    const tabsState = tabsOf(conn);
    if (tabsState === null) {
      return false;
    }
    setTabsFor(
      conn,
      patchTab(tabsState, tab.id, {
        sql,
        offset,
        pageSize: spec.pageSize,
        filter: spec.filter ?? undefined,
        sorts: spec.sorts ?? undefined,
        pageMarks: marks !== undefined ? { sql, at: marks } : undefined,
      }),
    );
    setRunningTabId(tab.id);
    // A reload of what the tab shows (Refresh, F5) counts again; paging or
    // sorting keeps the count of the same filter.
    const reload =
      offset === tab.offset &&
      spec.pageSize === tab.pageSize &&
      JSON.stringify(spec.filter ?? null) === JSON.stringify(tab.filter ?? null) &&
      JSON.stringify(spec.sorts ?? null) === JSON.stringify(tab.sorts ?? null);
    const countKey = filterKey(spec.filter, dialect);
    // The table in front read again: its columns keep their widths (and the
    // same rows their scroll), so the header doesn't jump when a sort, page
    // or filter swaps the rows under it.
    const keepView =
      live !== null &&
      live.kind === "data" &&
      live.source !== undefined &&
      activeConnIdRef.current === conn &&
      known?.activeId === tab.id;
    if (keepView) {
      gridHostRef.current?.keepViewOnNextResult(reload ? "all" : "columns");
    }
    void store.runQuery(conn, sql, spec.pageSize, tab.id, false, token).then((outcome) => {
      // A run for another tab may already have started (the next table's load).
      setRunningTabId((value) => (value === tab.id ? null : value));
      const applied = handleOutcome(conn, tab.id, outcome);
      if (applied && outcome.kind === "error" && (spec.filter?.rows.some(inEffect) ?? false)) {
        // A filter just changed, or one that failed already, failed: the
        // filter row says so instead of the grid.
        const filterChanged = JSON.stringify(spec.filter) !== JSON.stringify(tab.filter ?? null);
        const latest = tabsOf(conn);
        if (latest !== null && (filterChanged || tab.errorFrom === "filter")) {
          setTabsFor(conn, patchTab(latest, tab.id, { errorFrom: "filter" }));
        }
      }
      if (!applied || outcome.kind !== "ok") {
        // No rows came to keep the view for: another table mustn't inherit it.
        if (keepView) {
          gridHostRef.current?.keepViewOnNextResult(null);
        }
        return;
      }
      if (outcome.result.meta.rowCount === 0 && offset > 0) {
        const back = Math.max(0, offset - spec.pageSize);
        let kept = marks;
        if (marks !== undefined) {
          // The token led past the last row: the rows before it are all of
          // them, and it leads nowhere now.
          kept = new Map(marks);
          kept.delete(offset);
          const latest = tabsOf(conn);
          if (latest !== null) {
            setTabsFor(conn, patchTab(latest, tab.id, { count: offset, countFilter: countKey }));
          }
        }
        runDataWith(
          conn,
          { ...tab, meta: outcome.result.meta, pageMarks: kept !== undefined ? { sql, at: kept } : undefined },
          { ...spec, offset: back, marks: undefined },
        );
        return;
      }
      const rows = outcome.result.meta.rowCount;
      const next = outcome.result.meta.nextPage;
      if (marks !== undefined && next !== undefined) {
        // Next goes on from the token this page ended at.
        const latest = tabsOf(conn);
        const latestTab = latest !== null ? tabById(latest, tab.id) : null;
        if (latest !== null && latestTab !== null && latestTab.kind === "data" && latestTab.pageMarks?.sql === sql) {
          const at = new Map(latestTab.pageMarks.at);
          at.set(offset + rows, next);
          setTabsFor(conn, patchTab(latest, tab.id, { pageMarks: { sql, at } }));
        }
      }
      const last = marks !== undefined ? next === undefined : !outcome.result.meta.truncated && rows < spec.pageSize;
      if (last) {
        // The last page: the total needs no count.
        const latest = tabsOf(conn);
        if (latest !== null) {
          setTabsFor(conn, patchTab(latest, tab.id, { count: offset + rows, countFilter: countKey }));
        }
      } else if (tab.count !== undefined && (tab.countFilter ?? "") === countKey) {
        // Counted already: a reload (Refresh, the rerun after Apply) brings
        // the count up to date; paging or sorting doesn't change it.
        if (reload) {
          void refreshCount(conn, tab.id, false);
        }
      } else {
        autoCount(conn, tab.id, tab.table);
      }
    });
    return true;
  }

  // A page of a token-paged table no token leads to yet (a jump by OFFSET,
  // Prev past what was read): the server walks the rows before it from the
  // nearest token known, without sending them here and noting tokens on
  // the way, a step at a time with the footer showing how far it got. The
  // page is then read from where the walk stopped. Stopped midway, the
  // tokens found stay for the next try.
  function walkTo(conn: string, tab: DataTab, spec: DataRunSpec, sql: string, marks: Map<number, string>): void {
    let from = 0;
    let page: string | undefined;
    for (const [at, token] of marks) {
      if (at <= spec.offset && at > from) {
        from = at;
        page = token;
      }
    }
    // A newer jump on the same tab replaces one still on its way.
    stepStopRef.current.get(tab.id)?.();
    const stop = { stopped: false };
    const target = spec.offset;
    const label = (done: number): string =>
      t("{row}행째로 가는 중 · {done} / {total}행 건너뜀", {
        row: (target + 1).toLocaleString(uiLocale()),
        done: done.toLocaleString(uiLocale()),
        total: (target - from).toLocaleString(uiLocale()),
      });
    const task: StepTask = {
      tabId: tab.id,
      label: label(0),
      fraction: 0,
      onCancel: () => {
        stop.stopped = true;
        store.cancelQuery(conn);
        setStepTask((value) => (value?.onCancel === task.onCancel ? null : value));
      },
    };
    stepStopRef.current.set(tab.id, () => {
      stop.stopped = true;
    });
    setStepTask(task);
    const found = new Map(marks);
    // The tab as it is now, for the read that follows the walk.
    const latestTab = (): DataTab | null => {
      const latest = tabsOf(conn);
      const now = latest !== null ? tabById(latest, tab.id) : null;
      return now !== null && now.kind === "data" ? now : null;
    };
    const keepFound = (): void => {
      const latest = tabsOf(conn);
      if (latest !== null && latestTab() !== null) {
        setTabsFor(conn, patchTab(latest, tab.id, { pageMarks: { sql, at: found } }));
      }
    };
    void (async () => {
      let at = from;
      try {
        while (at < target) {
          const step = await store.skipRows(conn, sql, { page, offset: at }, target - at, spec.pageSize);
          for (const [offset, token] of step.marks) {
            found.set(offset, token);
          }
          at += step.skipped;
          if (stop.stopped) {
            keepFound();
            return;
          }
          if (step.page === null) {
            // The rows end before the page: how many there are is known now,
            // and the last page is shown instead.
            const now = latestTab();
            const latest = tabsOf(conn);
            if (now === null || latest === null) {
              return;
            }
            const dialect = sqlDialect;
            if (dialect !== undefined) {
              setTabsFor(conn, patchTab(latest, tab.id, { count: at, countFilter: filterKey(spec.filter, dialect) }));
            }
            setStepTask((value) => (value?.onCancel === task.onCancel ? null : value));
            const lastPage = at === 0 ? 0 : Math.floor((at - 1) / spec.pageSize) * spec.pageSize;
            runDataWith(conn, { ...now, pageMarks: { sql, at: found } }, { ...spec, offset: lastPage });
            return;
          }
          page = step.page;
          setStepTask((value) =>
            value?.onCancel === task.onCancel
              ? { ...value, label: label(at - from), fraction: (at - from) / Math.max(1, target - from) }
              : value,
          );
        }
        if (page !== undefined) {
          found.set(target, page);
        }
        const now = latestTab();
        setStepTask((value) => (value?.onCancel === task.onCancel ? null : value));
        if (now !== null) {
          runDataWith(conn, { ...now, pageMarks: { sql, at: found } }, spec);
        }
      } catch (err) {
        keepFound();
        if (!stop.stopped) {
          notifyError(toAppError(err, t("그 페이지로 가지 못했습니다")));
        }
      } finally {
        setStepTask((value) => (value?.onCancel === task.onCancel ? null : value));
      }
    })();
  }

  // An exact count the server does in steps (capabilities.count_steps:
  // Cassandra's token ranges, several at once), with the footer showing how
  // far it got and a stop. Null when stopped.
  async function countInSteps(conn: string, tabId: string, sql: string): Promise<number | null> {
    const stop = { stopped: false };
    const task: StepTask = {
      tabId,
      label: t("행 수 세는 중…"),
      fraction: 0,
      onCancel: () => {
        stop.stopped = true;
        setStepTask((value) => (value?.onCancel === task.onCancel ? null : value));
        store.cancelQuery(conn);
      },
    };
    setStepTask(task);
    try {
      let total = 0;
      let cursor: string | null = null;
      do {
        const step: CountStepResult = await store.countStep(conn, sql, cursor);
        if (stop.stopped) {
          return null;
        }
        total += step.rows;
        cursor = step.cursor;
        const percent = Math.floor(step.done * 100);
        setStepTask((value) =>
          value?.onCancel === task.onCancel
            ? {
                ...value,
                label: t("행 수 세는 중 · {percent}% · {count}행까지", {
                  percent,
                  count: total.toLocaleString(uiLocale()),
                }),
                fraction: step.done,
              }
            : value,
        );
      } while (cursor !== null);
      return total;
    } catch (err) {
      if (stop.stopped) {
        return null;
      }
      throw err;
    } finally {
      setStepTask((value) => (value?.onCancel === task.onCancel ? null : value));
    }
  }

  // Counts a table's rows when it opens, unless its size
  // says COUNT(*) would hold the connection long; the footer offers it then.
  function autoCount(conn: string, tabId: string, table: string): void {
    const key = `${conn}:${table}`;
    if (detailFailedRef.current.has(key)) {
      return;
    }
    void ensureDetail(conn, table).then((detail) => {
      if (detail === null) {
        detailFailedRef.current.add(key);
        return;
      }
      // No estimate (or 0, which an unanalyzed or partitioned Postgres table
      // reports) leaves its size to judge by, and a size of 0 (a partitioned
      // parent has no storage of its own) says nothing.
      const estimate = detail.row_count_estimate;
      const bytes = detail.size_bytes;
      const small =
        estimate !== null && estimate > 0
          ? estimate <= AUTO_COUNT_MAX
          : bytes !== null && bytes > 0 && bytes <= AUTO_COUNT_BYTES;
      if (small) {
        void refreshCount(conn, tabId, false);
      }
    });
  }

  function dataSpecOf(tab: DataTab, offset: number, pageSize: number): DataRunSpec {
    return { offset, pageSize, filter: tab.filter ?? null, sorts: tab.sorts ?? null };
  }

  // Counts the rows the tab's filter keeps. `asked`: the user clicked for it,
  // so a failure says so (an automatic count fails quietly).
  async function refreshCount(conn: string, tabId: string, asked = true): Promise<void> {
    const current = tabsOf(conn);
    const tab = current !== null ? tabById(current, tabId) : null;
    if (tab === null || tab.kind !== "data") {
      return;
    }
    const dialect = sqlDialect;
    if (dialect === undefined) {
      return;
    }
    const countKey = filterKey(tab.filter ?? null, dialect);
    if (!asked && (workspacesRef.current[conn]?.tx === "active" || store.inOwnTx(conn))) {
      // Inside a transaction a count cut short by the next query would abort
      // it (Postgres), so none runs on its own; the one shown may be stale.
      // While an import or restore holds the connection, likewise.
      if (tab.count !== undefined && current !== null) {
        setTabsFor(conn, patchTab(current, tabId, { count: undefined, countFilter: undefined }));
      }
      return;
    }
    // Only the latest count of a tab lands; an older one finishing late is dropped.
    const seq = (countSeqRef.current.get(tabId) ?? 0) + 1;
    countSeqRef.current.set(tabId, seq);
    setCountingTabId(tabId);
    try {
      const countSql = buildCountSql({ dialect, table: tab.table, filter: tab.filter ?? null });
      let count: number;
      if (caps?.count_steps === true) {
        const counted = await countInSteps(conn, tabId, countSql);
        if (counted === null) {
          return;
        }
        count = counted;
      } else {
        const result = await store.exec(conn, countSql);
        count = Number(result.rows[0]?.[0]);
      }
      if (!Number.isFinite(count)) {
        throw new Error(t("행 수를 계산하지 못했습니다"));
      }
      const latest = tabsOf(conn);
      const latestTab = latest !== null ? tabById(latest, tabId) : null;
      // A filter changed meanwhile has its own count coming.
      if (
        countSeqRef.current.get(tabId) === seq &&
        latest !== null &&
        latestTab !== null &&
        latestTab.kind === "data" &&
        filterKey(latestTab.filter ?? null, dialect) === countKey
      ) {
        setTabsFor(conn, patchTab(latest, tabId, { count, countFilter: countKey }));
      }
    } catch (err) {
      if (asked && countSeqRef.current.get(tabId) === seq) {
        notifyError(toAppError(err, t("행 수를 계산하지 못했습니다")));
      }
    } finally {
      if (countSeqRef.current.get(tabId) === seq) {
        setCountingTabId((value) => (value === tabId ? null : value));
      }
    }
  }

  // The footer's total: the count for the filter shown, else (no filter) the
  // driver's estimate.
  function totalOf(conn: string, tab: DataTab): DataTotal | null {
    if (sqlDialect === undefined) {
      return null;
    }
    const counted = countFor(tab, sqlDialect);
    if (counted !== null) {
      return { rows: counted, exact: true };
    }
    const unfiltered = (buildWhere(tab.filter ?? null, sqlDialect) ?? "") === "";
    const estimate = unfiltered ? detailCacheRef.current.get(`${conn}:${tab.table}`)?.row_count_estimate : null;
    return estimate !== null && estimate !== undefined && estimate >= 0 ? { rows: estimate, exact: false } : null;
  }

  function applyColumns(tab: DataTab, columns: string[] | undefined): void {
    const conn = activeConnIdRef.current;
    if (conn === null || !guardPending([tab.source], () => applyColumns(tab, columns))) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const updated: DataTab = { ...tab, columns };
    setTabsFor(conn, patchTab(current, tab.id, { columns }));
    runDataWith(conn, updated, dataSpecOf(updated, updated.offset, updated.pageSize));
  }

  function toggleColumn(name: string): void {
    const tab = currentTab();
    if (!tab || tab.kind !== "data") {
      return;
    }
    const base = columnEntries.map((entry) => entry.name);
    if (base.length === 0) {
      return;
    }
    const visible = columnEntries.filter((entry) => entry.visible).map((entry) => entry.name);
    const next = base.filter((entry) =>
      entry === name ? !visible.includes(entry) : visible.includes(entry),
    );
    if (next.length === 0) {
      store.setInfo(t("최소 한 개의 컬럼이 필요합니다"));
      return;
    }
    const normalized =
      next.length === base.length && next.every((entry, index) => entry === base[index])
        ? undefined
        : next;
    applyColumns(tab, normalized);
  }

  function moveColumn(name: string, delta: -1 | 1): void {
    const tab = currentTab();
    if (!tab || tab.kind !== "data") {
      return;
    }
    const visible = columnEntries.filter((entry) => entry.visible).map((entry) => entry.name);
    const index = visible.indexOf(name);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= visible.length) {
      return;
    }
    const next = visible.slice();
    next[index] = visible[target];
    next[target] = name;
    applyColumns(tab, next);
  }

  function resetColumns(): void {
    const tab = currentTab();
    if (!tab || tab.kind !== "data") {
      return;
    }
    applyColumns(tab, undefined);
  }

  // A column dragged by its header (or moved with ⌥←/⌥→) in the grid: the
  // result in front takes the order as it is, its rows and staged changes
  // with it, without reading the rows again; a table tab keeps it as its
  // column order (the Columns picker's), which its next read asks for.
  function moveGridColumn(from: number, to: number): boolean {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    const tab = current !== null ? activeTabOf(current) : null;
    const shown = store.getState();
    const result = shown.result;
    if (
      conn === null ||
      current === null ||
      tab === null ||
      result === null ||
      (tab.kind !== "query" && tab.kind !== "data") ||
      tab.source !== result.source
    ) {
      return false;
    }
    // A run or an apply under way replaces or writes these rows.
    if (store.isApplying() || (shown.status === "running" && shown.connId === conn)) {
      return false;
    }
    const moved = store.moveResultColumn(result, from, to);
    if (tab.kind === "data") {
      // What tells rows apart (ClickHouse's part and offset) is read along
      // with any order, not picked.
      const identity = new Set(sqlDialect?.rowIdentity ?? []);
      const order = moved.meta.columns.filter((name) => !identity.has(name));
      const base = columnEntries.map((entry) => entry.name);
      const asTable =
        columnEntries.every((entry) => entry.visible) &&
        order.length === base.length &&
        order.every((name, index) => name === base[index]);
      setTabsFor(conn, patchTab(current, tab.id, { meta: moved.meta, columns: asTable ? undefined : order }));
    } else {
      setTabsFor(conn, patchTab(current, tab.id, { meta: moved.meta }));
    }
    swapResultSet(tab.id, result, moved);
    setCellQuickLook((open) => (open === null ? null : { ...open, col: movedIndex(open.col, from, to) }));
    return true;
  }

  // Several statements' results: the one shown is this one, changed.
  function swapResultSet(tabId: string, result: GridResult, next: GridResult): void {
    setResultSets((prev) => {
      const set = prev[tabId];
      if (set === undefined) {
        return prev;
      }
      const entries = set.entries.map((entry) =>
        entry.outcome.kind === "ok" && entry.outcome.result.source === result.source
          ? { ...entry, outcome: { kind: "ok" as const, result: next } }
          : entry,
      );
      return { ...prev, [tabId]: { ...set, entries } };
    });
  }

  // A header clicked on a query's result: the rows it returned are put in
  // order here. Its statement isn't run again (it may be slow, or change
  // things), so of a result cut at the row limit only the rows read are sorted.
  async function sortQueryResult(columnIndex: number, append: boolean): Promise<void> {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    const shown = store.getState();
    const { result } = shown;
    if (conn === null || tab === null || tab.kind !== "query" || result === null || tab.source !== result.source) {
      return;
    }
    const { source } = result;
    if (
      sortingRef.current === source ||
      store.isApplying() ||
      (shown.status === "running" && shown.connId === conn) ||
      !guardPending([source], () => void sortQueryResult(columnIndex, append))
    ) {
      return;
    }
    const sorts = cycleSort(
      source.sorts.map(({ col, dir }) => ({ column: String(col), dir })),
      String(source.statementColumn(columnIndex)),
      append,
    ).map(({ column, dir }) => ({ col: Number(column), dir }));
    sortingRef.current = source;
    let sorted: WindowedRowSource;
    try {
      sorted = await source.sorted(sorts);
    } catch (error) {
      notifyError(errorOf(error, t("정렬하지 못했습니다")));
      return;
    } finally {
      sortingRef.current = null;
    }
    // The tab may have closed, run again or taken a change meanwhile.
    const current = tabsOf(conn);
    const owner = current?.tabs.find((entry) => entry.id === tab.id);
    if (current === null || owner?.kind !== "query" || owner.source !== source || source.hasPending()) {
      return;
    }
    const front = store.getState().result;
    if (front?.source === source) {
      gridHostRef.current?.keepViewOnNextResult("columns");
    }
    const next = store.resortResult(front?.source === source ? front : result, sorted);
    setTabsFor(conn, patchTab(current, tab.id, { source: sorted }));
    swapResultSet(tab.id, result, next);
    if (result.meta.truncated && source.sorts.length === 0) {
      notify(
        t("가져온 {count}행 안에서만 정렬했습니다. 전체를 정렬하려면 쿼리에 ORDER BY를 쓰세요", {
          count: source.baseRowCount.toLocaleString(uiLocale()),
        }),
      );
    }
  }

  function currentTab(): WorkbenchTab | null {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return null;
    }
    const current = tabsOf(conn);
    return current !== null ? activeTabOf(current) : null;
  }

  function executeStatements(
    conn: string,
    tabId: string,
    statements: string[],
    wrapTx = false,
  ): void {
    if (statements.length === 0 || store.getState().status === "running") {
      return;
    }
    const owners = tabsOf(conn);
    const owner = owners !== null ? tabById(owners, tabId) : null;
    if (
      owner !== null &&
      owner.kind === "query" &&
      !guardPending([owner.source], () => executeStatements(conn, tabId, statements, wrapTx))
    ) {
      return;
    }
    setRunningTabId(tabId);
    const showing = (): boolean => activeConnIdRef.current === conn && tabsOf(conn)?.activeId === tabId;
    // The last run's error mark goes with the new run.
    if (showing()) {
      editorRef.current?.markError(null);
    }
    setResultSets((prev) => {
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    void (async () => {
      const outcomes: QueryOutcome[] = [];
      try {
        if (wrapTx) {
          await store.beginTx();
        }
        for (const statement of statements) {
          const outcome = await store.runQuery(conn, statement, maxRows, tabId, true);
          outcomes.push(outcome);
          if (outcome.kind !== "ok") {
            break;
          }
        }
      } catch (err) {
        setRunningTabId((value) => (value === tabId ? null : value));
        setHistoryVersion((value) => value + 1);
        notifyError(toAppError(err, t("쿼리를 실행하지 못했습니다")));
        return;
      }
      setRunningTabId((value) => (value === tabId ? null : value));
      setHistoryVersion((value) => value + 1);
      // A statement may have changed rows, structure or sizes.
      forgetTableDetails();
      // A table or view made, dropped or altered shows in the sidebar at once.
      const dialect = sqlDialect;
      if (
        conn === activeConnIdRef.current &&
        statements.slice(0, outcomes.length).some((sql) => changesSchema(sql, dialect))
      ) {
        setMetaNonce((value) => value + 1);
        void refreshActiveMeta();
      }
      const last = outcomes[outcomes.length - 1];
      if (last !== undefined) {
        // A statement that failed at a known spot: underlined in the editor,
        // and its line and column given in the Message view.
        if (last.kind === "error" && last.error.position !== undefined && showing()) {
          const at = editorRef.current?.markError({ statement: statements[outcomes.length - 1], position: last.error.position });
          if (at !== null && at !== undefined) {
            errorSpotsRef.current.set(last.error, at);
          }
        }
        handleOutcome(conn, tabId, last);
      }
      if (statements.length > 1 && outcomes.length > 0) {
        setResultSets((prev) => ({
          ...prev,
          [tabId]: {
            conn,
            tabId,
            entries: outcomes.map((outcome, index) => ({
              // Not "쿼리 N": that's how query tabs are named.
              label: t("결과 {count}", { count: index + 1 }),
              sql: statements[index] ?? "",
              outcome,
            })),
            // The last statement's result is the one shown first.
            active: outcomes.length - 1,
          },
        }));
      }
    })();
  }

  function startRun(conn: string, tabId: string, sqlText: string): void {
    if (store.inOwnTx(conn)) {
      notifyError(t("가져오기가 진행 중입니다. 끝난 뒤 다시 실행하세요."));
      return;
    }
    const dialect = sqlDialect;
    const statements = splitSqlStatements(sqlText, dialect);
    // Every statement is checked, not just the first one.
    const items = reviewStatements(statements, alertMode, dialect);
    if (items.length > 0) {
      setReviewPrompt({ conn, tabId, sql: sqlText, items });
      return;
    }
    executeStatements(conn, tabId, statements);
  }

  // ⌘↵ (Run Current) runs the selection, else the statement the cursor is in;
  // ⇧⌘↵ (Run All) every statement in the editor. Comments alone never run.
  function run(scope: "current" | "all" = "current"): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    if (conn === null || !tab || store.getState().status === "running") {
      return;
    }
    if (tab.kind === "data") {
      runDataWith(conn, tab, dataSpecOf(tab, tab.offset, tab.pageSize));
      return;
    }
    if (tab.kind !== "query") {
      return;
    }
    const editor = editorRef.current;
    const picked =
      editor === null ? tab.sql : scope === "all" ? editor.getDoc() : editor.currentStatement();
    const sqlText = (picked ?? "").trim();
    if (sqlText === "" || splitSqlStatements(sqlText, sqlDialect).length === 0) {
      notify(t("실행할 쿼리가 없습니다"));
      return;
    }
    const dialect = sqlDialect;
    const params = extractParams(sqlText, dialect);
    if (params.length > 0) {
      setParamPrompt({ conn, tabId: tab.id, sql: sqlText, params, dialect });
      return;
    }
    startRun(conn, tab.id, sqlText);
  }

  // A connection's statement results, once their sessions are gone.
  function dropResultSets(conn: string): void {
    setResultSets((prev) => {
      const kept = Object.fromEntries(Object.entries(prev).filter(([, set]) => set.conn !== conn));
      return Object.keys(kept).length === Object.keys(prev).length ? prev : kept;
    });
  }

  function notify(message: string): void {
    window.clearTimeout(flashTimerRef.current);
    setFlash(message);
    flashTimerRef.current = window.setTimeout(() => setFlash(null), 2400);
  }

  function runWithParams(values: Record<string, string>): void {
    const prompt = paramPrompt;
    setParamPrompt(null);
    if (prompt === null) {
      return;
    }
    uiState.setItem("tablepeek.param-values", JSON.stringify({ ...loadParamValues(), ...values }));
    startRun(prompt.conn, prompt.tabId, bindParams(prompt.sql, values, quoteLiteral, prompt.dialect));
  }

  function runReviewed(wrapTx: boolean): void {
    const review = reviewPrompt;
    setReviewPrompt(null);
    if (review === null) {
      return;
    }
    executeStatements(review.conn, review.tabId, splitSqlStatements(review.sql, sqlDialect), wrapTx);
  }

  function setAlertMode(mode: SafeMode): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const previous = safeModeChoices[conn];
    const seq = (safeModeSeqRef.current[conn] ?? 0) + 1;
    safeModeSeqRef.current[conn] = seq;
    setSafeModeChoices((prev) => ({ ...prev, [conn]: mode }));
    store.setSafeMode(conn, mode).catch((err: unknown) => {
      // A newer choice already replaced this one; leave it be.
      if (safeModeSeqRef.current[conn] !== seq) {
        return;
      }
      setSafeModeChoices((prev) => {
        const next = { ...prev };
        if (previous === undefined) {
          delete next[conn];
        } else {
          next[conn] = previous;
        }
        return next;
      });
      notifyError(toAppError(err, t("안전 모드를 저장하지 못했습니다")));
    });
  }

  function cycleAlertMode(): void {
    setAlertMode(((alertMode + 1) % 3) as SafeMode);
  }

  // Beautify toggles: on the text it just wrote it puts back what was there;
  // on SQL that is already laid out (nothing to put back) it folds it to one
  // line, as Minify does. Minify only minifies.
  function formatCurrent(mode: "beautify" | "minify"): void {
    const tab = currentTab();
    if (tab === null || tab.kind !== "query") {
      return;
    }
    const dialect = sqlDialect;
    const minify = (sqlText: string): string =>
      formatSql(settingsRef.current.uppercaseKeywords ? uppercaseSql(sqlText, dialect) : sqlText, "minify", dialect);
    editorRef.current?.format((sqlText) => {
      if (sqlText.trim() === "") {
        return sqlText;
      }
      if (mode === "minify") {
        return minify(sqlText);
      }
      const last = beautifiedRef.current.get(tab.id);
      beautifiedRef.current.delete(tab.id);
      if (last !== undefined && last.after === sqlText) {
        return last.before;
      }
      const after = formatSql(sqlText, "beautify", dialect);
      if (after === sqlText) {
        return minify(sqlText);
      }
      beautifiedRef.current.set(tab.id, { before: sqlText, after });
      return after;
    });
  }

  function showResultChip(index: number): void {
    const resultChips = activeTab !== null ? (resultSets[activeTab.id] ?? null) : null;
    const entry = resultChips?.entries[index];
    if (resultChips === null || entry === undefined) {
      return;
    }
    const current = tabsOf(resultChips.conn);
    if (current === null) {
      return;
    }
    const owner = tabById(current, resultChips.tabId);
    if (owner !== null && owner.kind === "query" && !guardPending([owner.source], () => showResultChip(index))) {
      return;
    }
    setResultSets((prev) => ({ ...prev, [resultChips.tabId]: { ...resultChips, active: index } }));
    // The pane follows: a failed statement's message, a plan, or the rows.
    setResultView(viewOfOutcome(entry.outcome) ?? "grid");
    const next = patchFromOutcome(current, resultChips.tabId, entry.outcome);
    setTabsFor(resultChips.conn, next);
    const tab = tabById(next, resultChips.tabId);
    if (tab !== null) {
      store.showSnapshot(resultChips.conn, snapshotOf(tab));
    }
  }

  function openDraftTab(tabId: string, sql: string, title: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    // A number an open tab took meanwhile goes to the next free one.
    const taken = queryNumberOf(title) !== null && current.tabs.some((tab) => tab.title === title);
    const tab = taken ? createQueryTab(nextQueryNumber(conn), sql) : { ...createQueryTab(1, sql), title };
    setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
    store.showSnapshot(conn, snapshotOf(tab));
    removeDraft(draftKeyOf(conn), tabId);
    focusRequestRef.current = true;
  }

  function activate(id: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    // A phone goes to the tab's own pane, even when it is in front already.
    setPhonePane(isTypedTab(tabById(current, id)) ? "editor" : "result");
    const next = activateTab(current, id);
    if (next === current) {
      return;
    }
    setTabsFor(conn, next);
    const tab = tabById(next, id);
    if (tab) {
      store.showSnapshot(conn, snapshotOf(tab));
    }
  }

  function createNewTab(): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    // A document connection's new tab is a mongosh tab.
    if (engineById(workspacesRef.current[conn]?.meta.kind ?? "")?.workbench === "document") {
      openMongoshTab();
      return;
    }
    // A search connection's new tab is a console tab, as is a key-value one's.
    if (engineById(workspacesRef.current[conn]?.meta.kind ?? "")?.workbench === "search") {
      openSearchConsoleTab();
      return;
    }
    if (engineById(workspacesRef.current[conn]?.meta.kind ?? "")?.workbench === "keyvalue") {
      askRedis("cli");
      return;
    }
    // The query tabs closed earlier come back first, lowest
    // number first, with their SQL; a fresh one only when none is left.
    const reopen = reopenableDrafts(conn)[0];
    if (reopen !== undefined) {
      openDraftTab(reopen.tabId, reopen.draft.sql, reopen.draft.title);
      return;
    }
    const next = addTab(current, nextQueryNumber(conn));
    setTabsFor(conn, next);
    const tab = activeTabOf(next);
    if (tab) {
      store.showSnapshot(conn, snapshotOf(tab));
    }
    focusRequestRef.current = true;
  }

  // `force` closes without asking about staged changes: their table is gone.
  function closeTabById(id: string, force = false): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const tab = tabById(current, id);
    if (!tab) {
      return;
    }
    if (force) {
      stagedSources([tab]).forEach((source) => source?.discardPending());
    } else if (!guardPending(stagedSources([tab]), () => closeTabById(id))) {
      return;
    }
    if (runningTabRef.current === id) {
      stopRunOf(conn, id);
    }
    const wasActive = current.activeId === id;
    if (tab.kind === "query") {
      const sql = wasActive ? (editorRef.current?.getDoc() ?? tab.sql) : tab.sql;
      if (sql.trim() !== "") {
        saveDraft(draftKeyOf(conn), id, sql, tab.title, 0, tab.favoriteId !== undefined);
      } else {
        removeDraft(draftKeyOf(conn), id);
      }
    }
    const next = closeTab(current, id);
    setTabsFor(conn, next);
    if (wasActive) {
      const active = activeTabOf(next);
      if (active) {
        store.showSnapshot(conn, snapshotOf(active));
      } else {
        const ws = workspacesRef.current[conn];
        if (ws !== undefined) {
          store.activate(conn, ws.meta, null, ws.tx);
        }
      }
    }
    if (tab.kind === "query" || tab.kind === "data") {
      tab.source?.dispose();
    }
  }

  // Refresh (F5): the schema is read again, and a table in
  // front reloads its rows, after asking about any staged changes.
  function refreshView(): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    if (conn === null || tab === null || tab.kind !== "data" || (tab.view ?? "data") !== "data") {
      void refreshActiveMeta();
      return;
    }
    if (!guardPending([tab.source], refreshView)) {
      return;
    }
    const tabId = tab.id;
    void refreshActiveMeta().then(() => {
      const latest = tabsOf(conn);
      const target = latest !== null ? tabById(latest, tabId) : null;
      if (target !== null && target.kind === "data") {
        runDataWith(conn, target, dataSpecOf(target, target.offset, target.pageSize));
      }
    });
  }

  // A row added, edited or deleted in the temporary tab keeps it.
  function keepChangedTabs(): void {
    let next = workspacesRef.current;
    for (const [conn, ws] of Object.entries(workspacesRef.current)) {
      let tabsState = ws.tabs;
      for (const tab of ws.tabs.tabs) {
        if (tab.kind === "data" && tab.preview && (tab.source?.hasPending() ?? false)) {
          tabsState = patchTab(tabsState, tab.id, { preview: false });
        }
      }
      if (tabsState !== ws.tabs) {
        next = { ...next, [conn]: { ...ws, tabs: tabsState } };
      }
    }
    if (next !== workspacesRef.current) {
      commitWorkspaces(next);
    }
  }
  keepChangedTabsRef.current = keepChangedTabs;

  // Staged grid changes are dropped only after the user agrees (the
  // "Discard all changes?"). True when there are none; otherwise asks, and on
  // Discard drops them and runs `proceed`, which repeats the interrupted action.
  function guardPending(sources: (WindowedRowSource | null | undefined)[], proceed: () => void): boolean {
    const staged = sources.filter((source): source is WindowedRowSource => source?.hasPending() ?? false);
    if (staged.length === 0) {
      return true;
    }
    setDiscardPrompt({ sources: staged, proceed });
    return false;
  }

  function stagedSources(tabs: WorkbenchTab[]): (WindowedRowSource | undefined)[] {
    return tabs.map((tab) => (tab.kind === "query" || tab.kind === "data" ? tab.source : undefined));
  }

  // A tab going away mid-run: its result is dropped when it lands. The query
  // is cancelled too, except inside a transaction, where a cancel would abort
  // it (PostgreSQL) or end the session (SQL Server); there it runs out.
  function stopRunOf(conn: string, tabId: string): void {
    closedDuringRunRef.current = tabId;
    if (store.getState().tx !== "active") {
      store.cancelQuery(conn);
    }
    setRunningTabId(null);
  }

  // Stop. Where stopping ends the session (Oracle, SQL Server) an open
  // transaction rolls back with it, so Stop asks first inside one.
  async function stopRun(): Promise<void> {
    if (caps?.cancel_ends_session === true && store.getState().tx === "active") {
      const ok = await confirmDialog({
        title: t("실행 정지"),
        message: t("정지하면 세션이 끝나 열린 트랜잭션의 변경이 모두 롤백됩니다. 정지할까요?"),
        confirmLabel: t("정지"),
        danger: true,
      });
      if (!ok) {
        return;
      }
    }
    store.cancelQuery();
  }

  // The temporary tab becomes a kept one: a double-click, or a change in it.
  function pinTab(id: string, conn = activeConnIdRef.current): void {
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    const tab = current !== null ? tabById(current, id) : null;
    if (current !== null && tab !== null && tab.kind === "data" && tab.preview) {
      setTabsFor(conn, patchTab(current, id, { preview: false }));
    }
  }

  function renameTabById(id: string, title: string): void {
    updateActiveTabs((current) => renameTab(current, id, title));
  }

  function handleSqlChange(tabId: string, sql: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const tab = tabById(current, tabId);
    if (!tab || tab.kind !== "query" || tab.sql === sql) {
      return;
    }
    saveDraft(draftKeyOf(conn), tabId, sql, tab.title, 400, tab.favoriteId !== undefined);
    setTabsFor(conn, patchTab(current, tabId, { sql }));
    if (tab.favoriteId !== undefined && loadAutoSave()) {
      queueSavedQueryWrite(conn, tabId, tab.favoriteId, sql);
    }
  }

  function openInQueryEditor(sql: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    // A saved query's own tab keeps its text: the SQL goes elsewhere.
    const bound = (tab: WorkbenchTab): boolean => tab.kind === "query" && tab.favoriteId !== undefined;
    let target = activeTabOf(current);
    if (target === null || target.kind === "data" || bound(target)) {
      const queryTabs = current.tabs.filter((tab) => tab.kind === "query" && !bound(tab));
      target = queryTabs.length > 0 ? queryTabs[queryTabs.length - 1] : null;
    }
    if (target === null) {
      const tab = createQueryTab(nextQueryNumber(conn), sql);
      setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
      focusRequestRef.current = true;
      return;
    }
    if (target.id === current.activeId) {
      setPhonePane("editor");
      setTabsFor(conn, patchTab(current, target.id, { sql }));
      editorRef.current?.setSql(sql);
      editorRef.current?.focus();
      return;
    }
    const activated = activateTab(current, target.id);
    const next = patchTab(activated, target.id, { sql });
    setTabsFor(conn, next);
    const tab = tabById(next, target.id);
    if (tab) {
      store.showSnapshot(conn, snapshotOf(tab));
    }
    pendingEditorSqlRef.current = sql;
  }

  function pickSql(sql: string): void {
    openInQueryEditor(sql);
  }

  function pickTable(table: string): void {
    if (sqlDialect === undefined) {
      return;
    }
    openInQueryEditor(firstRowsSql(sqlDialect, quoteIdent(sqlDialect, table)));
  }

  function openSqlTab(sql: string, title: string): void {
    openQueryTab(sql, { title });
  }

  // A new editor tab holding `sql`; returns its id.
  function openQueryTab(sql: string, options?: { title?: string; favoriteId?: string }): string | null {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return null;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return null;
    }
    const created = createQueryTab(nextQueryNumber(conn), sql);
    const tab: WorkbenchTab = {
      ...created,
      title: options?.title ?? created.title,
      favoriteId: options?.favoriteId,
      favoriteSql: options?.favoriteId === undefined ? undefined : sql,
    };
    setTabsFor(conn, { tabs: [...current.tabs, tab], activeId: tab.id });
    store.showSnapshot(conn, snapshotOf(tab));
    focusRequestRef.current = true;
    return tab.id;
  }

  // History's and Queries' "Run": a new tab that runs straight away.
  function runInNewTab(sql: string): void {
    const conn = activeConnIdRef.current;
    const text = sql.trim();
    if (conn === null) {
      return;
    }
    if (splitSqlStatements(text, sqlDialect).length === 0) {
      notify(t("실행할 쿼리가 없습니다"));
      return;
    }
    const tabId = openQueryTab(sql);
    if (tabId === null) {
      return;
    }
    if (store.getState().status === "running") {
      notify(t("다른 쿼리가 실행 중입니다. 끝난 뒤 실행하세요"));
      return;
    }
    const dialect = sqlDialect;
    const params = extractParams(text, dialect);
    if (params.length > 0) {
      setParamPrompt({ conn, tabId, sql: text, params, dialect });
      return;
    }
    startRun(conn, tabId, text);
  }

  // At the cursor of the editor in front, or in a new tab when none is.
  function insertIntoEditor(sql: string): void {
    const tab = currentTab();
    if (tab !== null && tab.kind === "query" && editorRef.current !== null) {
      setPhonePane("editor");
      editorRef.current.insertText(sql);
      return;
    }
    openQueryTab(sql);
  }

  // A saved query's own tab: brought forward when already open.
  function openSavedQuery(query: Favorite): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const open = current.tabs.find((tab) => tab.kind === "query" && tab.favoriteId === query.id);
    if (open === undefined) {
      openQueryTab(query.sql, { title: query.name, favoriteId: query.id });
      return;
    }
    if (open.id !== current.activeId) {
      const next = activateTab(current, open.id);
      setTabsFor(conn, next);
      store.showSnapshot(conn, snapshotOf(open));
    }
    focusRequestRef.current = true;
  }

  // Writes a saved query's tab back to it shortly after typing stops.
  function queueSavedQueryWrite(conn: string, tabId: string, favoriteId: string, sql: string): void {
    const pending = savedQueryWritesRef.current;
    window.clearTimeout(pending.get(favoriteId)?.timer);
    const timer = window.setTimeout(() => {
      pending.delete(favoriteId);
      store
        .updateFavorite(favoriteId, { sql })
        .then(() => {
          failedWritesRef.current.delete(favoriteId);
          const tabs = tabsOf(conn);
          if (tabs !== null) {
            setTabsFor(conn, patchTab(tabs, tabId, { favoriteSql: sql }));
          }
        })
        .catch((err: unknown) => {
          // Deleted meanwhile: the tab goes on as a plain query.
          if (err instanceof ApiRequestError && err.code === "not_found") {
            const tabs = tabsOf(conn);
            if (tabs !== null) {
              setTabsFor(conn, patchTab(tabs, tabId, { favoriteId: undefined, favoriteSql: undefined }));
            }
            return;
          }
          failedWritesRef.current.set(favoriteId, sql);
          notifyError(toAppError(err, t("쿼리를 저장하지 못했습니다")));
        });
    }, 600);
    pending.set(favoriteId, { timer, sql });
  }

  function hasStagedRows(): boolean {
    return store.getState().result?.source.hasPending() ?? false;
  }

  // ⌘S in a saved query's tab: written back now, auto-save or not.
  function saveQueryTab(tabId: string, favoriteId: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    editorRef.current?.flush();
    const tabs = tabsOf(conn);
    const tab = tabs !== null ? tabById(tabs, tabId) : null;
    if (tab === null || tab.kind !== "query") {
      return;
    }
    const pending = savedQueryWritesRef.current.get(favoriteId);
    if (pending !== undefined) {
      window.clearTimeout(pending.timer);
      savedQueryWritesRef.current.delete(favoriteId);
    }
    const sql = tab.sql;
    store
      .updateFavorite(favoriteId, { sql })
      .then(() => {
        const latest = tabsOf(conn);
        if (latest !== null) {
          setTabsFor(conn, patchTab(latest, tabId, { favoriteSql: sql }));
        }
        store.setInfo(t("쿼리를 저장했습니다: {name}", { name: tab.title }));
      })
      .catch((err: unknown) => notifyError(toAppError(err, t("쿼리를 저장하지 못했습니다"))));
  }

  // Saved queries changed (edited, renamed or deleted from the Queries tab):
  // their tabs follow, unless they hold edits not yet written back.
  function syncSavedQueryTabs(queries: Favorite[]): void {
    const byId = new Map(queries.map((query) => [query.id, query]));
    const activeConn = activeConnIdRef.current;
    let next = workspacesRef.current;
    let activeSql: string | null = null;
    for (const [conn, ws] of Object.entries(workspacesRef.current)) {
      let tabsState = ws.tabs;
      for (const tab of ws.tabs.tabs) {
        if (tab.kind !== "query" || tab.favoriteId === undefined) {
          continue;
        }
        const saved = byId.get(tab.favoriteId);
        if (saved === undefined) {
          tabsState = patchTab(tabsState, tab.id, { favoriteId: undefined, favoriteSql: undefined });
          continue;
        }
        if (saved.name !== tab.title) {
          tabsState = patchTab(tabsState, tab.id, { title: saved.name });
        }
        // Compared without surrounding whitespace: the server trims a new
        // query's text, and a trailing newline is no edit worth undoing.
        const writing = savedQueryWritesRef.current.has(saved.id);
        const untouched = sameSql(tab.sql, tab.favoriteSql) && !writing;
        if (!sameSql(saved.sql, tab.favoriteSql) && untouched) {
          tabsState = patchTab(tabsState, tab.id, { sql: saved.sql, favoriteSql: saved.sql });
          saveDraft(draftKeyOf(conn), tab.id, saved.sql, saved.name, 400, true);
          if (conn === activeConn && tab.id === ws.tabs.activeId) {
            activeSql = saved.sql;
          } else {
            editorRef.current?.forget(tab.id);
          }
        } else if (
          !sameSql(tab.sql, tab.favoriteSql) &&
          !writing &&
          failedWritesRef.current.get(saved.id) !== tab.sql &&
          loadAutoSave()
        ) {
          // An edit that never reached the server (the page closed first, or
          // the write was too large to send while closing) catches up now.
          queueSavedQueryWrite(conn, tab.id, saved.id, tab.sql);
        }
      }
      if (tabsState !== ws.tabs) {
        next = { ...next, [conn]: { ...ws, tabs: tabsState } };
      }
    }
    if (next !== workspacesRef.current) {
      commitWorkspaces(next);
    }
    if (activeSql !== null) {
      editorRef.current?.setSql(activeSql);
    }
  }
  syncSavedQueryTabsRef.current = syncSavedQueryTabs;

  // The editor's "Add to Queries": the whole editor becomes a saved query this
  // tab then writes back to; a selection is saved on its own.
  async function addEditorToQueries(name: string): Promise<string | null> {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    const editor = editorRef.current;
    if (conn === null || tab === null || tab.kind !== "query" || editor === null) {
      return null;
    }
    const whole = editor.getDoc();
    const picked = editor.getSql();
    const sql = picked.trim() === "" ? whole : picked;
    try {
      const id = await store.createFavorite(name, sql);
      if (sql === whole) {
        const tabs = tabsOf(conn);
        if (tabs !== null) {
          setTabsFor(conn, patchTab(tabs, tab.id, { favoriteId: id, favoriteSql: sql, title: name }));
        }
      }
      return null;
    } catch (err) {
      return errorOf(err, t("쿼리를 저장하지 못했습니다"));
    }
  }

  function activateNewTab(conn: string, tab: WorkbenchTab): void {
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const next: TabsState = { tabs: [...current.tabs, tab], activeId: tab.id };
    setTabsFor(conn, next);
    store.showSnapshot(conn, snapshotOf(tab));
  }

  // A plain open goes to the temporary tab (the italic one), replacing
  // the table it showed; `pin` (a double-click) and `newTab` keep a tab.
  function openDataTab(table: string, options?: { view?: TableView; newTab?: boolean; pin?: boolean }): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const existing = options?.newTab
      ? undefined
      : current.tabs.find((tab): tab is DataTab => tab.kind === "data" && tab.table === table);
    if (existing) {
      let next = current;
      if (options?.view !== undefined && (existing.view ?? "data") !== options.view) {
        next = patchTab(next, existing.id, { view: options.view });
        if (options.view !== "data") {
          void ensureDetail(conn, table);
        }
      }
      if (options?.pin && existing.preview) {
        next = patchTab(next, existing.id, { preview: false });
      }
      if (next !== current) {
        setTabsFor(conn, next);
      }
      activate(existing.id);
      // A tab restored before its rows ever came (a reload mid-load) loads now,
      // unless its own open is still under way (the second click of a double).
      if (
        existing.source === undefined &&
        existing.meta === undefined &&
        !openingTabsRef.current.has(existing.id) &&
        (options?.view ?? existing.view ?? "data") === "data"
      ) {
        runDataWith(conn, existing, dataSpecOf(existing, existing.offset, existing.pageSize));
      }
      return;
    }
    const keep = options?.newTab === true || options?.pin === true;
    // The temporary tab takes the new table in its place, unless it holds
    // staged changes (those keep it). A load still running in it is cancelled.
    const reused = keep
      ? undefined
      : current.tabs.find(
          (entry): entry is DataTab =>
            entry.kind === "data" && entry.preview === true && !(entry.source?.hasPending() ?? false),
        );
    const created = createDataTab(table, DEFAULT_PAGE_SIZE, sqlDialect);
    const tab: DataTab = {
      ...created,
      ...(options?.view !== undefined ? { view: options.view } : {}),
      ...(reused !== undefined ? { slot: reused.slot ?? reused.id } : {}),
      preview: !keep,
    };
    let next: TabsState;
    if (reused !== undefined) {
      if (runningTabRef.current === reused.id) {
        stopRunOf(conn, reused.id);
      }
      reused.source?.dispose();
      next = {
        tabs: current.tabs.map((entry) => (entry.id === reused.id ? tab : entry)),
        activeId: tab.id,
      };
    } else {
      next = { tabs: [...current.tabs, tab], activeId: tab.id };
    }
    setTabsFor(conn, next);
    store.showSnapshot(conn, snapshotOf(tab));
    openingTabsRef.current.add(tab.id);
    void ensureDetail(conn, table).then((detail) => {
      openingTabsRef.current.delete(tab.id);
      if (detail !== null) {
        const latestDetail = tabsOf(conn);
        const targetDetail = latestDetail !== null ? tabById(latestDetail, tab.id) : null;
        if (latestDetail !== null && targetDetail !== null && targetDetail.kind === "data") {
          setTabsFor(conn, patchTab(latestDetail, tab.id, { detail }));
        }
      }
      // Rows load on the Data view: the one the tab is on now, which may not
      // be the one it opened on (switched while the structure was read).
      const latest = tabsOf(conn);
      const target = latest !== null ? tabById(latest, tab.id) : null;
      // Rows a refresh already brought (while the structure was read) stay,
      // with whatever filter that refresh used.
      if (
        target === null ||
        target.kind !== "data" ||
        (target.view ?? "data") !== "data" ||
        target.source !== undefined
      ) {
        return;
      }
      // This is the tab's load; the auto-load below must not run it again
      // (after a failure, say). If the connection was busy it didn't start,
      // and the auto-load picks the tab up once the connection is free.
      const started = runDataWith(conn, target, {
        offset: 0,
        pageSize: target.pageSize,
        filter: null,
        sorts: null,
      });
      if (started) {
        autoHydratedRef.current.add(`${conn}:${tab.id}`);
      }
    });
  }

  function openOverviewTab(): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const existing = current.tabs.find((tab) => tab.kind === "overview");
    if (existing) {
      activate(existing.id);
      return;
    }
    activateNewTab(conn, createOverviewTab());
  }

  // One diagram tab per connection; opening it for a table centres that table.
  function openDiagramTab(table?: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const existing = current.tabs.find((tab) => tab.kind === "diagram");
    if (existing === undefined) {
      activateNewTab(conn, createDiagramTab(table));
      return;
    }
    if (table !== undefined) {
      setTabsFor(conn, patchTab(current, existing.id, { focus: table, focusSeq: (existing.focusSeq ?? 0) + 1 }));
    }
    activate(existing.id);
  }

  function setTableView(view: TableView): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    if (conn === null || !tab || tab.kind !== "data") {
      return;
    }
    const current = tabsOf(conn);
    if (current === null || (tab.view ?? "data") === view) {
      return;
    }
    setTabsFor(conn, patchTab(current, tab.id, { view }));
    if (view !== "data") {
      void ensureDetail(conn, tab.table).then((detail) => {
        if (detail === null) {
          return;
        }
        const latest = tabsOf(conn);
        const target = latest !== null ? tabById(latest, tab.id) : null;
        if (latest !== null && target !== null && target.kind === "data") {
          setTabsFor(conn, patchTab(latest, tab.id, { detail }));
        }
      });
    }
  }

  // The Data view's grid, or the Chart or Pivot of the same rows in its
  // place, kept with the tab (a query's result or a table's rows).
  function setAnalysisView(view: "grid" | "chart" | "pivot"): void {
    const id = currentTab()?.id;
    const next = view === "grid" ? null : view;
    updateActiveTabs((current) => {
      const tab = id !== undefined ? tabById(current, id) : null;
      if (tab === null || (tab.kind !== "query" && tab.kind !== "data") || (tab.analysis?.view ?? null) === next) {
        return current;
      }
      return patchTab(current, tab.id, { analysis: { ...tab.analysis, view: next } });
    });
  }

  function cycleTableView(delta: -1 | 1): void {
    const tab = currentTab();
    if (!tab || tab.kind !== "data") {
      return;
    }
    const current = tab.view ?? "data";
    const index = TABLE_VIEWS.indexOf(current);
    const nextIndex = (index + delta + TABLE_VIEWS.length) % TABLE_VIEWS.length;
    setTableView(TABLE_VIEWS[nextIndex]);
  }

  async function ensureDetail(conn: string, table: string): Promise<TableDetail | null> {
    const cache = detailCacheRef.current;
    const key = `${conn}:${table}`;
    const cached = cache.get(key);
    if (cached !== undefined) {
      return cached;
    }
    // One read per table at a time: a second ask waits for the first.
    const pending = detailLoadsRef.current.get(key);
    if (pending !== undefined) {
      return pending;
    }
    const load = store
      .fetchTableDetail(conn, table)
      .then((detail) => {
        cache.set(key, detail);
        return detail;
      })
      .catch(() => null)
      .finally(() => {
        if (detailLoadsRef.current.get(key) === load) {
          detailLoadsRef.current.delete(key);
        }
      });
    detailLoadsRef.current.set(key, load);
    return load;
  }

  // The connection's one server-info or 성능 tab, opened or brought forward.
  function openSingleTab(kind: "server" | "perf"): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const existing = current.tabs.find((tab) => tab.kind === kind);
    if (existing) {
      activate(existing.id);
      return;
    }
    activateNewTab(conn, kind === "server" ? createServerTab() : createPerfTab());
  }

  function openServerTab(): void {
    openSingleTab("server");
  }

  function openDefinitionTab(obj: DefinitionKind, name: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const existing = current.tabs.find(
      (tab): tab is DefinitionTab =>
        tab.kind === "definition" && tab.obj === obj && tab.name === name,
    );
    if (existing) {
      activate(existing.id);
      return;
    }
    activateNewTab(conn, createDefinitionTab(obj, name));
  }

  function insertDefaultRow(): void {
    const tab = currentTab();
    const result = store.getState().result;
    if (!tab || tab.kind !== "data" || store.getState().status === "running") {
      return;
    }
    if (!result || result.meta.sourceTable === null) {
      store.setInfo(t("행을 추가할 수 없는 결과입니다"));
      return;
    }
    const row = store.stageInsert();
    if (row !== null) {
      gridHostRef.current?.selectCell(row, 0);
      if (narrow) {
        openRowCard(row);
      }
    }
  }

  function deleteRows(rows: number[]): void {
    const result = store.getState().result;
    if (!result || result.meta.sourceTable === null || rows.length === 0) {
      return;
    }
    const outcome = store.stageDelete(rows);
    if (outcome !== null && outcome.skipped > 0) {
      store.setInfo(
        t("{count}개 행은 기본 키가 없거나 아직 로드되지 않아 삭제 대상에서 제외했습니다", {
          count: outcome.skipped,
        }),
      );
    }
  }

  // Staged inserts copying rows `from`…`to` (Duplicate); key
  // columns are left to their defaults.
  async function duplicateRows(from: number, to: number): Promise<void> {
    const result = store.getState().result;
    if (!result || result.meta.sourceTable === null) {
      store.setInfo(t("행을 추가할 수 없는 결과입니다"));
      return;
    }
    const source = result.source;
    const pkNames = new Set(result.meta.pk ?? []);
    let values: unknown[][];
    try {
      values = await rangeValues(source, from, to, rangeOf(0, result.meta.columns.length - 1));
    } catch (err) {
      notifyError(toAppError(err, t("행을 불러오지 못했습니다")));
      return;
    }
    // Another result came while the rows loaded: the copies belong to this one.
    if (store.getState().result !== result) {
      return;
    }
    let first: number | null = null;
    let last: number | null = null;
    let tooBig = false;
    for (let offset = 0; offset < values.length; offset += 1) {
      const row = from + offset;
      const fromInsert = source.isInserted(row);
      const staged = new Map<number, string | null>();
      const exprs: [number, StagedExpr][] = [];
      result.meta.columns.forEach((column, index) => {
        // Columns still at DEFAULT on a staged row stay DEFAULT on the copy,
        // and a staged DEFAULT or NOW() stays that, not its label.
        const untouched = fromInsert && source.cellState(row, index) === "default";
        const expr = source.stagedExpr(row, index);
        if (pkNames.has(column) || untouched) {
          return;
        }
        if (expr !== null) {
          exprs.push([index, expr]);
        } else if (isBlobPlaceholder(values[offset][index])) {
          // Binary too big to show can't be copied: the column is left out.
          tooBig = true;
        } else {
          staged.set(index, cellToString(values[offset][index]));
        }
      });
      const created = store.stageInsert(staged);
      if (created === null) {
        break;
      }
      for (const [index, expr] of exprs) {
        // DEFAULT on a new row is the column left out.
        if (expr.expr === "now") {
          store.setCellExpr(created, index, expr);
        }
      }
      first ??= created;
      last = created;
    }
    if (first !== null && last !== null) {
      if (first === last) {
        gridHostRef.current?.selectCell(first, 0);
      } else {
        gridHostRef.current?.selectRows(first, last);
      }
    }
    if (tooBig) {
      store.setInfo(t("너무 커서 표시되지 않는 이진 값은 복제하지 않고 기본값으로 두었습니다"));
    }
    noteCapped(to - from + 1, t("처음 {count}행만 복제했습니다", { count: COPY_MAX_ROWS.toLocaleString(uiLocale()) }));
  }

  // Whole rows pasted over whole rows: added as new rows, as Duplicate does
  // (an empty field is NULL, key columns are left to their defaults).
  function pasteRows(lines: string[][]): void {
    const result = store.getState().result;
    if (!result || result.meta.sourceTable === null) {
      return;
    }
    const pkNames = new Set(result.meta.pk ?? []);
    let first: number | null = null;
    let last: number | null = null;
    for (const line of lines) {
      const staged = new Map<number, string | null>();
      result.meta.columns.forEach((column, index) => {
        if (!pkNames.has(column)) {
          staged.set(index, line[index] === "" ? null : line[index]);
        }
      });
      const created = store.stageInsert(staged);
      if (created === null) {
        break;
      }
      first ??= created;
      last = created;
    }
    if (first !== null && last !== null) {
      gridHostRef.current?.selectRows(first, last);
    }
  }

  // Shows the filter bar of the Data tab on screen with the keyboard in its
  // first value; a bar with no conditions gets one, on the selected cell's
  // column.
  function openFilterBar(): void {
    const tab = currentTab();
    if (!tab || tab.kind !== "data" || (tab.view ?? "data") !== "data") {
      return;
    }
    const col = gridHostRef.current?.selection()?.c0;
    const column = col === undefined ? null : (store.getState().result?.meta.columns[col] ?? null);
    setFilterOpen((prev) => (prev[tab.id] ? prev : { ...prev, [tab.id]: true }));
    setFilterFocus((prev) => ({ tab: tab.id, seq: (prev?.seq ?? 0) + 1, column }));
  }

  function quickFilter(row: number, col: number): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    const result = store.getState().result;
    const column = result?.meta.columns[col];
    if (conn === null || !tab || tab.kind !== "data" || !result || column === undefined) {
      return;
    }
    const value = result.source.cell(row, col);
    // Text columns compare as text: "12345" in a varchar isn't a number.
    const spec = gridSpecs?.[col] ?? null;
    const isText = spec !== null ? spec.kind !== "number" && spec.kind !== "boolean" : typeof value === "string";
    // The tab's "allow filtering" switch stays as it was.
    const filter = { ...quickFilterFor(column, value, isText), allowFiltering: tab.filter?.allowFiltering };
    runDataWith(conn, tab, { offset: 0, pageSize: tab.pageSize, filter, sorts: tab.sorts ?? null });
    // The condition shows in the filter bar, as a quick filter.
    setFilterOpen((prev) => ({ ...prev, [tab.id]: true }));
  }

  // `asked`: the user has just seen what it writes and said yes (a phone's
  // edit). True once the changes are in the database.
  async function applyChanges(asked = false): Promise<boolean> {
    const editor = document.activeElement;
    if (editor instanceof HTMLInputElement && editor.classList.contains("cell-editor")) {
      // Commit an open cell edit first so ⌘S includes it.
      editor.blur();
    }
    const conn = activeConnIdRef.current;
    const result = store.getState().result;
    if (
      conn === null ||
      result === null ||
      applyingRef.current ||
      store.getState().status === "running" ||
      !result.source.hasPending()
    ) {
      return false;
    }
    // A phone asks every time: a slip of the thumb mustn't write.
    if (!asked && (alertMode === 2 || narrow)) {
      const summary = result.source.pendingSummary();
      const ok = await confirmDialog({
        title: t("변경사항 적용"),
        message: t("변경 {count}건을 데이터베이스에 적용할까요?\n수정 {edits} · 추가 {inserts} · 삭제 {deletes}", {
          count: summary.total,
          edits: summary.edits,
          inserts: summary.inserts,
          deletes: summary.deletes,
        }),
        confirmLabel: t("적용"),
        danger: summary.deletes > 0,
      });
      if (!ok) {
        return false;
      }
    }
    const tabId = tabsOf(conn)?.activeId ?? null;
    applyingRef.current = true;
    setApplying(true);
    missedInvalidateRef.current = false;
    let failed = true;
    try {
      const outcome = await store.applyPending(result);
      if (outcome === null) {
        // The failure belongs to the tab it was applied from, until its
        // changes are applied, discarded or its rows read again.
        const error = store.getState().error;
        const latest = tabsOf(conn);
        if (error !== null && latest !== null && tabId !== null) {
          setTabsFor(conn, patchTab(latest, tabId, { error, errorFrom: "apply" }));
        }
        return false;
      }
      failed = false;
      const latest = tabsOf(conn);
      const tab = latest !== null && tabId !== null ? tabById(latest, tabId) : null;
      const sameResult =
        tab !== null && (tab.kind === "data" || tab.kind === "query") && tab.source === result.source;
      const stillActive = activeConnIdRef.current === conn && latest?.activeId === tabId;
      if (sameResult && tab.kind === "data") {
        if (stillActive) {
          gridHostRef.current?.keepViewOnNextResult();
        }
        runDataWith(conn, tab, dataSpecOf(tab, tab.offset, tab.pageSize));
      } else if (sameResult && tab.kind === "query" && outcome.structural) {
        if (stillActive) {
          gridHostRef.current?.keepViewOnNextResult();
        }
        setRunningTabId(tab.id);
        void store.runQuery(conn, result.sql, maxRows, tab.id).then((next) => {
          setRunningTabId((value) => (value === tab.id ? null : value));
          handleOutcome(conn, tab.id, next);
        });
      } else {
        store.setInfo(t("변경사항을 적용했습니다"));
      }
      return true;
    } finally {
      applyingRef.current = false;
      setApplying(false);
      // A failed batch the server rolled back may have dropped the results
      // (rows added or removed, a DEFAULT or NOW() written): the notice it
      // sent meanwhile is acted on now. A successful one reads its rows anyway.
      if (failed && missedInvalidateRef.current) {
        missedInvalidateRef.current = false;
        invalidateRef.current();
      }
    }
  }

  // Opens a row in a phone's card.
  function openRowCard(row: number): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    const result = store.getState().result;
    if (conn === null || tab === null || result === null) {
      return;
    }
    setRowCard({ tabId: tab.id, result, row, key: rowIdentity(result, row) });
    // The columns' types and foreign keys, shown once they are in.
    const table = tab.kind === "data" ? tab.table : result.meta.sourceTable;
    if (table !== null && !detailCacheRef.current.has(`${conn}:${table}`)) {
      void ensureDetail(conn, table).then(() => setRowCard((card) => (card === null ? null : { ...card })));
    }
  }

  function canEditOnPhone(result: GridResult, row: number, col: number): boolean {
    const { meta: rows, source } = result;
    const column = rows.columns[col];
    const keyed = rows.pk !== null && rows.pk.length > 0 && rows.pk.every((name) => rows.columns.includes(name));
    const declared = resultDetail?.columns.find((entry) => entry.name === column)?.decl_type ?? null;
    return (
      rows.sourceTable !== null &&
      !store.isApplying() &&
      !source.isDeleted(row) &&
      (source.isInserted(row) || (keyed && rows.pk?.includes(column) !== true)) &&
      gridSpecs?.[col]?.kind !== "binary" &&
      !isBlobPlaceholder(source.cell(row, col)) &&
      // A counter only takes additions.
      !(declared !== null && sqlDialect?.addsTo?.(declared) === true)
    );
  }

  // One value changed in a phone's card: shown as the SQL it runs, asked, then
  // written at once. A new row's values, or an edit beside others not applied
  // yet, wait with those for the changes bar.
  async function savePhoneEdit(row: number, col: number, value: string | null): Promise<boolean> {
    const result = store.getState().result;
    if (result === null || result.meta.sourceTable === null || sqlDialect === undefined) {
      return false;
    }
    const { source, meta: rows } = result;
    if (source.isInserted(row) || source.hasPending()) {
      const staged = (await store.editCell(row, col, value)) !== null;
      if (staged) {
        notify(t("‘변경사항 적용’을 누르면 저장됩니다"));
      }
      return staged;
    }
    const pk = rows.pk ?? [];
    const keys = pk.map((name) => source.cell(row, rows.columns.indexOf(name)));
    const column = rows.columns[col];
    const isNumber = value !== null && gridSpecs?.[col]?.kind === "number" && String(Number(value)) === value.trim();
    const sql = buildUpdateSql(
      rows.sourceTable ?? "",
      [...pk, column],
      [...keys, isNumber ? Number(value) : value],
      pk,
      sqlDialect,
      [...keys, source.cell(row, col)],
    );
    if (sql === null) {
      return false;
    }
    // Executor form: the lib target (ES2022) has no Promise.withResolvers.
    const run = await new Promise<boolean>((answer) => setPhoneReview({ sql, answer }));
    setPhoneReview(null);
    if (!run) {
      return false;
    }
    if (store.getState().result !== result) {
      notify(t("행이 다시 읽혀 저장하지 않았습니다. 다시 수정하세요"));
      return false;
    }
    if ((await store.editCell(row, col, value)) === null) {
      const { info } = store.getState();
      if (info !== null) {
        notify(tServer(info));
      }
      return false;
    }
    if (await applyChanges(true)) {
      notify(t("{count}행을 바꿨습니다", { count: 1 }));
      return true;
    }
    // Why it failed shows over the rows, with the change to drop or try again.
    setRowCard(null);
    return false;
  }

  function applyPhoneFilter(conn: string, tab: DataTab, filter: FilterState): void {
    runDataWith(conn, tab, { offset: 0, pageSize: tab.pageSize, filter, sorts: tab.sorts ?? null });
  }

  // The rows pulled down by a finger: the page is read again.
  function showPull(distance: number, state: "pulling" | "loading"): void {
    const strip = pullRef.current;
    if (strip === null) {
      return;
    }
    strip.parentElement?.style.setProperty("--pull", `${distance}px`);
    strip.classList.toggle("loading", state === "loading");
    const label = strip.querySelector("span");
    if (label !== null) {
      label.textContent =
        state === "loading"
          ? t("불러오는 중…")
          : distance >= PULL_ENOUGH
            ? t("놓으면 새로고침")
            : t("당겨서 새로고침");
    }
  }

  function endPull(refresh: boolean): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    showPull(0, "pulling");
    if (!refresh || conn === null || tab === null || tab.kind !== "data" || !guardPending([tab.source], () => endPull(true))) {
      return;
    }
    gridHostRef.current?.keepViewOnNextResult();
    if (runDataWith(conn, tab, dataSpecOf(tab, tab.offset, tab.pageSize))) {
      showPull(PULL_ENOUGH, "loading");
    }
  }

  // A pane picked at a phone's bottom. Query goes to a tab SQL is typed in,
  // the last one used or a new one; Result to what the tab in front shows.
  function showPhonePane(next: PhonePane): void {
    const tab = currentTab();
    if (next === "editor" && !isTypedTab(tab)) {
      const typed = tabs?.tabs.filter(isTypedTab).pop();
      if (typed !== undefined) {
        activate(typed.id);
      } else {
        createNewTab();
      }
      return;
    }
    if (next === "result" && tab !== null && isTypedTab(tab) && tab.kind !== "query") {
      const shown = tabs?.tabs.filter((entry) => !isTypedTab(entry)).pop();
      if (shown !== undefined) {
        activate(shown.id);
      } else {
        // These tabs show what they ran beside what is typed.
        setPhonePane("editor");
      }
      return;
    }
    setPhonePane(next);
  }

  // What a held cell offers.
  function heldItems(held: { row: number; col: number; result: GridResult }): ContextMenuItem[] {
    const { row, col, result } = held;
    const column = result.meta.columns[col] ?? "";
    const value = result.source.cell(row, col);
    return [
      {
        label: t("값 복사"),
        icon: <CopyIcon size={13} />,
        disabled: value === undefined,
        onSelect: () => {
          void copyText(cellToString(value) ?? "NULL", notify).then((copied) => {
            if (copied) {
              notify(t("복사했습니다"));
            }
          });
        },
      },
      ...(currentTab()?.kind === "data"
        ? [
            {
              label: t("이 값으로 필터"),
              icon: <FilterIcon size={13} />,
              disabled: value === undefined,
              onSelect: () => quickFilter(row, col),
            },
          ]
        : []),
      ...(resultDetail?.foreign_keys.some((entry) => entry.columns.includes(column))
        ? [{ label: t("참조 행 열기"), icon: <LinkIcon size={13} />, onSelect: () => void fkJump(row, col) }]
        : []),
      { label: t("행 보기"), icon: <ListIcon size={13} />, onSelect: () => openRowCard(row) },
    ];
  }

  // The top bar's ⋯ on a phone: what the bars had no room for.
  function phoneMoreItems(): ContextMenuItem[] {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    const settingsItem: ContextMenuItem = {
      label: t("설정"),
      icon: <SettingsIcon size={13} />,
      separatorBefore: true,
      onSelect: () => setSettingsOpen(true),
    };
    const rowsLabel = (count: number): string => t("{count}행", { count: count.toLocaleString(uiLocale()) });
    if (conn === null || tab === null || sqlDialect === undefined) {
      return [settingsItem];
    }
    const items: ContextMenuItem[] = [];
    if (tab.kind === "data" && dataView) {
      items.push(
        {
          label: t("새 행 추가"),
          icon: <PlusIcon size={13} />,
          disabled: connRunning || (tab.meta?.sourceTable ?? null) === null,
          onSelect: insertDefaultRow,
        },
        { label: t("보일 열 고르기"), icon: <ColumnsIcon size={13} />, onSelect: () => setColumnsPickOpen(true) },
        {
          label: t("한 번에 가져올 행 수"),
          icon: <TableIcon size={13} />,
          value: rowsLabel(tab.pageSize),
          submenu: PAGE_SIZE_OPTIONS.map((size) => ({
            label: rowsLabel(size),
            checked: size === tab.pageSize,
            onSelect: () => runDataWith(conn, tab, dataSpecOf(tab, tab.offset, size)),
          })),
        },
      );
    } else if (tab.kind === "query") {
      items.push(
        { label: t("모든 쿼리 실행"), icon: <PlayIcon size={13} />, disabled: connRunning, onSelect: () => run("all") },
        { label: t("실행 계획"), icon: <LogIcon size={13} />, disabled: connRunning, onSelect: explain },
        { label: t("SQL 정리 (Beautify)"), icon: <CodeIcon size={13} />, onSelect: () => formatCurrent("beautify") },
        {
          label: t("한 번에 가져올 행 수"),
          icon: <TableIcon size={13} />,
          value: rowsLabel(maxRows),
          submenu: [...new Set([...LIMITS, maxRows])]
            .sort((a, b) => a - b)
            .map((limit) => ({
              label: rowsLabel(limit),
              checked: limit === maxRows,
              onSelect: () => setSettings(saveSettings({ maxRows: limit })),
            })),
        },
        {
          label: t("결과 요약 (Peek)"),
          icon: <SparkleIcon size={13} />,
          checked: settings.peek,
          onSelect: () => setSettings(saveSettings({ peek: !settings.peek })),
        },
      );
    }
    const zoom = gridZoom();
    items.push(
      {
        label: t("표 크기"),
        icon: <ZoomIcon size={13} />,
        value: `${Math.round(zoom * 100)}%`,
        submenu: [...new Set([...ZOOM_STEPS, zoom])]
          .sort((a, b) => a - b)
          .map((step) => ({
            label: `${Math.round(step * 100)}%`,
            checked: step === zoom,
            onSelect: () => {
              dragGridZoom(step);
              keepGridZoom();
            },
          })),
      },
      {
        label: t("결과 내보내기…"),
        icon: <DownloadIcon size={13} />,
        disabled: state.result === null,
        onSelect: openExport,
      },
      settingsItem,
    );
    return items;
  }

  // Server-side invalidation (a structural rollback clears every result session):
  // reload the active data tab; a query tab is not re-run automatically.
  invalidateRef.current = () => {
    if (store.isApplying()) {
      // Settled once the apply ends (a failed one leaves the rows as they were).
      missedInvalidateRef.current = true;
      return;
    }
    const conn = activeConnIdRef.current;
    if (conn !== null) {
      dropResultSets(conn);
    }
    const tab = currentTab();
    if (conn === null || tab === null || (tab.kind !== "data" && tab.kind !== "query")) {
      return;
    }
    if (tab.kind === "query" || tab.source?.hasPending()) {
      if (tab.source) {
        store.setInfo(t("결과가 만료되었습니다. 다시 실행하세요"));
      }
      return;
    }
    gridHostRef.current?.keepViewOnNextResult();
    runDataWith(conn, tab, dataSpecOf(tab, tab.offset, tab.pageSize));
  };

  function cycleTab(delta: 1 | -1): void {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (current === null || current.tabs.length < 2) {
      return;
    }
    const index = current.tabs.findIndex((tab) => tab.id === current.activeId);
    const next = current.tabs[(index + delta + current.tabs.length) % current.tabs.length];
    activate(next.id);
  }

  // ⌥1…⌥8 bring that tab forward and ⌥9 the last, as ⌘1…⌘9 do in a browser.
  // False when there's no such tab, so the key does what it would otherwise.
  function activateTabAt(position: number): boolean {
    const conn = activeConnIdRef.current;
    const current = conn !== null ? tabsOf(conn) : null;
    if (current === null || current.tabs.length === 0) {
      return false;
    }
    const tab = position === 9 ? current.tabs[current.tabs.length - 1] : current.tabs[position - 1];
    if (tab === undefined) {
      return false;
    }
    activate(tab.id);
    return true;
  }

  function setDetailPanelOpen(open: boolean): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const key = stableKeyOf(conn);
    setDetailPanels((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }));
  }

  // The panel opens on any tab: the selected row, else the table's info.
  function toggleDetailPanel(): void {
    if (detailPanelOpenRef.current) {
      setDetailPanelOpen(false);
    } else {
      setDetailRows(lastSelectionRef.current);
      setStructurePick(lastStructurePickRef.current);
      setDetailPanelOpen(true);
    }
  }

  // ⌘F is a Data tab's filter and ⌘D the focused grid's rows; anywhere else
  // the browser's find and the SQL editor's ⌘D (select the next match) keep them.
  claimsKeyRef.current = (action, target, modal) => {
    // Under a dialog (export, import, the palette, …) the browser keeps them.
    if ((action === "openFilter" || action === "duplicateRows") && modal) {
      return false;
    }
    if (action === "openFilter") {
      const tab = currentTab();
      return activeConnIdRef.current !== null && tab?.kind === "data" && (tab.view ?? "data") === "data";
    }
    if (action === "duplicateRows") {
      return target instanceof HTMLCanvasElement && target.closest(".grid-host") !== null;
    }
    if (action === "aiSql") {
      return aiReady && !modal;
    }
    // In the AI edit box ⌘↵ accepts the SQL it wrote, and in the editor while
    // that SQL waits to be accepted: nothing runs from there.
    if (
      (action === "run" || action === "runAll") &&
      (target?.closest(".ai-inline") != null ||
        (target?.closest(".sql-editor") != null && editorRef.current?.aiControl()?.canAccept() === true))
    ) {
      return false;
    }
    return true;
  };

  shortcutRef.current = (action) => {
    const inWorkspace = activeConnIdRef.current !== null;
    switch (action) {
      case "palette":
        setPaletteOpen(true);
        return;
      case "openSettings":
        setSettingsOpen(true);
        return;
      case "refresh":
        if (activeEngine?.workbench === "document" || activeEngine?.workbench === "search" || activeEngine?.workbench === "keyvalue") {
          setDocRefreshSeq((value) => value + 1);
          return;
        }
        refreshView();
        return;
      case "closeTab":
        // ⌘W closes what is in front, one level at a time: a tab, then (with
        // none left) its connection, then at home the app's window, which
        // quits the app when it is the last one. A browser tab keeps its own
        // window to the browser.
        if (!inWorkspace) {
          if (IN_DESKTOP_APP) {
            closeAppWindow();
          }
          return;
        }
        break;
      default:
        break;
    }
    if (!inWorkspace) {
      return;
    }
    // A document or search connection's editors run, save and switch
    // databases on their own (⌘↩ in the query bar, mongosh or the console).
    if ((activeEngine?.workbench === "document" || activeEngine?.workbench === "search" || activeEngine?.workbench === "keyvalue") && (action === "run" || action === "runAll" || action === "applyChanges" || action === "dbSwitch")) {
      return;
    }
    switch (action) {
      case "run":
        run();
        return;
      case "runAll":
        run("all");
        return;
      case "applyChanges":
        // The structure editor saves its own changes on ⌘S. A saved query's
        // tab with no staged rows saves the query.
        if (activeTab?.kind === "query" && activeTab.favoriteId !== undefined && !hasStagedRows()) {
          saveQueryTab(activeTab.id, activeTab.favoriteId);
        } else if (activeTab?.kind === "query" || dataView) {
          void applyChanges();
        }
        return;
      case "newTab":
        createNewTab();
        return;
      case "closeTab": {
        const conn = activeConnIdRef.current;
        if (conn === null) {
          return;
        }
        // A key-value connection shows one workbench and no tab strip (its
        // one tab only holds the view's state), so ⌘W closes the connection.
        const activeId = activeEngine?.workbench === "keyvalue" ? null : tabsRefActive();
        if (activeId !== null) {
          closeTabById(activeId);
        } else if (connsRef.current.find((summary) => summary.id === conn)?.is_default) {
          // The default connection (--demo, --db) can't be closed: ⌘W leaves it for home.
          goHome();
        } else {
          void closeConn(conn);
        }
        return;
      }
      case "nextTab":
        cycleTab(1);
        return;
      case "prevTab":
        cycleTab(-1);
        return;
      case "toggleSidebar":
        setSchemaOpen((value) => !value);
        return;
      case "toggleDetail":
        toggleDetailPanel();
        return;
      case "openFilter":
        openFilterBar();
        return;
      case "duplicateRows": {
        const selection = gridHostRef.current?.selection() ?? null;
        if (selection !== null && selection.mode !== "col") {
          void duplicateRows(selection.r0, selection.r1);
        }
        return;
      }
      case "toggleConsole":
        if (inWorkspace) {
          setConsoleOpen(!consoleOpen);
        }
        return;
      case "dbSwitch":
        if (serverConnRef.current) {
          void openDbMenu(appAreaWidth() / 2 - 110, 92);
        } else {
          editorRef.current?.focus();
        }
        return;
      case "aiSql":
        toggleAiEdit();
        return;
    }
  };

  // The AI shortcut and palette entry: opens the edit box, or takes the keys
  // to it when focus is elsewhere, or closes it (putting the text back) from inside.
  function toggleAiEdit(): void {
    if (!aiReady || activeTab === null) {
      return;
    }
    const control = editorRef.current?.aiControl() ?? null;
    if (aiEditTab !== activeTab.id || control === null) {
      setAiEditTab(activeTab.id);
    } else if (!control.hasFocus()) {
      control.focus();
    } else {
      control.close();
    }
  }

  function openAiSettings(): void {
    setSettingsPage({ id: "ai" });
    setSettingsOpen(true);
  }

  // Discarding the changes ends what applying them failed with.
  function discardChanges(): void {
    store.getState().result?.source.discardPending();
    const tab = currentTab();
    if (tab !== null && (tab.kind === "data" || tab.kind === "query") && tab.errorFrom === "apply") {
      dismissTabError();
    }
  }

  // The tab in front's error closed: gone from the tab as from the view.
  function dismissTabError(): void {
    store.clearError();
    const tab = currentTab();
    if (tab !== null && (tab.kind === "data" || tab.kind === "query") && tab.error !== undefined) {
      updateActiveTabs((current) => patchTab(current, tab.id, { error: undefined, errorFrom: undefined }));
    }
  }

  // The row a foreign-key cell refers to: its table and the filter that
  // finds it, or why there is none (not a key column, a NULL key).
  async function fkTarget(
    row: number,
    col: number,
  ): Promise<{ table: string; filter: FilterState } | { reason: string } | null> {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    const result = store.getState().result;
    if (conn === null || !result) {
      return null;
    }
    const sourceTable = tab?.kind === "data" ? tab.table : result.meta.sourceTable;
    if (sourceTable === null) {
      return null;
    }
    const column = result.meta.columns[col];
    if (column === undefined) {
      return null;
    }
    const detail = await ensureDetail(conn, sourceTable);
    const fk = detail?.foreign_keys.find((entry) => entry.columns.includes(column));
    if (!fk) {
      return { reason: t("외래 키 컬럼이 아닙니다") };
    }
    const value = result.source.cell(row, col);
    const index = fk.columns.indexOf(column);
    const refColumn = fk.ref_columns[index] ?? fk.ref_columns[0];
    const filter = fkFilterFor(refColumn, value);
    if (filter === null) {
      return { reason: t("NULL 값은 참조 행이 없습니다") };
    }
    // A key of several columns matches on all of them, when the row has them.
    if (fk.columns.length > 1) {
      const parts = fk.columns.map((local, part) => ({
        ref: fk.ref_columns[part] ?? fk.ref_columns[0],
        value: result.source.cell(row, result.meta.columns.indexOf(local)),
      }));
      if (parts.every((part) => part.value !== undefined && part.value !== null)) {
        filter.rows = parts.flatMap((part, partIndex) => fkFilterFor(part.ref, part.value, `fk${partIndex}`)?.rows ?? []);
      }
    }
    return { table: fk.ref_table, filter };
  }

  async function fkJump(row: number, col: number): Promise<void> {
    const target = await fkTarget(row, col);
    if (target === null) {
      return;
    }
    if ("reason" in target) {
      store.setInfo(target.reason);
      return;
    }
    openDataTabFiltered(target.table, target.filter);
  }

  // The foreign key viewer: Quick Look on a key cell shows the
  // referenced table filtered to the key, as a table. Null when the cell
  // isn't a key.
  async function fkReference(row: number, col: number): Promise<FkReference | null> {
    const conn = activeConnIdRef.current;
    const target = await fkTarget(row, col);
    if (conn === null || target === null || "reason" in target) {
      return null;
    }
    const dialect = requireSqlDialect(meta?.kind ?? "");
    const sql = buildDataSql({ dialect, table: target.table, filter: target.filter, limit: FK_VIEW_ROWS });
    const detached = await store.runDetached(conn, sql, FK_VIEW_ROWS);
    try {
      return {
        table: target.table,
        where: buildWhere(target.filter, dialect) ?? "",
        columns: detached.meta.columns,
        rows: await collectRows(detached.source),
      };
    } finally {
      detached.source.dispose();
    }
  }

  function openDataTabFiltered(table: string, filter: FilterState): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const existing = current.tabs.find(
      (tab): tab is DataTab => tab.kind === "data" && tab.table === table,
    );
    if (existing) {
      // A tab showing the table's structure goes to its rows.
      if ((existing.view ?? "data") !== "data") {
        setTabsFor(conn, patchTab(current, existing.id, { view: "data" }));
      }
      runDataWith(conn, existing, {
        offset: 0,
        pageSize: existing.pageSize,
        filter,
        sorts: existing.sorts ?? null,
      });
      activate(existing.id);
      // The condition shows in the filter bar, as a quick filter.
      setFilterOpen((prev) => ({ ...prev, [existing.id]: true }));
      return;
    }
    const tab: DataTab = { ...createDataTab(table, DEFAULT_PAGE_SIZE, sqlDialect), filter };
    activateNewTab(conn, tab);
    setFilterOpen((prev) => ({ ...prev, [tab.id]: true }));
    runDataWith(conn, tab, { offset: 0, pageSize: tab.pageSize, filter, sorts: null });
  }

  function explain(): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    if (conn === null || !tab || store.getState().status === "running") {
      return;
    }
    // An EXPLAIN written out (EXPLAIN ANALYZE …) runs its statement.
    if (store.inOwnTx(conn)) {
      notifyError(t("가져오기가 진행 중입니다. 끝난 뒤 다시 실행하세요."));
      return;
    }
    let sqlText: string;
    if (tab.kind === "query") {
      sqlText = (editorRef.current?.currentStatement() ?? "").trim();
    } else if (tab.kind === "data") {
      sqlText = tab.sql.trim();
    } else {
      return;
    }
    if (sqlText === "" || splitSqlStatements(sqlText, sqlDialect).length === 0) {
      notify(t("실행할 쿼리가 없습니다"));
      return;
    }
    if (splitSqlStatements(sqlText, sqlDialect).length > 1) {
      notify(t("실행 계획은 쿼리 하나씩 볼 수 있습니다"));
      return;
    }
    // An EXPLAIN already written runs as it is.
    const prefix = sqlDialect?.explain?.prefix ?? null;
    if ((caps?.explain ?? null) === null && !isExplainSql(sqlText)) {
      notify(t("이 드라이버는 실행 계획 보기를 지원하지 않습니다"));
      return;
    }
    const planSql = prefix === null ? sqlText : planSqlFor(sqlText, prefix);
    const planTab = { ...createQueryTab(1), title: t("실행 계획 — {title}", { title: tab.title }), sql: planSql };
    activateNewTab(conn, planTab);
    focusRequestRef.current = true;
    setRunningTabId(planTab.id);
    void store.runQuery(conn, planSql, maxRows, planTab.id).then((outcome) => {
      setRunningTabId((value) => (value === planTab.id ? null : value));
      handleOutcome(conn, planTab.id, outcome);
    });
  }

  function snippetItems(): ContextMenuItem[] {
    const tab = currentTab();
    const table =
      tab && tab.kind === "data" ? tab.table : (meta?.tables[0] ?? "table");
    const prefix = sqlDialect?.explain?.prefix ?? "EXPLAIN ";
    return [
      { label: t("SQL 정리 (Beautify)"), onSelect: () => formatCurrent("beautify") },
      { label: t("SQL 축약 (Minify)"), onSelect: () => formatCurrent("minify") },
      ...(sqlDialect === undefined ? [] : snippetList(table, prefix, sqlDialect)).map((snippet, index) => ({
        label: snippet.name,
        separatorBefore: index === 0,
        onSelect: () => pickSql(snippet.sql),
      })),
    ];
  }

  async function openDbMenu(x: number, y: number): Promise<void> {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    try {
      const databases = await store.fetchDatabases(conn);
      if (databases.length === 0) {
        store.setInfo(t("이 연결은 데이터베이스 전환을 지원하지 않습니다"));
        return;
      }
      setDbMenu({ x, y, databases });
    } catch (err) {
      notifyError(toAppError(err, t("데이터베이스 목록을 불러오지 못했습니다")));
    }
  }

  async function switchToDatabase(database: string): Promise<void> {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    setDbMenu(null);
    const staged = workspacesRef.current[conn]?.tabs.tabs ?? [];
    if (!guardPending(stagedSources(staged), () => void switchToDatabase(database))) {
      return;
    }
    try {
      const live = await store.switchDatabase(conn, database);
      const ws = workspacesRef.current[conn];
      if (ws !== undefined) {
        commitWorkspaces({
          ...workspacesRef.current,
          [conn]: { ...ws, meta: live.meta },
        });
        const tab = activeTabOf(ws.tabs);
        store.activate(conn, live.meta, tab ? snapshotOf(tab) : null, ws.tx);
      }
      forgetTableDetails();
      setMetaNonce((value) => value + 1);
      store.setInfo(t("데이터베이스: {name}", { name: database }));
    } catch (err) {
      notifyError(toAppError(err, t("데이터베이스를 전환하지 못했습니다")));
    }
  }

  function currentDatabase(): string | null {
    if (meta?.path === null || meta?.path === undefined) {
      return null;
    }
    const parts = meta.path.split("/");
    return parts.length > 1 ? (parts[parts.length - 1] || null) : null;
  }

  async function createDatabase(): Promise<void> {
    const conn = activeConnIdRef.current;
    const dialect = requireSqlDialect(meta?.kind ?? "");
    if (conn === null || !serverConn) {
      return;
    }
    setDbMenu(null);
    const trimmed = await promptDialog({
      title: t("데이터베이스 만들기"),
      label: t("새 데이터베이스 이름"),
      confirmLabel: t("만들기"),
    });
    if (trimmed === null) {
      return;
    }
    try {
      const quoted = quoteIdent(dialect, trimmed);
      await store.exec(conn, dialect.createDatabase?.(quoted) ?? `CREATE DATABASE ${quoted}`, { history: true });
      store.setInfo(t("데이터베이스 생성됨: {name}", { name: trimmed }));
    } catch (err) {
      notifyError(toAppError(err, t("데이터베이스를 만들지 못했습니다")));
    }
  }

  // The name comes from the database menu, so it is picked once; safe mode
  // then asks for it typed as the MongoDB drop does.
  async function dropDatabase(trimmed: string): Promise<void> {
    const conn = activeConnIdRef.current;
    const dialect = requireSqlDialect(meta?.kind ?? "");
    if (conn === null || !serverConn) {
      return;
    }
    setDbMenu(null);
    const ok = await confirmDialog({
      title: t("데이터베이스 삭제"),
      message: t('데이터베이스 "{name}"를 삭제할까요? 이 작업은 되돌릴 수 없습니다.', { name: trimmed }),
      confirmLabel: t("삭제"),
      danger: true,
      // With safe mode on the name must be typed, as for MongoDB drops.
      typeToConfirm: alertMode !== 0 ? trimmed : undefined,
    });
    if (!ok) {
      return;
    }
    try {
      const quoted = quoteIdent(dialect, trimmed);
      await store.exec(conn, dialect.dropDatabase?.(quoted) ?? `DROP DATABASE ${quoted}`, { history: true });
      store.setInfo(t("데이터베이스 삭제됨: {name}", { name: trimmed }));
    } catch (err) {
      notifyError(toAppError(err, t("데이터베이스를 삭제하지 못했습니다")));
    }
  }

  function togglePin(table: string): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    setPinnedTables((prev) => {
      const list = prev[conn] ?? [];
      const next = list.includes(table)
        ? list.filter((entry) => entry !== table)
        : [...list, table];
      return { ...prev, [conn]: next };
    });
  }

  // One statement per table. A table that another picked table still depends
  // on fails until that one has gone, so failures are tried again while a pass
  // gets anything done; what still fails is returned with its error.
  async function eachTable(
    conn: string,
    tables: string[],
    statement: (table: string) => string,
  ): Promise<{ done: string[]; failed: { table: string; error: unknown }[] }> {
    const done: string[] = [];
    let rest = tables;
    for (;;) {
      const failed: { table: string; error: unknown }[] = [];
      for (const table of rest) {
        try {
          await store.exec(conn, statement(table), { history: true });
          done.push(table);
        } catch (error) {
          failed.push({ table, error });
        }
      }
      if (failed.length === 0 || failed.length === rest.length) {
        return { done, failed };
      }
      rest = failed.map((entry) => entry.table);
    }
  }

  // Renames a table (the sidebar's Rename…, the Structure view's Name field)
  // and the tabs showing it. True once renamed.
  async function renameTable(conn: string, table: string, name: string): Promise<boolean> {
    const typed = name.trim();
    // A name typed without its schema stays in the table's own schema.
    const dot = table.lastIndexOf(".");
    const nextName = typed !== "" && !typed.includes(".") && dot > 0 ? `${table.slice(0, dot + 1)}${typed}` : typed;
    if (typed === "" || nextName === table) {
      store.setInfo(t("테이블 이름을 확인하세요"));
      return false;
    }
    // RENAME keeps a table in its schema; another schema would only be a title.
    if (typed.includes(".") && typed.slice(0, typed.lastIndexOf(".")) !== (dot > 0 ? table.slice(0, dot) : "")) {
      notifyError(t("이름 변경으로 다른 스키마로 옮길 수는 없습니다"));
      return false;
    }
    const showing = tabsOf(conn)?.tabs.filter((tab): tab is DataTab => tab.kind === "data" && tab.table === table) ?? [];
    // Staged rows name the table they were read from.
    if (showing.some((tab) => tab.source?.hasPending() ?? false)) {
      notifyError(t("저장하지 않은 변경 사항을 먼저 적용하거나 취소하세요"));
      return false;
    }
    try {
      const dialect = requireSqlDialect(meta?.kind ?? "");
      const [statement] = onCluster(
        dialect,
        [renameTableSql(dialect, table, nextName)],
        await defaultCluster(conn, dialect),
      );
      await store.exec(conn, statement, { history: true });
      store.setInfo(t("테이블 이름을 변경했습니다: {from} → {to}", { from: table, to: nextName }));
      const current = tabsOf(conn);
      if (current !== null) {
        let next = current;
        for (const tab of current.tabs) {
          if (tab.kind === "structure" && tab.table === table) {
            next = patchTab(next, tab.id, { table: nextName, title: `${t("구조")}: ${nextName}`, data: undefined });
          }
          if (tab.kind === "data" && tab.table === table) {
            // Its rows are read again under the new name.
            tab.source?.dispose();
            autoHydratedRef.current.delete(`${conn}:${tab.id}`);
            next = patchTab(next, tab.id, {
              table: nextName,
              title: nextName,
              source: undefined,
              meta: undefined,
              detail: undefined,
            });
          }
        }
        if (next !== current) {
          setTabsFor(conn, next);
          const active = activeTabOf(next);
          if (active !== null && active.kind === "data" && active.table === nextName) {
            store.showSnapshot(conn, snapshotOf(active));
          }
        }
      }
      setTableColors((prev) => moveTableColor(prev, stableKeyOf(conn), table, nextName));
      setPinnedTables((prev) =>
        prev[conn]?.includes(table)
          ? { ...prev, [conn]: prev[conn].map((entry) => (entry === table ? nextName : entry)) }
          : prev,
      );
      forgetTableDetails();
      setMetaNonce((value) => value + 1);
      // The table list (the import and backup pickers read it) has the new name.
      void refreshActiveMeta();
      return true;
    } catch (err) {
      notifyError(toAppError(err, t("테이블 이름을 변경하지 못했습니다")));
      return false;
    }
  }

  // Copies, truncates and drops cover every table picked in the sidebar; the
  // other actions take the first.
  async function tableAction(action: TableAction, tables: string[]): Promise<void> {
    const conn = activeConnIdRef.current;
    const table = tables[0];
    if (conn === null || table === undefined) {
      return;
    }
    const dialect = requireSqlDialect(meta?.kind ?? "");
    const quoted = quoteIdent(dialect, table);
    const several = tables.length > 1;
    if (action === "copyDrop") {
      await writeClipboard(
        several
          ? tables.map((name) => `${dropTableSql(dialect, name)};`).join("\n")
          : dropTableSql(dialect, table),
      );
      return;
    }
    if (action === "copyTruncate") {
      await writeClipboard(tables.map((name) => `${truncateTableSql(dialect, name)};`).join("\n"));
      return;
    }
    if (action === "importCsv" || action === "importJson" || action === "importSql") {
      openImport(action === "importCsv" ? "csv" : action === "importJson" ? "json" : "sql", table);
      return;
    }
    if (action === "rename") {
      const name = await promptDialog({
        title: t("테이블 이름 바꾸기"),
        label: t("새 테이블 이름"),
        initial: table,
        confirmLabel: t("이름 바꾸기"),
      });
      // An unchanged name renames nothing.
      if (name !== null && name !== table) {
        await renameTable(conn, table, name);
      }
      return;
    }
    if (action === "copyCreate") {
      const ddls: string[] = [];
      for (const name of tables) {
        const ddl = (await ensureDetail(conn, name))?.ddl;
        if (ddl) {
          // Several statements need their own terminators to run as one script.
          ddls.push(several && !ddl.trimEnd().endsWith(";") ? `${ddl.trimEnd()};` : ddl);
        }
      }
      if (ddls.length > 0) {
        await writeClipboard(ddls.join("\n\n"));
      } else {
        store.setInfo(t("DDL을 가져올 수 없습니다"));
      }
      return;
    }
    if (action === "copySelect") {
      const lines: string[] = [];
      for (const name of tables) {
        const detail = await ensureDetail(conn, name);
        const columns = detail?.columns.map((column) => column.name) ?? null;
        lines.push(firstRowsSql(dialect, quoteIdent(dialect, name), selectList(columns, dialect)));
      }
      await writeClipboard(lines.join("\n"));
      return;
    }
    if (action === "copyLaravel") {
      const detail = await ensureDetail(conn, table);
      if (detail === null) {
        store.setInfo(t("테이블 정보를 가져올 수 없습니다"));
        return;
      }
      await writeClipboard(laravelSchemaScript(detail, dialect));
      store.setInfo(t("Laravel 스키마 코드를 복사했습니다"));
      return;
    }
    if (action === "duplicate") {
      const target = await promptDialog({
        title: t("테이블 복제"),
        label: t("복제할 테이블 이름"),
        initial: `${table.replace(/\./g, "_")}_copy`,
        confirmLabel: t("복제"),
        validate: (value) => (value === table ? t("원래 테이블과 다른 이름을 입력하세요") : null),
      });
      if (target === null) {
        return;
      }
      const targetQuoted = quoteIdent(dialect, target);
      const sql = dialect.copyTable?.(targetQuoted, quoted) ?? `CREATE TABLE ${targetQuoted} AS SELECT * FROM ${quoted};`;
      try {
        // One statement, or several where the engine copies structure and
        // rows apart (ClickHouse).
        const cluster = await defaultCluster(conn, dialect);
        for (const statement of onCluster(dialect, splitSqlStatements(sql, dialect), cluster)) {
          await store.exec(conn, statement, { history: true });
        }
        store.setInfo(t("테이블을 복제했습니다: {name}", { name: target }));
        await refreshActiveMeta();
      } catch (err) {
        notifyError(toAppError(err, t("테이블을 복제하지 못했습니다")), { context: "structure" });
      }
      return;
    }
    // The confirmation names the first few tables only, and the cluster the
    // change runs on (the connection's ON CLUSTER setting).
    const shown = tables.slice(0, 10).join(", ");
    const cluster = action === "truncate" || action === "delete" ? await defaultCluster(conn, dialect) : null;
    const names =
      tables.length > 10 ? `${shown} ${t("외 {count}개", { count: tables.length - 10 })}` : shown;
    const onAll = cluster === null ? "" : `\n${t("클러스터 {cluster}의 모든 서버에서 실행합니다", { cluster })}`;
    if (action === "truncate") {
      const question = `${
        several
          ? t("테이블 {count}개의 모든 행을 삭제할까요?\n{tables}", { count: tables.length, tables: names })
          : t("{table} 테이블의 모든 행을 삭제할까요?", { table })
      }${onAll}`;
      const ok = await confirmDialog({
        title: t("테이블 비우기"),
        message: question,
        confirmLabel: t("비우기"),
        danger: true,
      });
      if (!ok) {
        return;
      }
      // Tables referencing each other empty only in one TRUNCATE where the
      // engine takes several (PostgreSQL); elsewhere it is one at a time.
      const together = several && dialect.truncateTogether;
      const { done: emptied, failed } = together
        ? await store
            .exec(conn, `TRUNCATE TABLE ${tables.map((name) => quoteIdent(dialect, name)).join(", ")};`, {
              history: true,
            })
            .then(
              () => ({ done: tables, failed: [] }),
              (error: unknown) => ({ done: [], failed: [{ table: names, error }] }),
            )
        : await eachTable(conn, tables, (name) => onCluster(dialect, [`${truncateTableSql(dialect, name)};`], cluster)[0]);
      if (failed.length === 0) {
        store.setInfo(
          several
            ? t("테이블 {count}개를 비웠습니다", { count: emptied.length })
            : t("테이블을 비웠습니다: {table}", { table }),
        );
      } else if (!several || together) {
        notifyError(toAppError(failed[0].error, t("테이블을 비우지 못했습니다")), { context: "structure" });
      } else {
        notifyError(t("테이블 {done}개를 비웠고 {failed}개는 실패했습니다 — {table}: {error}", {
          done: emptied.length,
          failed: failed.length,
          table: failed[0].table,
          error: errorOf(failed[0].error, t("테이블을 비우지 못했습니다")),
        }));
      }
      const ws = workspacesRef.current[conn];
      const tab = ws !== undefined ? activeTabOf(ws.tabs) : null;
      if (ws !== undefined && tab !== null && tab.kind === "data" && emptied.includes(tab.table ?? "")) {
        runDataWith(conn, tab, dataSpecOf(tab, 0, tab.pageSize));
      }
      return;
    }
    if (action === "delete") {
      const question = `${
        several
          ? t("테이블 {count}개를 삭제하면 되돌릴 수 없습니다. 삭제할까요?\n{tables}", {
              count: tables.length,
              tables: names,
            })
          : t("테이블 {table}을(를) 삭제하면 되돌릴 수 없습니다. 삭제할까요?", { table })
      }${onAll}`;
      const ok = await confirmDialog({ title: t("테이블 삭제"), message: question, confirmLabel: t("삭제"), danger: true });
      if (!ok) {
        return;
      }
      const { done: dropped, failed } = await eachTable(
        conn,
        tables,
        (name) => onCluster(dialect, [`DROP TABLE ${quoteIdent(dialect, name)};`], cluster)[0],
      );
      if (failed.length === 0) {
        store.setInfo(
          several
            ? t("테이블 {count}개를 삭제했습니다", { count: dropped.length })
            : t("테이블을 삭제했습니다: {table}", { table }),
        );
      } else if (!several) {
        notifyError(toAppError(failed[0].error, t("테이블을 삭제하지 못했습니다")), { context: "structure" });
      } else {
        notifyError(t("테이블 {done}개를 삭제했고 {failed}개는 실패했습니다 — {table}: {error}", {
          done: dropped.length,
          failed: failed.length,
          table: failed[0].table,
          error: errorOf(failed[0].error, t("테이블을 삭제하지 못했습니다")),
        }));
      }
      if (dropped.length > 0) {
        setTableColors((prev) => withTableColor(prev, stableKeyOf(conn), dropped, null));
        setPinnedTables((prev) =>
          prev[conn] === undefined ? prev : { ...prev, [conn]: prev[conn].filter((entry) => !dropped.includes(entry)) },
        );
        const current = tabsOf(conn);
        if (current !== null) {
          const doomed = current.tabs.filter(
            (tab) => (tab.kind === "data" || tab.kind === "structure") && dropped.includes(tab.table),
          );
          for (const tab of doomed) {
            closeTabById(tab.id, true);
          }
        }
        setMetaNonce((value) => value + 1);
        await refreshActiveMeta();
      }
    }
  }

  // Structure, data or sizes may have changed; details are fetched again.
  function forgetTableDetails(): void {
    detailCacheRef.current = new Map();
    detailFailedRef.current = new Set();
    // A read started before the change would bring the old structure back.
    detailLoadsRef.current = new Map();
    setDetailNonce((value) => value + 1);
  }

  // A table's structure changed here (a structure save, an import making the
  // table): the sidebar, completion and details read it again, and its open
  // tabs show the new structure. Their rows load again when shown, and a
  // picked column list, sort or filter loses the columns that are gone. Tabs
  // holding staged rows keep them; the Structure panel that saved reads its
  // own copy, so it isn't given a second one.
  async function afterStructureChange(conn: string, table: string): Promise<void> {
    forgetTableDetails();
    setMetaNonce((value) => value + 1);
    void refreshActiveMeta();
    const detail = await ensureDetail(conn, table);
    const current = tabsOf(conn);
    if (current === null) {
      return;
    }
    const names = detail === null ? null : new Set(detail.columns.map((column) => column.name));
    const kept = (column: string): boolean => names === null || names.has(column);
    let next = current;
    for (const tab of current.tabs) {
      const hosting = tab.id === current.activeId && (tab.kind === "structure" || (tab.kind === "data" && (tab.view ?? "data") !== "data"));
      if (tab.kind === "structure" && tab.table === table && !hosting) {
        next = patchTab(next, tab.id, { data: detail ?? undefined });
      }
      if (tab.kind !== "data" || tab.table !== table || (tab.source?.hasPending() ?? false)) {
        continue;
      }
      tab.source?.dispose();
      autoHydratedRef.current.delete(`${conn}:${tab.id}`);
      const columns = tab.columns?.filter(kept);
      next = patchTab(next, tab.id, {
        source: undefined,
        meta: undefined,
        pkColumns: undefined,
        count: undefined,
        ...(hosting ? {} : { detail: detail ?? undefined }),
        columns: columns !== undefined && columns.length > 0 ? columns : undefined,
        sorts: tab.sorts?.filter((sort) => kept(sort.column)),
        filter:
          tab.filter === undefined
            ? undefined
            : { ...tab.filter, rows: tab.filter.rows.filter((row) => row.raw === true || kept(row.column)) },
      });
    }
    if (next !== current) {
      setTabsFor(conn, next);
      const active = activeTabOf(next);
      if (active !== null && active.kind === "data" && active.table === table) {
        store.showSnapshot(conn, snapshotOf(active));
      }
    }
  }

  async function refreshActiveMeta(): Promise<void> {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      try {
        commitConns(await store.listConns());
      } catch (err) {
        notifyError(toAppError(err, t("연결 목록을 불러오지 못했습니다")));
      }
      return;
    }
    try {
      const nextMeta = await store.refreshMeta(conn);
      const ws = workspacesRef.current[conn];
      if (ws === undefined) {
        return;
      }
      const next: Workspace = { ...ws, meta: nextMeta };
      commitWorkspaces({ ...workspacesRef.current, [conn]: next });
      const tab = activeTabOf(next.tabs);
      store.activate(conn, nextMeta, tab ? snapshotOf(tab) : null, next.tx);
      forgetTableDetails();
    } catch (err) {
      notifyError(toAppError(err, t("메타를 새로고침하지 못했습니다")));
    }
  }

  async function afterOpen(live: LiveConn): Promise<void> {
    try {
      commitConns(await store.listConns());
    } catch {
      setConns((prev) => prev);
    }
    enterFresh(live);
  }

  function enterFresh(live: LiveConn): void {
    if (workspacesRef.current[live.conn] === undefined) {
      const fresh = firstTabOf(live.conn, live.meta);
      const ws: Workspace = {
        tabs: { tabs: [fresh], activeId: fresh.id },
        meta: live.meta,
        tx: "none",
      };
      commitWorkspaces({ ...workspacesRef.current, [live.conn]: ws });
    }
    setActiveConnId(live.conn);
  }

  // Entering a connection, or connecting a saved one, while under way, by id:
  // the two clicks of a double-click share one. Two would each build a
  // workspace, the second replacing the first (its query tab "Query 2").
  const enteringRef = useRef(new Map<string, Promise<boolean>>());
  const connectingRef = useRef(new Map<string, Promise<"entered" | "asking" | "failed">>());

  function shared<T>(calls: Map<string, Promise<T>>, id: string, start: () => Promise<T>): Promise<T> {
    const pending = calls.get(id);
    if (pending !== undefined) {
      return pending;
    }
    const call = start().finally(() => calls.delete(id));
    calls.set(id, call);
    return call;
  }

  // Resolves false when the connection could not be entered.
  function enterConn(id: string): Promise<boolean> {
    return shared(enteringRef.current, id, () => enterConnNow(id));
  }

  async function enterConnNow(id: string): Promise<boolean> {
    if (workspacesRef.current[id] !== undefined) {
      setActiveConnId(id);
      return true;
    }
    setEntering({ id, outcome: null });
    try {
      const nextMeta = await store.refreshMeta(id);
      // Opened another way meanwhile: keep that workspace.
      if (workspacesRef.current[id] === undefined) {
        const fresh = firstTabOf(id, nextMeta);
        const ws: Workspace = {
          tabs: { tabs: [fresh], activeId: fresh.id },
          meta: nextMeta,
          tx: "none",
        };
        commitWorkspaces({ ...workspacesRef.current, [id]: ws });
      }
      setEntering({ id, outcome: "ok" });
      setActiveConnId(id);
      return true;
    } catch (err) {
      setEntering({ id, outcome: "error" });
      notifyError(toAppError(err, t("연결에 들어가지 못했습니다")));
      try {
        commitConns(await store.listConns());
      } catch {}
      return false;
    }
  }

  function goHome(): void {
    setActiveConnId(null);
  }

  function openNewWindow(id: string): void {
    window.open(`/?conn=${encodeURIComponent(id)}`, "_blank");
  }

  async function openDemo(): Promise<void> {
    const existing = conns.find((conn) => conn.demo);
    if (existing !== undefined) {
      await enterConn(existing.id);
      return;
    }
    try {
      const live = await store.openDb(null);
      await afterOpen(live);
    } catch (err) {
      notifyError(toAppError(err, t("데모를 열지 못했습니다")));
    }
  }

  async function openPathFile(path: string): Promise<void> {
    const existing = conns.find((conn) => conn.path === path);
    if (existing !== undefined) {
      await enterConn(existing.id);
      return;
    }
    try {
      const live = await store.openDb(path);
      await afterOpen(live);
    } catch (err) {
      notifyError(toAppError(err, t("파일을 열지 못했습니다")));
    }
  }

  // The system's open dialog; where there is none, the in-app file list.
  async function openSqliteFile(): Promise<void> {
    if (pickingFileRef.current) {
      return;
    }
    pickingFileRef.current = true;
    try {
      const path = await store.pickFile({
        title: t("SQLite 파일 열기"),
        filter: { name: "SQLite", extensions: SQLITE_EXTENSIONS },
      });
      if (path !== null) {
        await openPathFile(path);
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "native_picker_unavailable") {
        setFsOpen(true);
      } else {
        notifyError(toAppError(err, t("파일 선택 창을 열지 못했습니다")));
      }
    } finally {
      pickingFileRef.current = false;
    }
  }

  // "asking": the connection dialog now asks for a password. A profile that keeps
  // its password connects at once; one that doesn't asks first, since a try
  // without the password only logs a failed login. An engine with no password
  // (a SQLite file) always connects at once; an unknown one fails.
  // A second call while the first is connecting shares it (busySaved, the
  // state that hides a second click, isn't set until the next render).
  function connectSavedById(id: string): Promise<"entered" | "asking" | "failed"> {
    return shared(connectingRef.current, id, () => connectSavedNow(id));
  }

  async function connectSavedNow(id: string): Promise<"entered" | "asking" | "failed"> {
    const existing = conns.find((conn) => conn.saved_id === id);
    if (existing !== undefined) {
      return (await enterConn(existing.id)) ? "entered" : "failed";
    }
    setBusySaved(id);
    const started = performance.now();
    let outcome: GaugeOutcome = "error";
    try {
      const saved = (await store.listConnections()).find((entry) => entry.id === id);
      if (saved === undefined) {
        notifyError(t("연결을 찾을 수 없습니다"));
        return "failed";
      }
      const engine = engineById(saved.driver);
      if (engine === undefined) {
        notifyError(unsupportedEngine(saved.driver));
        return "failed";
      }
      // Only when the profile's settings show a password field: a MongoDB
      // profile without authentication or with X.509 has none to ask for.
      const password = engine.connection.fields.find((field) => field.type === "secret");
      if (password !== undefined && fieldVisible(password, valuesFromConfig(engine, saved.config)) && !saved.has_password) {
        openConnectionEditor(saved, t("비밀번호를 입력해 연결하세요 (없으면 비워 두세요)"), "db");
        outcome = "cancel";
        return "asking";
      }
      try {
        const live = await store.connectSaved(id);
        outcome = "ok";
        // A row whose gauge showed fills it before the workspace replaces home.
        if (performance.now() - started >= LOADING_DELAY && !reducedMotion()) {
          setSavedOutcome({ id, outcome });
          setBusySaved(null);
          await new Promise((resolve) => setTimeout(resolve, DURATION.slow));
        }
        await afterOpen(live);
        return "entered";
      } catch (err) {
        // The keychain had nothing for it after all: ask in the dialog instead of failing.
        const missing = missingSecretOf(err);
        if (missing !== null) {
          openConnectionEditor(saved, t(errorOf(err, t("비밀번호를 입력하세요"))), missing);
          outcome = "cancel";
          return "asking";
        }
        notifyError(toAppError(err, t("연결에 실패했습니다")));
        return "failed";
      }
    } catch (err) {
      notifyError(toAppError(err, t("저장된 연결을 불러오지 못했습니다")));
      return "failed";
    } finally {
      setSavedOutcome({ id, outcome });
      setBusySaved(null);
    }
  }

  function openConnectionEditor(
    saved: SavedConnection | null,
    notice: string | null = null,
    missingSecret: MissingSecret | null = null,
  ): void {
    setConnectEditing(saved === null ? null : { saved, notice, missingSecret });
    setNewConnOptions(null);
    setConnectOpen(true);
  }

  function openNewConnection(options?: NewConnectionOptions): void {
    // A new connection starts with the kind of database, unless it's known.
    if (options?.driver === undefined && options?.url === undefined) {
      setDriverPick({ group: options?.group });
      return;
    }
    setConnectEditing(null);
    setNewConnOptions(options ?? null);
    setConnectOpen(true);
  }

  // Backup/restore from home: pick a connection, open it, then the dump window
  // opens once its workspace is ready (see the pendingDump effect).
  async function startBackupOrRestore(kind: "backup" | "restore"): Promise<void> {
    const saved = await store.listConnections().catch(() => []);
    setDumpPicker({ kind, saved });
  }

  // The plug button: the saved and open connections, as on home, to open
  // one, or a new one to make.
  async function openConnectionsWindow(): Promise<void> {
    setOpenPicker(await store.listConnections().catch(() => []));
  }

  function pickToOpen(target: PickTarget): void {
    setOpenPicker(null);
    if (target.connId !== undefined) {
      void enterConn(target.connId);
    } else if (target.savedId !== undefined) {
      void connectSavedById(target.savedId);
    }
  }

  async function pickForDump(target: PickTarget): Promise<void> {
    if (dumpPicker === null) {
      return;
    }
    const kind = dumpPicker.kind;
    setDumpPicker(null);
    pendingDumpRef.current = { target, kind };
    const outcome =
      target.connId !== undefined
        ? (await enterConn(target.connId))
          ? "entered"
          : "failed"
        : target.savedId !== undefined
          ? await connectSavedById(target.savedId)
          : "failed";
    // A failed open must not leave the dump window waiting for a later visit.
    if (outcome === "failed" && pendingDumpRef.current?.target === target) {
      pendingDumpRef.current = null;
    }
  }

  function closeConnectionDialog(): void {
    setConnectOpen(false);
    setConnectEditing(null);
  }

  async function closeConn(id: string): Promise<void> {
    if (closingConnsRef.current.has(id)) {
      return;
    }
    const summary = connsRef.current.find((conn) => conn.id === id);
    if (summary?.is_default) {
      notifyError(t("기본 연결은 닫을 수 없습니다"));
      return;
    }
    const ws = workspacesRef.current[id];
    if (ws !== undefined && !guardPending(stagedSources(ws.tabs.tabs), () => void closeConn(id))) {
      return;
    }
    // Its tab goes at once, and the neighbour takes over as a browser tab's
    // does: home only once no connection is left open.
    closingConnsRef.current.add(id);
    const order = connsRef.current;
    const at = order.findIndex((conn) => conn.id === id);
    const left = order.filter((conn) => conn.id !== id && !closingConnsRef.current.has(conn.id));
    const successor = left.find((conn) => order.indexOf(conn) > at) ?? left[left.length - 1] ?? null;
    commitConns(order.filter((conn) => conn.id !== id));
    // Marked until the server answers, whatever happens on the way.
    let closed = false;
    try {
      if (ws !== undefined) {
        if (runningTabRef.current !== null && tabById(ws.tabs, runningTabRef.current) !== null) {
          closedDuringRunRef.current = runningTabRef.current;
          store.cancelQuery(id);
          setRunningTabId(null);
        }
        for (const tab of ws.tabs.tabs) {
          if (tab.kind === "query" || tab.kind === "data") {
            tab.source?.dispose();
          }
        }
        const next = { ...workspacesRef.current };
        delete next[id];
        commitWorkspaces(next);
      }
      if (activeConnIdRef.current === id) {
        // One already open takes over at once; one not yet opened loads from
        // home, where a failed load leaves the app (never on the closed one).
        if (successor !== null && workspacesRef.current[successor.id] !== undefined) {
          setActiveConnId(successor.id);
        } else {
          setActiveConnId(null);
          if (successor !== null) {
            void enterConn(successor.id);
          }
        }
      }
      forgetSchema(id);
      try {
        await store.closeConn(id);
        closed = true;
      } catch (err) {
        notifyError(toAppError(err, t("연결을 닫지 못했습니다")));
      }
    } finally {
      closingConnsRef.current.delete(id);
    }
    try {
      // commitConns keeps any other close still on its way hidden.
      commitConns(await store.listConns());
    } catch {
      // A connection the server still holds comes back to the bar.
      if (!closed) {
        commitConns(order);
      }
    }
  }

  // File → Import: CSV and JSON open the wizard (on the
  // table, when one was picked); an SQL dump runs from the dump window.
  function openImport(format: ImportFormat | "sql", table: string | null): void {
    if (format === "sql") {
      setDumpTab("restore");
      return;
    }
    setImportTarget({ format, table });
  }

  function paletteActions(): PaletteAction[] {
    const result = store.getState().result;
    const active = currentTab();
    const actions: PaletteAction[] = [
      { id: "new-tab", label: t("새 쿼리 탭"), hint: shortcutHint(settings.keymap, "newTab"), run: createNewTab },
      { id: "home", label: t("연결 홈"), run: goHome },
      { id: "open-tables", label: t("테이블 데이터 열기"), sourceId: "tables" },
      { id: "open-views", label: t("뷰 열기"), sourceId: "views" },
      { id: "open-structure", label: t("테이블 구조 보기"), sourceId: "structure" },
      { id: "server-info", label: t("서버 정보"), run: openServerTab },
      {
        id: "er-diagram",
        label: t("ER 다이어그램"),
        disabled: meta === null || caps?.foreign_keys !== true,
        run: () => openDiagramTab(),
      },
      { id: "export", label: t("결과 내보내기"), disabled: result === null, run: openExport },
      {
        id: "export-tables",
        label: t("테이블 내보내기"),
        disabled: meta === null,
        run: () => openTableExport(activeDataTab !== null ? [activeDataTab.table] : []),
      },
      { id: "refresh-meta", label: t("새로고침"), hint: shortcutHint(settings.keymap, "refresh"), run: refreshView },
      {
        id: "alert-mode",
        label: t("안전 모드 바꾸기 (끔 → 위험만 → 모든 변경)"),
        hint: t(SAFE_MODE_LABELS[alertMode].title),
        disabled: activeConnIdRef.current === null,
        run: cycleAlertMode,
      },
      {
        id: "format-beautify",
        label: t("SQL 정리 (Beautify)"),
        disabled: active === null || active.kind !== "query",
        run: () => formatCurrent("beautify"),
      },
      {
        id: "format-minify",
        label: t("SQL 축약 (Minify)"),
        disabled: active === null || active.kind !== "query",
        run: () => formatCurrent("minify"),
      },
      ...(aiReady
        ? [
            {
              id: "ai-sql",
              label: t("AI로 SQL 작성"),
              hint: shortcutHint(settings.keymap, "aiSql"),
              run: toggleAiEdit,
            },
          ]
        : []),
      {
        id: "split-side",
        label: splitSide === "right" ? t("결과 패널을 아래로") : t("결과 패널을 오른쪽으로"),
        run: () => setSplitSide((value) => (value === "right" ? "bottom" : "right")),
      },
      {
        id: "close-tab",
        label: t("현재 탭 닫기"),
        hint: shortcutHint(settings.keymap, "closeTab"),
        disabled: active === null,
        run: () => {
          const current = tabsRefActive();
          if (current !== null) {
            closeTabById(current);
          }
        },
      },
      { id: "open-file", label: t("SQLite 파일 열기"), run: () => void openSqliteFile() },
      { id: "create-table", label: t("새 테이블 생성"), run: () => setCreateTableOpen(true) },
      {
        id: "import-csv",
        label: t("CSV에서 가져오기"),
        disabled: meta === null,
        run: () => openImport("csv", active !== null && active.kind === "data" ? active.table : null),
      },
      {
        id: "import-json",
        label: t("JSON에서 가져오기"),
        disabled: meta === null,
        run: () => openImport("json", active !== null && active.kind === "data" ? active.table : null),
      },
      {
        id: "import-sql",
        label: t("SQL 덤프에서 가져오기"),
        disabled: meta === null,
        run: () => openImport("sql", null),
      },
      {
        id: "dump-backup",
        label: t("백업 (SQL 덤프)"),
        disabled: meta === null,
        run: () => setDumpTab("backup"),
      },
      {
        id: "dump-restore",
        label: t("복원 (SQL 실행)"),
        disabled: meta === null,
        run: () => setDumpTab("restore"),
      },
      {
        id: "jobs",
        label: t("작업 큐"),
        hint: jobsRunning > 0 ? t("{count} 진행 중", { count: jobsRunning }) : undefined,
        run: () => setJobsOpen(true),
      },
      {
        id: "user-manager",
        label: t("사용자 관리"),
        disabled: caps?.users !== true,
        run: () => setUserMgrOpen(true),
      },
      { id: "settings", label: t("설정"), run: () => setSettingsOpen(true) },
      {
        id: "console",
        label: t("콘솔 열기"),
        hint: t("이 연결에서 실행한 쿼리"),
        disabled: activeConnIdRef.current === null,
        run: () => setConsoleOpen(true),
      },
      { id: "activity", label: "Activity", hint: t("작업 로그"), run: () => setActivityOpen(true) },
      {
        id: "metrics",
        label: "Metrics",
        hint: t("쿼리 지표"),
        disabled: activeConnIdRef.current === null,
        run: () => setMetricsOpen(true),
      },
      ...(getPasscodeHash() !== null
        ? [{ id: "lock", label: t("지금 잠금"), run: () => setLocked(true) }]
        : []),
      { id: "connect", label: t("서버 연결"), run: () => openNewConnection() },
      { id: "demo", label: t("데모 열기"), run: () => void openDemo() },
      { id: "history", label: t("실행 기록"), sourceId: "history" },
      { id: "favorites", label: t("저장한 쿼리"), sourceId: "favorites" },
      { id: "drafts", label: t("초안 복구"), sourceId: "drafts" },
    ];
    if (!kvConn) {
      return actions;
    }
    // A key-value connection has no SQL, tables, imports, dumps, tabs or
    // bottom console: its workbench has the CLI and the server pages.
    const sqlOnly = new Set(["new-tab", "server-info", "close-tab", "console", "open-tables", "open-views", "open-structure", "er-diagram", "export", "export-tables", "format-beautify", "format-minify", "split-side", "create-table", "import-csv", "import-json", "import-sql", "dump-backup", "dump-restore", "user-manager", "favorites", "drafts"]);
    return [
      { id: "kv-cli", label: "Redis CLI", hint: shortcutHint(settings.keymap, "newTab"), run: () => askRedis("cli") },
      { id: "kv-server", label: t("서버 (INFO·클라이언트)"), run: () => askRedis("server") },
      { id: "kv-create", label: t("키 만들기…"), disabled: caps?.edit_by_key === false, run: () => askRedis("create") },
      ...actions.filter((action) => !sqlOnly.has(action.id)),
    ];
  }

  // The active connection's tab in front, or null when it has none (closing
  // its last tab leaves activeId empty).
  function tabsRefActive(): string | null {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return null;
    }
    return tabsOf(conn)?.activeId || null;
  }

  function paletteSources(): PaletteSource[] {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return [];
    }
    return [
      {
        id: "tables",
        title: t("테이블"),
        load: async () =>
          (meta?.tables ?? []).map((name) => ({
            label: name,
            run: () => openDataTab(name),
          })),
      },
      {
        id: "views",
        title: t("뷰"),
        load: async () => {
          const objects = await store.fetchObjects(conn);
          return objects.views.map((name) => ({
            label: name,
            run: () => openDataTab(name),
          }));
        },
      },
      {
        id: "structure",
        title: t("구조"),
        load: async () =>
          (meta?.tables ?? []).map((name) => ({
            label: t("{name} 구조", { name }),
            run: () => openDataTab(name, { view: "structure" }),
          })),
      },
      {
        id: "history",
        title: t("기록"),
        load: async () => {
          const history = await store.fetchHistory(conn, 200);
          // The window keeps every run; picking only needs each statement once.
          const seen = new Set<string>();
          return history
            .filter((entry) => !seen.has(entry.sql) && seen.add(entry.sql))
            .slice(0, 50)
            .map((entry) => ({
              label: entry.sql,
              run: () => pickSql(entry.sql),
            }));
        },
      },
      {
        id: "favorites",
        title: t("저장한 쿼리"),
        load: async () => {
          const favorites = await store.fetchFavorites();
          return favorites.map((favorite) => ({
            label: favorite.name,
            hint: favorite.keyword ? `:${favorite.keyword} · ${favorite.sql}` : favorite.sql,
            run: () => pickSql(favorite.sql),
          }));
        },
      },
      {
        id: "drafts",
        title: t("초안"),
        load: async () => {
          const conn = activeConnIdRef.current;
          if (conn === null) {
            return [];
          }
          return closedDrafts(conn).map((entry) => ({
            label: entry.draft.title,
            hint: entry.draft.sql,
            run: () => openDraftTab(entry.tabId, entry.draft.sql, entry.draft.title),
          }));
        },
      },
    ];
  }

  function handleHeaderClick(columnIndex: number, event: { shiftKey: boolean }): void {
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    if (tab?.kind === "query") {
      void sortQueryResult(columnIndex, event.shiftKey);
      return;
    }
    if (conn === null || !tab || tab.kind !== "data" || !tab.meta) {
      return;
    }
    const column = tab.meta.columns[columnIndex];
    if (column === undefined) {
      return;
    }
    const sorts = cycleSort(tab.sorts ?? [], column, event.shiftKey);
    runDataWith(conn, tab, { offset: 0, pageSize: tab.pageSize, filter: tab.filter ?? null, sorts });
  }

  function openCellQuickLook(row: number, col: number): void {
    setCellQuickLook({ row, col, anchor: gridHostRef.current?.cellRect(row, col) ?? null });
  }

  function openRowDetail(from: number, to = from): void {
    setCellQuickLook(null);
    setDetailRows({ from, to });
    setDetailPanelOpen(true);
  }

  function pickStructureRows(pick: { key: string; source: RowSource; rows: SelectedRows } | null): void {
    lastStructurePickRef.current = pick;
    // As with the data grid, only an open panel follows the selection.
    if (detailPanelOpenRef.current && structureFrameRef.current === 0) {
      structureFrameRef.current = requestAnimationFrame(() => {
        structureFrameRef.current = 0;
        setStructurePick(lastStructurePickRef.current);
      });
    }
  }

  function handleSelectionChange(row: number | null, rows: SelectedRows | null): void {
    if (row === null || rows === null) {
      return;
    }
    // The failed-apply note goes once the selection leaves its row.
    setEditMark((mark) => (mark !== null && mark.row !== row ? null : mark));
    lastSelectionRef.current = rows;
    // Only an open panel follows the selection; opening it reads the ref.
    if (detailPanelOpenRef.current && selectionFrameRef.current === 0) {
      selectionFrameRef.current = requestAnimationFrame(() => {
        selectionFrameRef.current = 0;
        setDetailRows(lastSelectionRef.current);
      });
    }
  }

  function handleCellContextMenu(row: number, col: number, x: number, y: number, selection: GridSelection): void {
    if (state.result === null) {
      return;
    }
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    const table = tab && tab.kind === "data" ? tab.table : state.result.meta.sourceTable;
    const opened: MenuState = { row, col, x, y, selection, result: state.result };
    setMenu(opened);
    // Set Value and the referenced row follow the table's columns (defaults,
    // date types, foreign keys). Read in the background, which can wait
    // behind a running query; the same menu, still open, then shows them.
    if (conn !== null && table !== null && !detailCacheRef.current.has(`${conn}:${table}`)) {
      void ensureDetail(conn, table).then(() =>
        setMenu((current) => (current === opened ? { ...opened } : current)),
      );
    }
  }

  // The data and results grids' cell menu. It acts on
  // the whole selection; column and cell entries on the cell clicked.
  function menuItems(menuState: MenuState): ContextMenuItem[] {
    const result = menuState.result;
    if (result !== state.result) {
      return [];
    }
    const source = result.source;
    const columns = result.meta.columns;
    const { row, col, selection } = menuState;
    const editableTable = result.meta.sourceTable !== null;
    const keyed = editableTable && result.meta.pk !== null && result.meta.pk.length > 0;
    const tab = currentTab();
    const dataTab = tab && tab.kind === "data" ? tab : null;
    const table = result.meta.sourceTable ?? dataTab?.table ?? null;
    const dialect = requireSqlDialect(meta?.kind ?? "");
    const editableRow = (r: number): boolean =>
      editableTable && (keyed || source.isInserted(r)) && !source.isDeleted(r);
    // A stored row's key cell, which the engine can't change (CQL).
    const lockedKey = (r: number, c: number): boolean =>
      dialect.fixedKeys === true && result.meta.pk?.includes(columns[c]) === true && !source.isInserted(r);
    const selectedCols = rangeOf(selection.c0, selection.c1);
    // Whole columns take every row; the row actions leave them alone, as the
    // Delete key does.
    const rowCount = selection.mode === "col" ? 0 : selection.r1 - selection.r0 + 1;
    // Actions that read or write cell by cell stop at the copy limit.
    const lastRow = Math.min(selection.r1, selection.r0 + COPY_MAX_ROWS - 1);

    const copyAs = (cols: number[]) => (format: CopyFormat) => {
      void (async () => {
        try {
          // INSERT writes a staged DEFAULT or NOW() as SQL; the rest show its label.
          const values = await rangeValues(source, selection.r0, selection.r1, cols, format === "insert");
          const binary = cols.map((c) => gridSpecs?.[c]?.kind === "binary");
          // Declared types, for literals that depend on them (CQL's uuids,
          // numbers and collections).
          const conn = activeConnIdRef.current;
          const detail = conn !== null && table !== null ? detailCacheRef.current.get(`${conn}:${table}`) : undefined;
          const declared = cols.map(
            (c) => detail?.columns.find((column) => column.name === columns[c])?.decl_type ?? null,
          );
          const target = table !== null ? { table, dialect, binary, declared } : null;
          await writeClipboard(formatCopy(format, { columns: cols.map((c) => columns[c]), rows: values }, target));
          noteCapped(
            selection.r1 - selection.r0 + 1,
            t("처음 {count}행만 복사했습니다", { count: COPY_MAX_ROWS.toLocaleString(uiLocale()) }),
          );
        } catch (err) {
          notifyError(toAppError(err, t("행을 불러오지 못했습니다")));
        }
      })();
    };

    const specsOf = selectedCols.map((c) => gridSpecs?.[c] ?? null);
    let anyEditable = false;
    let allInserted = true;
    for (let r = selection.r0; r <= lastRow; r += 1) {
      anyEditable ||= editableRow(r);
      allInserted &&= source.isInserted(r);
    }
    const single = selection.r0 === selection.r1 && selection.c0 === selection.c1;
    const value = source.cell(row, col);
    const nowLabel = dialect.nowLabel;
    const setValue = (choice: CellValueChoice): void => {
      for (let r = selection.r0; r <= lastRow; r += 1) {
        if (!editableRow(r) || source.cell(r, selection.c0) === undefined) {
          continue;
        }
        for (const c of selectedCols) {
          if (lockedKey(r, c)) {
            continue;
          }
          if (choice === "default" && source.isInserted(r)) {
            // A new row's cell back at DEFAULT: left out of its INSERT.
            store.revertCell(r, c);
          } else if (choice === "default" || choice === "now") {
            // Written by the database (UPDATE … SET col = DEFAULT / NOW()).
            store.setCellExpr(r, c, choice === "now" ? { expr: "now", label: nowLabel } : { expr: "default", label: "DEFAULT" });
          } else {
            void store.editCell(r, c, choice === "null" ? null : "");
          }
        }
      }
      noteCapped(
        selection.r1 - selection.r0 + 1,
        t("처음 {count}행만 바꿨습니다", { count: COPY_MAX_ROWS.toLocaleString(uiLocale()) }),
      );
    };
    // Columns that change by addition only (CQL counters), as the table's
    // structure declares them: every selected one must be.
    const menuConn = activeConnIdRef.current;
    const menuDetail = menuConn !== null && table !== null ? detailCacheRef.current.get(`${menuConn}:${table}`) : undefined;
    const addsOnly =
      dialect.addsTo !== undefined &&
      menuDetail !== undefined &&
      selectedCols.every((c) => {
        const declared = menuDetail.columns.find((column) => column.name === columns[c])?.decl_type;
        return declared !== undefined && declared !== null && dialect.addsTo?.(declared) === true;
      });
    const addTo = (): void => {
      void (async () => {
        const amount = await promptDialog({
          title: t("더할 값"),
          label: t("{column}에 더할 수 (빼려면 음수)", { column: columns[col] ?? "" }),
          initial: "1",
          confirmLabel: t("확인"),
          validate: (text) => (/^[+-]?\d+$/.test(text) ? null : t("정수를 입력하세요")),
        });
        if (amount === null) {
          return;
        }
        const normalized = BigInt(amount).toString();
        for (let r = selection.r0; r <= lastRow; r += 1) {
          if (!editableRow(r)) {
            continue;
          }
          for (const c of selectedCols) {
            store.addToCell(r, c, normalized);
          }
        }
        noteCapped(
          selection.r1 - selection.r0 + 1,
          t("처음 {count}행만 바꿨습니다", { count: COPY_MAX_ROWS.toLocaleString(uiLocale()) }),
        );
      })();
    };

    const views: ContextMenuItem[] = [
      {
        label: t("행 상세 보기"),
        onSelect: () => (rowCount > 0 ? openRowDetail(selection.r0, selection.r1) : openRowDetail(row)),
      },
    ];
    if (dataTab !== null) {
      const columnName = columns[col];
      const conn = activeConnIdRef.current;
      const cached = conn !== null ? detailCacheRef.current.get(`${conn}:${dataTab.table}`) : undefined;
      const hasFk =
        cached !== undefined &&
        columnName !== undefined &&
        cached.foreign_keys.some((entry) => entry.columns.includes(columnName));
      if (hasFk) {
        views.push({
          label: t("참조 행 열기"),
          onSelect: () => {
            void fkJump(row, col);
          },
        });
      }
      // A binary cell of a saved row, whole (capabilities.binary_cells):
      // past the 16 KiB the grid shows, and from a file.
      const cell = single && gridSpecs?.[col]?.kind === "binary" ? store.binaryCellRef(row, col) : null;
      if (caps?.binary_cells === true && conn !== null && cell !== null && source.cellState(row, col) !== "edited") {
        const tab = dataTab;
        const open = (start: "download" | "replace") =>
          binaryCellDialog({
            conn,
            cell,
            shown: value,
            start,
            onReplaced: () => {
              runDataWith(conn, tab, dataSpecOf(tab, tab.offset, tab.pageSize));
            },
          });
        views.push({ label: t("전체 값 내려받기"), onSelect: () => open("download") });
        if (editableRow(row)) {
          views.push({ label: t("값 바꾸기…"), onSelect: () => open("replace") });
        }
      }
    }

    const items = cellMenuItems({
      column: columns[col] ?? "",
      copySelection: () => gridHostRef.current?.copySelection(),
      copyText: writeClipboard,
      copyRowsAs: copyAs(rangeOf(0, columns.length - 1)),
      copyCellsAs: copyAs(selectedCols),
      canInsert: table !== null,
      copyColumnValues: () => {
        void (async () => {
          try {
            const values = await rangeValues(source, 0, source.rowCount - 1, [col]);
            await writeClipboard(values.map((line) => cellToString(line[0]) ?? "").join("\n"));
            noteCapped(
              source.rowCount,
              t("처음 {count}행만 복사했습니다", { count: COPY_MAX_ROWS.toLocaleString(uiLocale()) }),
            );
          } catch (err) {
            notifyError(toAppError(err, t("행을 불러오지 못했습니다")));
          }
        })();
      },
      quickLook: () => openCellQuickLook(row, col),
      views,
      edit: editableRow(row) && !lockedKey(row, col) ? () => gridHostRef.current?.beginEdit(row, col) : undefined,
      addTo: anyEditable && addsOnly ? addTo : undefined,
      setValue: anyEditable ? setValue : undefined,
      // Without the table's structure, any column may take either.
      nullable: specsOf.every((spec) => spec?.nullable ?? true),
      allowsEmpty: specsOf.every(
        (spec) => spec === null || spec.kind === "text" || spec.kind === "enum" || spec.kind === "set",
      ),
      // DEFAULT where the column has a default or may be NULL
      // (unknown without the table's structure, so offered); the time only on
      // date and time columns.
      // A new row's DEFAULT is the column left out, which every column takes
      // (an identity or auto-increment one has no declared default).
      allowsDefault:
        allInserted ||
        specsOf.every((spec) => spec === null || spec.hasDefault === true || spec.nullable === true),
      allowsNow: specsOf.every((spec) => spec !== null && isDateKind(spec.kind)),
      nowLabel,
      isNull: single && (value === undefined || (value === null && !source.isInserted(row))),
    });

    let anyEdited = false;
    for (let r = selection.r0; r <= lastRow && !anyEdited; r += 1) {
      if (editableRow(r)) {
        anyEdited = selectedCols.some((c) => source.cellState(r, c) === "edited");
      }
    }
    if (anyEdited) {
      items.push({
        label: t("변경 되돌리기"),
        onSelect: () => {
          for (let r = selection.r0; r <= lastRow; r += 1) {
            for (const c of selectedCols) {
              if (source.cellState(r, c) === "edited") {
                store.revertCell(r, c);
              }
            }
          }
          noteCapped(
            selection.r1 - selection.r0 + 1,
            t("처음 {count}행만 바꿨습니다", { count: COPY_MAX_ROWS.toLocaleString(uiLocale()) }),
          );
        },
      });
    }

    if (editableTable && rowCount > 0) {
      let newRows = 0;
      let allDeleted = true;
      for (let r = selection.r0; r <= selection.r1; r += 1) {
        if (source.isInserted(r)) {
          newRows += 1;
        } else {
          allDeleted &&= source.isDeleted(r);
        }
      }
      const copies = lastRow - selection.r0 + 1;
      items.push({
        label: copies === 1 ? t("행 복제") : t("{count}행 복제", { count: copies.toLocaleString(uiLocale()) }),
        separatorBefore: true,
        onSelect: () => {
          void duplicateRows(selection.r0, selection.r1);
        },
      });
      items.push({
        label: deleteRowsLabel(rowCount, newRows === rowCount ? "cancel" : allDeleted ? "undo" : "delete"),
        disabled: !keyed && newRows === 0,
        onSelect: () => deleteRows(rangeOf(selection.r0, selection.r1)),
      });
    }

    if (dataTab !== null) {
      items.push({ label: t("빠른 필터"), separatorBefore: true, onSelect: () => quickFilter(row, col) });
    }

    if (table !== null) {
      let updatable = false;
      for (let r = selection.r0; r < selection.r0 + rowCount && !updatable; r += 1) {
        updatable = !source.isInserted(r);
      }
      items.push({
        label: t("UPDATE 문 복사"),
        separatorBefore: dataTab === null,
        disabled: !keyed || !updatable,
        onSelect: () => {
          void (async () => {
            try {
              const statements: string[] = [];
              const updateDefault = dialect.updateDefault;
              const detail = updateDefault !== undefined ? await ensureDetail(result.conn, table) : null;
              // An UPDATE without DEFAULT (SQLite's) writes the column's declared one instead.
              const asSql = (value: unknown, c: number): unknown => {
                if (detail === null || updateDefault === undefined || !(value instanceof SqlExpression) || value.expr !== "default") {
                  return value;
                }
                const declared = updateDefault(detail.columns.find((column) => column.name === columns[c])?.default ?? null);
                if (declared === null) {
                  throw new Error(t("기본값에 바인드 매개변수가 있어 DEFAULT로 쓸 수 없습니다"));
                }
                return new SqlExpression("default", declared);
              };
              for (let r = selection.r0; r < selection.r0 + Math.min(rowCount, COPY_MAX_ROWS); r += 1) {
                if (source.isInserted(r)) {
                  continue;
                }
                const values = (await rowValues(source, r, true)).map(asSql);
                // The row is found by the key the database has; a staged key goes in SET.
                const original = columns.map((_, c) => source.baseCell(r, c) ?? null);
                const binary = columns.map((_, c) => gridSpecs?.[c]?.kind === "binary");
                const sql = buildUpdateSql(table, columns, values, result.meta.pk ?? [], dialect, original, binary);
                // Nothing to set: every other column is a key or too big to copy.
                if (sql !== null) {
                  statements.push(sql);
                }
              }
              if (statements.length === 0) {
                store.setInfo(t("SET에 쓸 수 있는 열이 없어 UPDATE 문을 만들지 않았습니다"));
                return;
              }
              await writeClipboard(statements.join("\n"));
              noteCapped(
                rowCount,
                t("처음 {count}행만 복사했습니다", { count: COPY_MAX_ROWS.toLocaleString(uiLocale()) }),
              );
            } catch (err) {
              notifyError(toAppError(err, t("행을 불러오지 못했습니다")));
            }
          })();
        },
      });
    }

    // Refresh reloads a Data tab's rows; in a query tab F5 only reloads the
    // sidebar, which is not what a result's Refresh promises.
    if (dataTab !== null) {
      items.push({ label: t("새로고침"), separatorBefore: true, onSelect: refreshView });
    }
    items.push({ label: t("현재 페이지 내보내기…"), separatorBefore: dataTab === null, onSelect: openExport });
    return items;
  }

  function openExport(): void {
    const conn = activeConnIdRef.current;
    const result = state.result;
    if (!result || conn === null) {
      return;
    }
    // A multi-statement run offers every result that has rows to write.
    const chips = activeTab !== null ? (resultSets[activeTab.id] ?? null) : null;
    const results =
      chips !== null && chips.conn === conn
        ? chips.entries.flatMap((entry) =>
            entry.outcome.kind === "ok" && entry.outcome.result.meta.columns.length > 0
              ? [{ label: entry.label, result: entry.outcome.result }]
              : [],
          )
        : [];
    setExportTarget({
      mode: "results",
      conn,
      title: activeTab ? activeTab.title : "export",
      result,
      dataTab: activeDataTab,
      results: results.length > 1 ? results : null,
    });
  }

  // The Export Tables window: the picked tables and views checked, or
  // one table with its fields to choose.
  function openTableExport(picked: string[], columnPick = false): void {
    const conn = activeConnIdRef.current;
    if (conn === null || meta === null) {
      return;
    }
    setExportTarget({ mode: "tables", conn, picked, columnPick });
  }

  function saveSidebarWidth(width: number | null): void {
    setSidebarWidth(width);
    storeWidth(SIDEBAR_WIDTH_KEY, width);
  }

  function saveDetailWidth(width: number | null): void {
    setDetailWidth(width);
    storeWidth(DETAIL_WIDTH_KEY, width);
  }

  const consoleOpen = activeKey !== null && consolePanels[activeKey] !== false;

  function setConsoleOpen(open: boolean): void {
    const conn = activeConnIdRef.current;
    if (conn === null) {
      return;
    }
    if (open) {
      pinResultHeight();
    }
    const key = stableKeyOf(conn);
    setConsolePanels((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }));
  }

  // Before the console takes room in a query tab with the editor above the
  // results, the results keep the height they have now, so the room comes
  // out of the editor and the results move up with the console.
  function pinResultHeight(): void {
    const pane = resultPaneRef.current;
    if (resultHeight !== null || splitSide !== "bottom" || pane === null || mainRef.current?.querySelector(".editor-pane") == null) {
      return;
    }
    setResultHeight(Math.round(pane.getBoundingClientRect().height));
  }

  function saveConsoleHeight(height: number): void {
    setConsoleHeight(height);
    uiState.setItem(CONSOLE_HEIGHT_KEY, String(height));
  }

  function onConsoleSplitterDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    pinResultHeight();
    const stack = stackRef.current;
    const startY = event.clientY;
    const startHeight = consoleHeight;
    // The panes above keep at least 160px.
    const max = Math.max(CONSOLE_MIN, (stack?.clientHeight ?? 600) - 160);
    let height = startHeight;
    document.body.classList.add("row-resizing");
    const end = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.classList.remove("row-resizing");
    };
    const onMove = (move: PointerEvent): void => {
      const raw = startHeight - (move.clientY - startY);
      // Dragged under half its lowest height, the console closes at once,
      // keeping its height for when it opens again.
      if (raw < CONSOLE_MIN / 2) {
        end();
        setConsoleHeight(startHeight);
        setConsoleOpen(false);
        return;
      }
      height = Math.round(Math.min(Math.max(raw, CONSOLE_MIN), max));
      setConsoleHeight(height);
    };
    const onUp = (): void => {
      end();
      saveConsoleHeight(height);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function onSplitterDown(event: ReactPointerEvent<HTMLDivElement>): void {
    event.preventDefault();
    const main = mainRef.current;
    if (!main) {
      return;
    }
    const rect = main.getBoundingClientRect();
    const horizontal = splitSide === "right";
    const start = horizontal ? event.clientX : event.clientY;
    // Beside the results the editor's width is kept; above them, the results'
    // height (see resultHeight).
    const startSize = horizontal
      ? editorWidth ?? rect.width * 0.45
      : resultHeight ?? resultPaneRef.current?.getBoundingClientRect().height ?? rect.height * 0.65;
    const onMove = (move: PointerEvent): void => {
      const delta = (horizontal ? move.clientX : move.clientY) - start;
      if (horizontal) {
        setEditorWidth(Math.min(Math.max(startSize + delta, 180), rect.width - 260));
      } else {
        setResultHeight(Math.round(Math.min(Math.max(startSize - delta, 140), rect.height - 90)));
      }
    };
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  useEffect(() => {
    void (async () => {
      const persisted = loadPersisted();
      if (persisted !== null) {
        const entries: Record<string, Workspace> = {};
        for (const [id, value] of Object.entries(persisted.workspaces)) {
          if (
            value !== null &&
            typeof value === "object" &&
            value.tabs !== undefined &&
            Array.isArray(value.tabs.tabs) &&
            value.meta !== undefined
          ) {
            entries[id] = {
              tabs: migrateTabsState(value.tabs, value.meta ? engineById(value.meta.kind)?.sql : undefined),
              meta: value.meta,
              tx: value.tx === "active" ? "active" : "none",
            };
          }
        }
        commitWorkspaces(entries);
      }
      let list: ConnSummary[] = [];
      try {
        list = await store.listConns();
        commitConns(list);
      } catch (err) {
        notifyError(toAppError(err, t("연결 목록을 불러오지 못했습니다")));
      }
      const kept: Record<string, Workspace> = {};
      for (const [id, ws] of Object.entries(workspacesRef.current)) {
        if (list.some((conn) => conn.id === id)) {
          kept[id] = ws;
        }
      }
      // Connections the server no longer has (it restarted: an update, the
      // app quit and opened again) come back from their saved profiles, tabs
      // and all, under the id the server gives them now. Only those that can
      // connect without asking: a password kept in the keychain or none to
      // give. The rest are left for the user to open.
      const savedOf = persisted?.savedIds ?? {};
      const lost = Object.keys(workspacesRef.current).filter((id) => kept[id] === undefined && savedOf[id] !== undefined);
      const moved: Record<string, string> = {};
      if (lost.length > 0) {
        const profiles = await store.listConnections().catch(() => [] as SavedConnection[]);
        const reopened = await Promise.all(
          lost.map(async (id) => {
            const saved = profiles.find((entry) => entry.id === savedOf[id]);
            const engine = saved === undefined ? undefined : engineById(saved.driver);
            if (saved === undefined || engine === undefined) {
              return null;
            }
            const secret = engine.connection.fields.find((field) => field.type === "secret");
            if (secret !== undefined && fieldVisible(secret, valuesFromConfig(engine, saved.config)) && !saved.has_password) {
              return null;
            }
            try {
              return { id, live: await store.connectSaved(saved.id) };
            } catch {
              return null;
            }
          }),
        );
        for (const entry of reopened) {
          if (entry !== null) {
            // A transaction ended with the old session.
            kept[entry.live.conn] = { ...workspacesRef.current[entry.id], meta: entry.live.meta, tx: "none" };
            moved[entry.id] = entry.live.conn;
          }
        }
        const failed = lost.length - Object.keys(moved).length;
        if (failed > 0) {
          notify(t("열려 있던 연결 {count}개는 다시 열지 못했습니다. 홈에서 여세요", { count: failed }));
        }
        if (Object.keys(moved).length > 0) {
          try {
            list = await store.listConns();
            commitConns(list);
          } catch {
            // The list from before stays.
          }
        }
      }
      commitWorkspaces(kept);
      const params = new URLSearchParams(window.location.search);
      const asked = params.get("conn") ?? (Object.keys(moved).length > 0 ? (persisted?.activeConnId ?? null) : null);
      const want = asked === null ? null : (moved[asked] ?? asked);
      const wantTab = params.get("tab") ?? (asked !== null && moved[asked] !== undefined ? (kept[moved[asked]]?.tabs.activeId ?? null) : null);
      if (want !== null && list.some((conn) => conn.id === want)) {
        if (workspacesRef.current[want] !== undefined) {
          setActiveConnId(want);
        } else {
          await enterConn(want);
        }
        const ws = workspacesRef.current[want];
        if (ws !== undefined && wantTab !== null) {
          const target = tabById(ws.tabs, wantTab);
          if (target !== null) {
            setTabsFor(want, { ...ws.tabs, activeId: target.id });
            store.showSnapshot(want, snapshotOf(target));
          }
        }
      }
      setBooting(false);
    })();
  }, []);

  useEffect(() => {
    if (booting) {
      return;
    }
    const url = new URL(window.location.href);
    const tabId = workspace?.tabs.activeId ?? null;
    if (activeConnId === null) {
      url.searchParams.delete("conn");
      url.searchParams.delete("tab");
    } else {
      url.searchParams.set("conn", activeConnId);
      if (tabId === null || tabId === "") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", tabId);
      }
    }
    const nextUrl = url.toString();
    const navigating = historyNavRef.current;
    historyNavRef.current = false;
    if (nextUrl === window.location.href) {
      historyReadyRef.current = true;
      return;
    }
    if (navigating || !historyReadyRef.current) {
      historyReadyRef.current = true;
      window.history.replaceState(null, "", nextUrl);
      return;
    }
    window.history.pushState(null, "", nextUrl);
  }, [activeConnId, workspace?.tabs.activeId, booting]);

  useEffect(() => {
    function onPopState(): void {
      historyNavRef.current = true;
      const params = new URLSearchParams(window.location.search);
      const conn = params.get("conn");
      const tabId = params.get("tab");
      if (conn === null || workspacesRef.current[conn] === undefined) {
        setActiveConnId(null);
        return;
      }
      setActiveConnId(conn);
      const ws = workspacesRef.current[conn];
      if (tabId !== null) {
        const target = tabById(ws.tabs, tabId);
        if (target !== null) {
          setTabsFor(conn, { ...ws.tabs, activeId: target.id });
          store.showSnapshot(conn, snapshotOf(target));
        }
      }
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (booting) {
      return;
    }
    try {
      const savedIds: Record<string, string> = {};
      for (const id of Object.keys(workspaces)) {
        const saved = conns.find((conn) => conn.id === id)?.saved_id;
        if (saved !== undefined) {
          savedIds[id] = saved;
        }
      }
      const payload: PersistedPayload = { activeConnId, workspaces, savedIds };
      uiState.setItem(WORKSPACES_KEY, JSON.stringify(payload, persistReplacer));
    } catch {}
  }, [workspaces, activeConnId, booting, conns]);

  cycleViewRef.current = cycleTableView;
  formatRef.current = formatCurrent;
  tabAtRef.current = activateTabAt;
  serverConnRef.current = serverConn;

  useEffect(() => {
    saveTableMap(PINNED_KEY, pinnedTables);
  }, [pinnedTables]);

  useEffect(() => {
    saveFlagMap(CONSOLE_PANELS_KEY, consolePanels);
  }, [consolePanels]);

  useEffect(() => {
    saveTableColors(tableColors);
  }, [tableColors]);

  useEffect(() => {
    saveFlagMap(DETAIL_PANELS_KEY, detailPanels);
  }, [detailPanels]);

  useEffect(() => {
    if (prevConnRef.current === activeConnId) {
      return;
    }
    prevConnRef.current = activeConnId;
    setResultView("grid");
    setDetailRows(null);
    setCellQuickLook(null);
    setExportTarget(null);
    setMenu(null);
    if (activeConnId === null) {
      store.activate(null, null, null, "none");
      return;
    }
    const ws = workspacesRef.current[activeConnId];
    if (ws === undefined) {
      return;
    }
    const tab = activeTabOf(ws.tabs);
    store.activate(activeConnId, ws.meta, tab ? snapshotOf(tab) : null, ws.tx);
  }, [activeConnId]);

  useEffect(() => {
    const pending = pendingEditorSqlRef.current;
    if (pending !== null) {
      pendingEditorSqlRef.current = null;
      editorRef.current?.setSql(pending);
      editorRef.current?.focus();
      return;
    }
    if (focusRequestRef.current) {
      focusRequestRef.current = false;
      editorRef.current?.focus();
    }
  }, [tabs?.activeId]);

  useEffect(() => {
    const tab = tabs !== null ? activeTabOf(tabs) : null;
    if (!tab || tab.kind !== "data") {
      return;
    }
    if (editorRef.current?.getDoc() !== tab.sql) {
      editorRef.current?.setSql(tab.sql);
    }
  }, [tabs]);

  useEffect(() => {
    function modalOpen(): boolean {
      return (
        connectOpenRef.current ||
        fsOpenRef.current ||
        exportTargetRef.current !== null ||
        importTargetRef.current !== null ||
        paramPromptRef.current !== null ||
        reviewPromptRef.current !== null ||
        dumpTabRef.current !== null ||
        jobsOpenRef.current ||
        // The docked settings sheet holds the keys only while focus is in it;
        // the app beside it keeps its shortcuts.
        (settingsOpenRef.current && document.activeElement?.closest(".settings-sheet") != null) ||
        activityOpenRef.current ||
        metricsOpenRef.current ||
        paletteOpenRef.current ||
        cellQuickLookRef.current !== null ||
        lockedRef.current ||
        // A closed dialog's copy playing its exit (overlayMotion.ts) isn't one.
        document.querySelector(".modal-backdrop:not(.motion-ghost, .motion-ghost *)") !== null
      );
    }
    function onKeyDown(event: KeyboardEvent): void {
      // Escape belongs to whatever has focus (an editor's popup, a dialog, a
      // cell edit); it never closes the panels.
      if (event.key === "Escape") {
        return;
      }
      if (event.metaKey && event.ctrlKey && (event.key === "[" || event.key === "]")) {
        event.preventDefault();
        if (!modalOpen()) {
          cycleViewRef.current(event.key === "[" ? -1 : 1);
        }
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      // ⌥1…⌥9 pick a tab. Text fields keep the key: on macOS ⌥ digits type
      // characters (¡ ™ £); the SQL editor isn't one here.
      // On German, Nordic or UK layouts ⌥ digits type [ ] { } | #, which SQL
      // needs: a key that gives plain ASCII is left to the editor.
      if (
        event.altKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.isComposing &&
        /^Digit[1-9]$/.test(event.code) &&
        !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        !(target?.closest(".cm-editor") != null && /^[\x20-\x7E]$/.test(event.key)) &&
        document.querySelector(".context-menu:not(.motion-ghost, .motion-ghost *)") === null &&
        !modalOpen() &&
        tabAtRef.current(Number(event.code.slice(5)))
      ) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // ⌘I in the SQL editor beautifies it; elsewhere it
      // stays whatever the keymap gives it (the right panel by default).
      if (matchesBinding(event, BEAUTIFY_KEY) && target?.closest(".sql-editor") != null && !modalOpen()) {
        event.preventDefault();
        event.stopPropagation();
        formatRef.current("beautify");
        return;
      }
      const action = actionForEvent(event, settingsRef.current.keymap);
      if (action === null) {
        return;
      }
      // ⌘, opens the settings sheet and closes it again, wherever focus is
      // and with Quick Look up beside it, unless a dialog sits over the app.
      if (
        action === "openSettings" &&
        !event.isComposing &&
        !lockedRef.current &&
        document.querySelector(".modal-backdrop:not(.motion-ghost, .motion-ghost *)") === null
      ) {
        event.preventDefault();
        event.stopPropagation();
        setSettingsOpen(!settingsOpenRef.current);
        return;
      }
      // ⌘+ / ⌘− / ⌘0 size the font of the area that has focus, in place of
      // the browser's page zoom: a code editor or the console, the data
      // table (and its cell editor), or else the interface, dialogs and the
      // settings sheet included.
      if ((action === "fontBigger" || action === "fontSmaller" || action === "fontReset") && !event.isComposing && !lockedRef.current) {
        event.preventDefault();
        event.stopPropagation();
        const area: FontArea =
          target?.closest(".cm-editor, .console-log") != null
            ? "editor"
            : target?.closest(".grid-scroller, .cell-editor, .cell-menu") != null
              ? "grid"
              : "ui";
        const size = zoomFonts(action === "fontBigger" ? 1 : action === "fontSmaller" ? -1 : 0, area);
        notify(
          t(area === "editor" ? "에디터 글자 크기 {size}px" : area === "grid" ? "표 글자 크기 {size}px" : "글자 크기 {size}px", { size }),
        );
        return;
      }
      // ⌥ types characters on macOS (⌥T → †); text fields keep them. The SQL
      // editor is not a text field here, so ⌥W still closes the tab there.
      if (
        IS_MAC &&
        event.altKey &&
        !event.metaKey &&
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      // Keys the app takes only in some places (⌘F, ⌘D) are left alone
      // everywhere else, dialogs included.
      if (!claimsKeyRef.current(action, target, modalOpen())) {
        return;
      }
      // The document views run their own editors (query bar, JSON edit and
      // its dialogs, mongosh): ⌘↩ and ⇧⌘↩ go to them untouched.
      if ((action === "run" || action === "runAll") && target?.closest(".mg-root") != null) {
        return;
      }
      // While an IME is composing, or a dialog owns the keyboard, the action
      // doesn't run, but the browser's own action (reload, print, save page,
      // Chrome's ⌘E) must not run behind it either. The dialog still sees the
      // key. Running and the AI box, pressed while a Hangul syllable is still
      // being composed, run once the composition ends, on the committed text.
      const composingKey = event.isComposing || event.keyCode === 229;
      if (composingKey && !modalOpen() && (action === "aiSql" || action === "run" || action === "runAll")) {
        event.preventDefault();
        event.stopPropagation();
        window.clearTimeout(deferred?.timer);
        deferred = { action, timer: window.setTimeout(runDeferred, composing ? IME_COMMIT_WAIT_MS : 0) };
        return;
      }
      if (composingKey || modalOpen()) {
        if (event.metaKey || event.ctrlKey || /^F\d{1,2}$/.test(event.key)) {
          event.preventDefault();
        }
        return;
      }
      // In the grid ⌘↩ opens the cell popover or commits the cell being edited;
      // on a sidebar table it opens the table in a kept tab; in the filter bar
      // it applies every checked condition.
      if (
        action === "run" &&
        event.key === "Enter" &&
        target?.closest(".table-grid, .schema-table-row, .schema-object-row, .date-picker, .filter-bar") != null
      ) {
        return;
      }
      // Runs in the capture phase: an app shortcut wins over the browser's
      // default action and over the focused editor's own binding.
      event.preventDefault();
      event.stopPropagation();
      shortcutRef.current(action);
    }
    // Whether an IME composition is under way, and the shortcut pressed
    // during one (see above), run when it ends or after a short wait.
    let composing = false;
    let deferred: { action: KeyAction; timer: number } | null = null;
    function runDeferred(): void {
      if (deferred === null) {
        return;
      }
      const { action, timer } = deferred;
      deferred = null;
      window.clearTimeout(timer);
      // After the editor has read the committed text from the page.
      window.setTimeout(() => shortcutRef.current(action), 0);
    }
    function onCompositionStart(): void {
      composing = true;
    }
    function onCompositionEnd(): void {
      composing = false;
      runDeferred();
    }
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("compositionstart", onCompositionStart, true);
    window.addEventListener("compositionend", onCompositionEnd, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("compositionstart", onCompositionStart, true);
      window.removeEventListener("compositionend", onCompositionEnd, true);
      window.clearTimeout(deferred?.timer);
    };
  }, []);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent): void {
      const pending = Object.values(workspacesRef.current).some(
        (ws) => pendingTotal(ws.tabs.tabs) > 0,
      );
      if (pending) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  const pendingSummary =
    state.result !== null && state.result.meta.sourceTable !== null
      ? state.result.source.pendingSummary()
      : null;
  // The result sets of the tab in front, when it ran several statements.
  const resultChips = activeTab !== null ? (resultSets[activeTab.id] ?? null) : null;
  const chipsShown = resultChips !== null && resultChips.conn === activeConnId;
  const planAvailable = state.result !== null && isExplainSql(state.result.sql);
  // The query tab's last run as its result bar reports it. Picking one of
  // several statements' results patches the tab, so this is the one shown.
  const activeQueryTab = activeTab !== null && activeTab.kind === "query" ? activeTab : null;
  // The Chart or Pivot the tab in front keeps in place of its rows' grid.
  const analysisTab = activeQueryTab ?? (dataView ? activeDataTab : null);
  const analysisView = analysisTab?.analysis?.view ?? null;
  const paneView: ResultView = resultView === "grid" && analysisView !== null ? analysisView : resultView;
  // Peek sums up a query tab's result (Settings → Data Table → Query → Peek).
  const peekOn = settings.peek && activeQueryTab !== null;
  const peek = usePeekModel(peekOn ? state.result : null, peekOn);
  const peekMarks = useMemo(
    () => (peekOn && state.result !== null ? gridPeek(peek, state.result.source.columns.length) : null),
    [peekOn, peek, state.result],
  );
  const shownResult: ShownResult | null =
    activeQueryTab === null
      ? null
      : activeQueryTab.error !== undefined
        ? { kind: "error" }
        : activeQueryTab.info !== undefined
          ? { kind: "note", text: activeQueryTab.info }
          : activeQueryTab.meta !== undefined
            ? { kind: "ok", meta: activeQueryTab.meta }
            : null;
  // The Message view's lines: every statement of the run, or its only one.
  const statementMessages: StatementMessage[] =
    chipsShown && resultChips !== null
      ? resultChips.entries.map((entry) => ({
          label: entry.label,
          sql: entry.sql,
          outcome: entry.outcome.kind === "ok" ? { kind: "ok", meta: entry.outcome.result.meta } : entry.outcome,
        }))
      : activeQueryTab?.error !== undefined
        ? [{ label: t("결과 {count}", { count: 1 }), sql: "", outcome: { kind: "error", error: activeQueryTab.error } }]
        : shownResult?.kind === "ok"
          ? [{ label: t("결과 {count}", { count: 1 }), sql: "", outcome: { kind: "ok", meta: shownResult.meta } }]
          : [];
  // Notes with no statement line of their own: a lone statement's cancel or
  // expired result, "changes applied". Several statements' lines already say
  // which one was cancelled.
  const tabNote = activeQueryTab?.info ?? null;
  const messageNotes = [chipsShown ? null : tabNote, state.info].filter(
    (note, index, all): note is string =>
      note !== null && all.indexOf(note) === index && !(chipsShown && note === tabNote),
  );
  const detailPanelOpen = activeKey !== null && detailPanels[activeKey] !== false;
  // The Data | Structure | Index switch, which leads each view's footer. A
  // phone has no Pivot and leaves indexes to a wider window.
  const tableViewTabs =
    activeDataTab !== null ? (
      <div className="view-tabs">
        {(
          [
            ["data", t("데이터")],
            ["chart", t("차트")],
            ["pivot", t("피벗")],
            ["structure", t("구조")],
            ["index", t("인덱스")],
          ] as const
        ).map(([view, label]) => {
          // Chart and Pivot are the Data view's rows shown another way.
          const tableView = view === "chart" || view === "pivot" ? "data" : view;
          const shown = dataView ? (analysisView ?? "data") : (activeDataTab.view ?? "data");
          if (narrow && (view === "pivot" || view === "index") && shown !== view) {
            return null;
          }
          return (
            <button
              type="button"
              key={view}
              className={shown === view ? "active" : ""}
              onClick={() => {
                setTableView(tableView);
                if (tableView === "data") {
                  setAnalysisView(view === "chart" || view === "pivot" ? view : "grid");
                }
              }}
              title={tableView === view ? `${label} (⌘⌃[ / ⌘⌃])` : label}
            >
              {label}
            </button>
          );
        })}
      </div>
    ) : null;
  // The Structure or Index view's picked rows, which the panel shows instead
  // of the table's info.
  const structureRows =
    structurePick !== null && activeDataTab !== null && structurePick.key === `${activeDataTab.id}:${activeDataTab.view}`
      ? structurePick
      : null;
  // The grid row the panel can describe, if the current tab shows a grid.
  const gridTab =
    activeTab !== null && (activeTab.kind === "query" || (activeTab.kind === "data" && dataView));
  const detailResult = gridTab && paneView === "grid" ? state.result : null;
  // The table the panel describes when no row is picked.
  const detailTable =
    activeTab !== null && (activeTab.kind === "data" || activeTab.kind === "structure")
      ? activeTab.table
      : (detailResult?.meta.sourceTable ?? null);
  const detailOpen = detailPanelOpen && (detailResult !== null || detailTable !== null);

  const detailKey = activeConnId !== null && detailTable !== null ? `${activeConnId}:${detailTable}` : null;
  // Only the current table's detail reaches the panel; a cached one shows at once.
  const panelDetail =
    detailKey === null
      ? null
      : rowDetailInfo?.key === detailKey
        ? rowDetailInfo.detail
        : (detailCacheRef.current.get(detailKey) ?? null);

  useEffect(() => {
    if (!detailOpen || activeConnId === null || detailTable === null || detailKey === null) {
      setRowDetailLoading(false);
      return;
    }
    let alive = true;
    setRowDetailLoading(true);
    void ensureDetail(activeConnId, detailTable)
      .then((detail) => {
        if (alive) {
          setRowDetailInfo({ key: detailKey, detail });
        }
      })
      .finally(() => {
        if (alive) {
          setRowDetailLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [detailOpen, activeConnId, detailTable, detailKey, detailNonce]);

  // The cell popover belongs to the grid result it was opened on.
  useEffect(() => {
    setCellQuickLook(null);
  }, [state.result, resultView]);

  // A new table keeps the panel as it was but has no row picked yet.
  useEffect(() => {
    setCellQuickLook(null);
    setDetailRows(null);
    lastSelectionRef.current = null;
    setStructurePick(null);
    lastStructurePickRef.current = null;
  }, [tabs?.activeId]);

  // A query tab comes back on the pane its last run opened, so an UPDATE's
  // tab shows its message again rather than an empty grid.
  useEffect(() => {
    if (activeQueryTab === null) {
      return;
    }
    setResultView(
      activeQueryTab.error !== undefined || activeQueryTab.meta?.columns.length === 0
        ? "message"
        : planAvailable
          ? "plan"
          : "grid",
    );
  }, [activeConnId, tabs?.activeId]);

  // The column list belongs to the Data view it was opened on.
  useEffect(() => {
    setColumnsPickOpen(false);
  }, [tabs?.activeId, activeDataTab?.view]);
  // A phone shows the conditions as chips and adds one in a sheet instead.
  const filterVisible = !narrow && activeDataTab !== null && (filterOpen[activeDataTab.id] ?? false);
  // The tab in front's error, where it belongs: a failed filter on the filter
  // row, anything else over the rows (the Message view lists its own), and
  // nothing while the app banner says the server is gone.
  const filterError =
    filterVisible && activeDataTab.errorFrom === "filter" && state.error !== null ? state.error : null;
  const gridError =
    state.error !== null && gridTab && paneView !== "message" && filterError === null && !isAppServerDown(state.error)
      ? state.error
      : null;
  // A failed reload or filter leaves the last rows on screen, dimmed: they
  // aren't what was asked for.
  const staleRows =
    dataView && activeDataTab.error !== undefined && activeDataTab.errorFrom !== "apply" && state.result !== null;
  // A failed apply marks where it failed, as the Mongo grid does: the grid
  // goes to that cell (or row) and a note under it says so.
  // `upper`: the cell is in the top half of the rows, where the error banner
  // sits, so the banner moves to the bottom to leave it in sight.
  const [editMark, setEditMark] = useState<{
    row: number;
    cell: boolean;
    left: number;
    top: number;
    upper: boolean;
  } | null>(null);
  useEffect(() => {
    const failure = state.editFailure;
    if (failure === null || failure.result !== state.result) {
      setEditMark(null);
      return;
    }
    const col = failure.col ?? 0;
    gridHostRef.current?.selectCell(failure.row, col);
    const frame = requestAnimationFrame(() => {
      const rect = gridHostRef.current?.cellRect(failure.row, col) ?? null;
      const body = resultBodyRef.current?.getBoundingClientRect();
      setEditMark(
        rect === null
          ? null
          : {
              row: failure.row,
              cell: failure.col !== null,
              left: rect.left,
              top: rect.bottom + 2,
              upper: body !== undefined && rect.top < body.top + body.height / 2,
            },
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [state.editFailure, state.result]);
  // The server is back (the banner said it was gone): the connection list,
  // and the tab in front if it failed for that, are read again.
  useEffect(() => {
    if (state.server.epoch === 0) {
      return;
    }
    void store
      .listConns()
      .then(commitConns)
      .catch(() => {});
    const conn = activeConnIdRef.current;
    const tab = currentTab();
    if (conn === null || tab === null || (tab.kind !== "data" && tab.kind !== "query") || !isAppServerDown(tab.error)) {
      return;
    }
    if (tab.kind === "data") {
      runDataWith(conn, tab, dataSpecOf(tab, tab.offset, tab.pageSize));
    } else {
      dismissTabError();
    }
  }, [state.server.epoch]);
  const connRunning = state.status === "running" && state.connId === activeConnId;
  // The tab in front is waiting for its rows: its query is running, or its
  // table (just opened, restored or expired) is about to be read, as the
  // auto-load below does for a Data view with no rows, error or cancel.
  const resultLoading =
    activeTab !== null &&
    ((connRunning && runningTabId === activeTab.id) ||
      (activeTab.kind === "data" &&
        (activeTab.view ?? "data") === "data" &&
        activeTab.source === undefined &&
        activeTab.error === undefined &&
        activeTab.info === undefined));
  // The run spinner belongs to this connection's tabs only; a table still
  // opening (reading its structure first) spins too.
  const spinningTabId =
    runningTabId !== null && tabs !== null && tabs.tabs.some((tab) => tab.id === runningTabId)
      ? runningTabId
      : resultLoading && activeTab !== null
        ? activeTab.id
        : null;
  // On a phone the workbench's panes take turns (PhoneTabs): a tab opens on
  // what it is for, its editor or its rows, and a run shows its result.
  const [phonePane, setPhonePane] = useState<PhonePane>("editor");
  const activeTabId = activeTab?.id ?? null;
  const activeIsQuery = activeTab?.kind === "query";
  const activeIsTyped = isTypedTab(activeTab);
  useEffect(() => {
    setPhonePane(activeIsTyped ? "editor" : "result");
  }, [activeTabId, activeIsTyped]);
  useEffect(() => {
    if (runningTabId !== null && runningTabId === activeTabId) {
      setPhonePane("result");
    }
  }, [runningTabId, activeTabId]);
  const pane: PhonePane = phonePane === "editor" && !activeIsTyped ? "result" : phonePane;
  // A shell or console tab types and answers in the result pane alone.
  const shownPane: PhonePane = pane === "editor" && !activeIsQuery ? "result" : pane;
  const { folded, toggle: toggleFold } = usePhoneFold(
    appRef,
    narrow && !home && !kvConn,
    `${activeConnId}:${activeTabId}:${pane}:${paneView}`,
  );
  useEffect(() => {
    if (!connRunning) {
      showPull(0, "pulling");
    }
  }, [connRunning]);
  // The card's rows read again: its row is found by its key, as an edit may
  // have moved it. Until it is in, the card shows what it had; a row that is
  // gone closes it.
  useEffect(() => {
    if (heldCell !== null && heldCell.result !== state.result) {
      setHeldCell(null);
    }
    if (rowCard === null || (rowCard.tabId === activeTabId && rowCard.result === state.result)) {
      return;
    }
    const { result } = state;
    if (rowCard.tabId !== activeTabId || (result === null && !resultLoading)) {
      setRowCard(null);
      return;
    }
    if (result === null) {
      return;
    }
    const settle = (): void => {
      const row = findRow(result, rowCard.key);
      if (row !== "loading") {
        setRowCard(row === null ? null : { ...rowCard, result, row });
      }
    };
    settle();
    return result.source.onUpdate(settle);
  }, [rowCard, heldCell, state.result, activeTabId, resultLoading]);
  const autoHydratedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!planAvailable && resultView === "plan") {
      setResultView("grid");
    }
  }, [planAvailable, resultView]);

  useEffect(() => {
    if (
      booting ||
      activeConnId === null ||
      activeDataTab === null ||
      activeDataTab.source !== undefined ||
      // Its own open is still reading the structure and will load it.
      openingTabsRef.current.has(activeDataTab.id) ||
      activeDataTab.error !== undefined ||
      (activeDataTab.view ?? "data") !== "data" ||
      connRunning
    ) {
      return;
    }
    const key = `${activeConnId}:${activeDataTab.id}`;
    if (autoHydratedRef.current.has(key)) {
      return;
    }
    const started = runDataWith(
      activeConnId,
      activeDataTab,
      dataSpecOf(activeDataTab, activeDataTab.offset, activeDataTab.pageSize),
    );
    if (started) {
      autoHydratedRef.current.add(key);
    }
  }, [booting, activeConnId, activeDataTab, connRunning]);

  useEffect(() => {
    if (dataView && resultView !== "grid") {
      setResultView("grid");
    }
  }, [dataView, resultView]);

  if (booting) {
    return (
      <div className="app">
        <div className="home surface-main">
          <div className="home-loading">{t("불러오는 중…")}</div>
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="app" ref={appRef}>
      {/* Home is its own welcome page; the bar belongs to the workspace. */}
      {home ? null : narrow ? (
        <PhoneBar
          conns={conns}
          activeId={activeConnId}
          links={links}
          onSwitch={(id) => void enterConn(id)}
          onClose={(id) => void closeConn(id)}
          onNew={() => openNewConnection()}
          onHome={goHome}
          onExpand={kvConn || pane === "list" ? undefined : toggleFold}
          onMore={() => setMoreMenu({ x: 0, y: 0, anchor: document.body })}
        >
          {kvConn ? null : <SafeModeMenu mode={alertMode} onChange={setAlertMode} compact />}
        </PhoneBar>
      ) : (
        <header className="appbar surface-top" {...DRAG_REGION}>
          <BrandLogo onClick={goHome} />
          <ConnSwitcher
            conns={conns}
            activeId={activeConnId}
            connection={state.connection}
            entering={entering}
            links={links}
            activeDetail={
              meta !== null
                ? `${meta.kind}${meta.demo ? ` (${t("데모")})` : ""} · ${documentConn ? t("컬렉션 {count}개", { count: meta.tables.length }) : searchConn ? t("인덱스 {count}개", { count: meta.tables.length }) : kvConn ? `db${kvDb}` : tTableCount(meta.tables.length)}`
                : null
            }
            onSwitch={(id) => void enterConn(id)}
            onClose={(id) => void closeConn(id)}
          />
          <span className="spacer" />
          <UpdatePill />
          <button
            type="button"
            className="icon-button appbar-icon"
            onClick={() => void openConnectionsWindow()}
            title={t("연결 열기")}
          >
            <PlugIcon size={13} />
            <span className="sr-only">{t("연결 열기")}</span>
          </button>
          {caps?.foreign_keys !== false ? (
            <button
              type="button"
              className="icon-button appbar-icon"
              onClick={() => openDiagramTab()}
              title={t("ER 다이어그램")}
            >
              <DiagramIcon size={13} />
              <span className="sr-only">{t("ER 다이어그램")}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="icon-button appbar-icon"
            onClick={() => setSettingsOpen(true)}
            title={withHint(t("설정"), shortcutHint(settings.keymap, "openSettings"))}
          >
            <SettingsIcon size={13} />
            <span className="sr-only">{t("설정")}</span>
          </button>
        </header>
      )}
      <ServerBanner />
      <OidcLoginBanner />
      <UpdateBanner />
      {home ? (
        <HomeScreen
          conns={conns}
          busySaved={busySaved}
          savedOutcome={savedOutcome}
          onOpenConn={(id) => void enterConn(id)}
          onOpenNewWindow={openNewWindow}
          onCloseConn={(id) => void closeConn(id)}
          onOpenFile={() => void openSqliteFile()}
          onNewConnection={openNewConnection}
          onBackupOrRestore={(kind) => void startBackupOrRestore(kind)}
          onOpenDemo={() => void openDemo()}
          onOpenSettings={() => setSettingsOpen(true)}
          paletteHint={shortcutHint(settings.keymap, "palette")}
          settingsHint={shortcutHint(settings.keymap, "openSettings")}
          onConnectSaved={(id) => void connectSavedById(id)}
          onEditConnection={(saved) => openConnectionEditor(saved)}
          savedVersion={savedVersion}
        />
      ) : kvConn && activeConnId !== null ? (
        // A key-value connection's workbench owns the whole area: no tabs,
        // generic sidebar, bottom console or detail column.
        <RedisWorkbench
          key={activeConnId}
          conn={activeConnId}
          connKey={stableKeyOf(activeConnId).replace(/\/\d+$/, "")}
          db={kvDb}
          address={kvAddress}
          readOnly={caps?.edit_by_key === false}
          safeMode={alertMode}
          onSafeMode={setAlertMode}
          notify={notify}
          refreshSeq={docRefreshSeq}
          state={kvState}
          onState={setRedisState}
          onSwitchDb={(db) => void switchToDatabase(String(db))}
          request={kvRequest}
        />
      ) : (
        <>
          <div className="tabbar surface-top">
            {narrow ? null : (
            <button
              type="button"
              className={`icon-button tabbar-side${schemaOpen ? " active" : ""}`}
              onClick={() => setSchemaOpen((value) => !value)}
              title={withHint(schemaOpen ? t("스키마 패널 숨기기") : t("스키마 패널 표시"), shortcutHint(settings.keymap, "toggleSidebar"))}
            >
              <PanelLeftIcon size={13} />
            </button>
            )}
            {tabs !== null ? (
              <TabStrip
                tabs={tabs.tabs}
                activeId={tabs.activeId}
                connId={activeConnId ?? ""}
                runningTabId={spinningTabId}
                progress={
                  stepTask === null ? null : { tabId: stepTask.tabId, value: stepTask.fraction, step: stepTask.label }
                }
                onActivate={activate}
                onClose={closeTabById}
                onRename={renameTabById}
                tableColors={activeKey !== null ? tableColors[activeKey] : undefined}
                closeHint={shortcutHint(settings.keymap, "closeTab")}
                onPin={pinTab}
              />
            ) : null}
            <button
              type="button"
              className="icon-button tabbar-new"
              onClick={createNewTab}
              title={withHint(t("새 탭"), shortcutHint(settings.keymap, "newTab"))}
            >
              <PlusIcon size={12} />
            </button>
            <div className="tabbar-actions">
              {jobsRunning > 0 || jobsSaved > 0 ? (
                <button
                  type="button"
                  className="icon-button tabbar-side tabbar-jobs"
                  title={t("작업 큐 (가져오기·내보내기·덤프)")}
                  onClick={() => setJobsOpen(true)}
                >
                  <JobsIcon size={13} />
                  {jobsRunning > 0 ? <RollingNumber className="toolbar-badge" value={jobsRunning} /> : null}
                </button>
              ) : null}
              {/* An open transaction (BEGIN in the editor, or Run in transaction)
                  shows here until it's committed or rolled back. */}
              {state.tx === "active" ? (
                <div className="tx-slot compact" role="group" aria-label={t("트랜잭션 진행 중")}>
                  <span className="tx-state" title={t("트랜잭션 진행 중")}>
                    <span className="tx-dot" aria-hidden="true" />
                    {t("트랜잭션")}
                  </span>
                  <button
                    type="button"
                    className="primary"
                    disabled={connRunning}
                    onClick={() => void store.commitTx()}
                    title={t("커밋")}
                  >
                    {t("커밋")}
                  </button>
                  <button
                    type="button"
                    disabled={connRunning}
                    onClick={() => void store.rollbackTx()}
                    title={t("롤백")}
                  >
                    {t("롤백")}
                  </button>
                </div>
              ) : null}
              {sqlDialect?.consistencyLevels !== undefined && activeConnId !== null ? (
                <ConsistencyMenu key={activeConnId} conn={activeConnId} levels={sqlDialect.consistencyLevels} />
              ) : null}
              {narrow ? null : (
              <>
              <SafeModeMenu mode={alertMode} onChange={setAlertMode} compact />
              <button
                type="button"
                className={`icon-button tabbar-side${moreMenu !== null ? " active" : ""}`}
                onClick={(event) => {
                  const anchor = event.currentTarget;
                  const rect = anchor.getBoundingClientRect();
                  setMoreMenu(moreMenu !== null ? null : { x: rect.right - 230, y: rect.bottom + 4, anchor });
                }}
                title={t("더 보기: 내보내기·가져오기·백업")}
              >
                <MoreIcon size={13} />
              </button>
              <button
                type="button"
                className={`icon-button tabbar-side${consoleOpen ? " active" : ""}`}
                onClick={() => setConsoleOpen(!consoleOpen)}
                title={withHint(consoleOpen ? t("아래 콘솔 닫기") : t("아래 콘솔 열기"), shortcutHint(settings.keymap, "toggleConsole"))}
              >
                <PanelBottomIcon size={13} />
              </button>
              <button
                type="button"
                className={`icon-button tabbar-side${detailPanelOpen ? " active" : ""}`}
                onClick={toggleDetailPanel}
                title={withHint(detailPanelOpen ? t("행 상세 패널 닫기") : t("행 상세 패널 열기"), shortcutHint(settings.keymap, "toggleDetail"))}
              >
                <PanelIcon size={13} />
              </button>
              </>
              )}
            </div>
          </div>
          {folded === "pinned" ? (
            <button type="button" className="phone-unfold" aria-label={t("숨긴 줄 다시 꺼내기")} onClick={toggleFold}>
              <ChevronDownIcon size={13} />
            </button>
          ) : null}
          {/* The detail column the document and search views portal into. */}
          <DetailSlotContext.Provider value={detailSlot}>
          <div
            className="workbench"
            data-phone-pane={narrow ? shownPane : undefined}
            style={
              {
                ...(sidebarWidth === null ? {} : { "--sidebar-w": `${sidebarWidth}px` }),
                ...(detailWidth === null ? {} : { "--detail-w": `${detailWidth}px` }),
              } as CSSProperties
            }
          >
            {(schemaOpen || (narrow && pane === "list")) && activeConnId !== null ? (
              <>
                <SidebarPanel
                  key={activeConnId}
                  conn={activeConnId}
                  queries={
                    documentConn || searchConn ? (
                      <div className="schema-empty">{t("저장한 쿼리는 SQL 연결에서 씁니다")}</div>
                    ) : (
                      <QueriesPane onOpen={openSavedQuery} onRun={runInNewTab} onInsert={insertIntoEditor} />
                    )
                  }
                  history={(active) => (
                    <HistoryPane
                      conn={activeConnId}
                      version={historyVersion}
                      active={active}
                      openOnClick={narrow}
                      onOpen={(sqlText) => (documentConn ? openMongoshTab(undefined, sqlText) : searchConn ? openSearchConsoleTab(sqlText) : void openQueryTab(sqlText))}
                      onRun={documentConn ? (sqlText) => openMongoshTab(undefined, sqlText) : searchConn ? (sqlText) => openSearchConsoleTab(sqlText) : runInNewTab}
                      onInsert={documentConn ? (sqlText) => openMongoshTab(undefined, sqlText) : searchConn ? (sqlText) => openSearchConsoleTab(sqlText) : insertIntoEditor}
                    />
                  )}
                  items={
                documentConn ? (
                  <DocSidebar
                    conn={activeConnId}
                    refreshKey={docRefreshSeq}
                    active={activeTab?.kind === "collection" ? { db: activeTab.db, coll: activeTab.coll } : null}
                    onOpen={openCollectionTab}
                    onOpenShell={(db, text) => openMongoshTab(db, text)}
                    onAdmin={setDocAdmin}
                    onOpenWatch={(db) => openDocDbTab("watch", db)}
                    onOpenBucket={(db, bucket, newTab) => openDocDbTab("gridfs", db, bucket, newTab)}
                    activeBucket={activeTab?.kind === "gridfs" ? { db: activeTab.db, bucket: activeTab.bucket } : null}
                  />
                ) : searchHost !== null ? (
                  <SearchSidebar
                    host={searchHost}
                    refreshKey={docRefreshSeq}
                    active={activeTab?.kind === "searchIndex" ? { index: activeTab.index, kind: activeTab.target } : null}
                    onOpen={openSearchIndexTab}
                    onOpenConsole={(text) => openSearchConsoleTab(text)}
                    onOpenCluster={openSearchClusterTab}
                    onOpenSecurity={openSearchSecurityTab}
                    onAdmin={setSearchAdmin}
                    onChanged={() => void refreshActiveMeta()}
                  />
                ) : (
                <SchemaSidebar
                  conn={activeConnId}
                  kind={meta?.kind ?? ""}
                  dialect={sqlDialect}
                  refreshKey={schemaKey}
                  pinned={pinnedTables[activeConnId] ?? EMPTY_TABLES}
                  activeTable={
                    activeTab !== null && (activeTab.kind === "data" || activeTab.kind === "structure")
                      ? activeTab.table
                      : null
                  }
                  onOpenData={(table) => openDataTab(table)}
                  onPinData={(table) => openDataTab(table, { pin: true })}
                  onOpenDataNewTab={(table) => openDataTab(table, { newTab: true })}
                  onOpenInEditor={pickTable}
                  onOpenStructure={(table) => openDataTab(table, { view: "structure" })}
                  onOpenOverview={openOverviewTab}
                  onOpenDiagram={narrow || caps?.foreign_keys === false ? undefined : openDiagramTab}
                  onOpenServer={openServerTab}
                  onOpenDefinition={openDefinitionTab}
                  onTogglePin={togglePin}
                  onTableAction={(action, tables) => void tableAction(action, tables)}
                  onExport={openTableExport}
                  onOpenCreateTable={() => setCreateTableOpen(true)}
                  onImport={narrow ? undefined : (format) => openImport(format, null)}
                  onOpenSql={openSqlTab}
                  onOpenUsers={() => setUserMgrOpen(true)}
                  onSwitchDatabase={serverConn ? (x, y) => void openDbMenu(x, y) : undefined}
                  loadTableDetail={(table) => ensureDetail(activeConnId, table)}
                  tableColors={activeKey !== null ? tableColors[activeKey] : undefined}
                  onSetTableColor={(tables, color) =>
                    setTableColors((prev) => withTableColor(prev, stableKeyOf(activeConnId), tables, color))
                  }
                  onResetTableColors={() => setTableColors((prev) => ({ ...prev, [stableKeyOf(activeConnId)]: {} }))}
                />
                )
                  }
                />
                <div
                  className="sidebar-splitter"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t("스키마 패널 너비")}
                  aria-valuemin={SIDEBAR_MIN}
                  aria-valuemax={SIDEBAR_MAX}
                  aria-valuenow={sidebarWidth ?? undefined}
                  tabIndex={0}
                  title={t("끌어서 너비 조절 · 두 번 누르면 원래대로")}
                  onPointerDown={(event) =>
                    dragPanelEdge(
                      event,
                      event.currentTarget.previousElementSibling,
                      1,
                      clampSidebar,
                      setSidebarWidth,
                      saveSidebarWidth,
                      () => setSchemaOpen(false),
                    )
                  }
                  onDoubleClick={() => saveSidebarWidth(null)}
                  onKeyDown={(event) =>
                    keyPanelEdge(event, event.currentTarget.previousElementSibling, 1, clampSidebar, saveSidebarWidth)
                  }
                />
              </>
            ) : null}
            <div className="workbench-stack" ref={stackRef}>
              <div
                className={`workbench-main surface-main${splitSide === "right" ? " right" : ""}`}
                ref={mainRef}
              >
                {activeTab?.kind === "query" ? (
                  <>
                    <div
                      className="editor-pane"
                      style={
                        splitSide === "right"
                          ? editorWidth === null
                            ? undefined
                            : { flexBasis: `${editorWidth}px` }
                          : resultHeight === null
                            ? undefined
                            : { flex: "1 1 0" }
                      }
                    >
                      <SqlEditor
                        ref={editorRef}
                        tabId={tabs !== null ? tabs.activeId : "none"}
                        tabIds={tabIds}
                        initialSql={activeTab.sql}
                        onRun={run}
                        onSqlChange={handleSqlChange}
                        schema={schemaMap}
                        relations={relationList}
                        loadValues={async (table, column) => {
                          if (activeConnId === null) {
                            return null;
                          }
                          const detail = await ensureDetail(activeConnId, table);
                          return detail?.columns.find((entry) => entry.name === column)?.enum_values ?? null;
                        }}
                        favorites={favoriteSnippets}
                        runKey={settings.keymap.run[0]?.replaceAll("+", "-") ?? null}
                        dialect={sqlDialect}
                        aiEdit={
                          aiEditOpen
                            ? { conn: activeConnId, onClose: () => setAiEditTab(null), onOpenSettings: openAiSettings }
                            : null
                        }
                        aiComplete={aiComplete}
                      />
                      {/* What acts on the editor lives with it. */}
                      {narrow && keyboardOpen && !aiEditOpen ? (
                        <PhoneSqlKeys
                          schema={schemaMap}
                          sql={activeTab.sql}
                          dialect={sqlDialect}
                          running={connRunning}
                          onKey={(text, word) => editorRef.current?.typeKey(text, word)}
                          onRun={() => run()}
                          onStop={() => void stopRun()}
                        />
                      ) : (
                      <div className="editor-bar">
                        <button
                          type="button"
                          className="icon-text-button"
                          title={t("에디터의 SQL(선택한 부분)을 쿼리 탭에 저장")}
                          onClick={() => setAddQueryOpen(true)}
                        >
                          <StarIcon size={11} />
                          {t("쿼리에 추가")}
                        </button>
                        <button
                          type="button"
                          className="icon-text-button"
                          title={t("SQL 스니펫")}
                          onClick={(event) => {
                            const rect = event.currentTarget.getBoundingClientRect();
                            setSnippetMenu({ x: rect.right - 220, y: rect.top - 4 });
                          }}
                        >
                          <SnippetIcon size={11} />
                          {t("스니펫")}
                        </button>
                        {aiReady ? (
                          <>
                            <button
                              type="button"
                              className={`icon-text-button ai-editor-button${aiEditOpen ? " active" : ""}`}
                              aria-pressed={aiEditOpen}
                              aria-keyshortcuts={
                                settings.keymap.aiSql[0] === undefined ? undefined : ariaKeyshortcuts(settings.keymap.aiSql[0])
                              }
                              aria-describedby={aiCompleteProblem !== null ? "ai-complete-problem" : undefined}
                              title={withHint(t("AI로 SQL 작성"), shortcutHint(settings.keymap, "aiSql"))}
                              onClick={() => {
                                if (!aiEditOpen) {
                                  setAiEditTab(activeTab.id);
                                } else if (editorRef.current?.aiControl() != null) {
                                  editorRef.current.aiControl()?.close();
                                } else {
                                  setAiEditTab(null);
                                }
                              }}
                            >
                              <SparkleIcon size={11} />
                              AI
                              {aiStatus?.autocomplete === true ? (
                                <span
                                  className={`ai-complete-dot${aiCompleteProblem !== null ? " failed" : ""}`}
                                  aria-hidden="true"
                                />
                              ) : null}
                            </button>
                            {aiCompleteProblem !== null ? (
                              <span
                                id="ai-complete-problem"
                                className="ai-complete-problem"
                                role="status"
                                title={tServer(toAppError(aiCompleteProblem.error).message)}
                              >
                                <AlertIcon size={10} />
                                {aiCompleteOn ? t("자동 완성 실패") : t("자동 완성 멈춤")}
                                <span className="sr-only">: {tServer(toAppError(aiCompleteProblem.error).message)}</span>
                              </span>
                            ) : null}
                          </>
                        ) : null}
                        <span className="spacer" />
                        <EditorActions
                          short={narrow}
                          limit={maxRows}
                          running={connRunning}
                          runHint={shortcutHint(settings.keymap, "run")}
                          runAllHint={shortcutHint(settings.keymap, "runAll")}
                          beautifyHint={formatBinding(BEAUTIFY_KEY)}
                          onLimit={(limit) => setSettings(saveSettings({ maxRows: limit }))}
                          onRun={run}
                          onStop={() => void stopRun()}
                          onFormat={formatCurrent}
                          onExplain={explain}
                        />
                      </div>
                      )}
                    </div>
                    <div
                      className={splitSide === "right" ? "v-splitter" : "h-splitter"}
                      role="separator"
                      aria-orientation={splitSide === "right" ? "vertical" : "horizontal"}
                      onPointerDown={onSplitterDown}
                    />
                  </>
                ) : null}
                <div
                  className="result-pane"
                  ref={resultPaneRef}
                  style={
                    activeTab?.kind === "query" && splitSide === "bottom" && resultHeight !== null
                      ? { flex: `0 1 ${resultHeight}px` }
                      : undefined
                  }
                >
                  {/* Staged edits wait here until applied or dropped. */}
                {pendingSummary !== null && pendingSummary.total > 0 ? (
                  <div className="pending-bar floating" role="status">
                    <span
                      className="pending-count"
                      title={t("수정 {edits} · 추가 {inserts} · 삭제 {deletes}", {
                        edits: pendingSummary.edits,
                        inserts: pendingSummary.inserts,
                        deletes: pendingSummary.deletes,
                      })}
                    >
                      <span className="pending-dot" aria-hidden="true" />
                      <RollingNumber value={t("변경 {count}건", { count: pendingSummary.total })} />
                    </span>
                    <button
                      type="button"
                      className="pending-discard"
                      disabled={applying}
                      onClick={discardChanges}
                      title={t("적용하지 않은 변경사항 버리기")}
                    >
                      {t("버리기")}
                    </button>
                    <button
                      type="button"
                      className="primary pending-apply gauge-host"
                      disabled={applying || connRunning}
                      onClick={() => void applyChanges()}
                      title={withHint(t("변경사항 적용"), shortcutHint(settings.keymap, "applyChanges"))}
                    >
                      <Gauge busy={applying} outcome={state.editFailure !== null ? "error" : "ok"} />
                      <CheckIcon size={12} />
                      {t("변경사항 적용")}
                    </button>
                  </div>
                ) : null}
                  {documentConn && activeConnId !== null ? (
                    activeTab?.kind === "collection" ? (
                      <DocumentWorkbench
                        key={`${activeConnId}:${activeTab.id}`}
                        conn={activeConnId}
                        connKey={stableKeyOf(activeConnId)}
                        db={activeTab.db}
                        coll={activeTab.coll}
                        tabKey={`${activeConnId}:${activeTab.id}`}
                        readOnly={activeTab.isView === true}
                        notify={notify}
                        collections={collectionsOf(activeTab.db)}
                        refreshSeq={docRefreshSeq}
                        safeMode={alertMode}
                        maxTimeMS={settings.queryTimeout > 0 ? settings.queryTimeout * 1000 : undefined}
                        onCollectionsChanged={() => setDocRefreshSeq((value) => value + 1)}
                        onOpenCollection={openCollectionTab}
                        onOpenShell={openMongoshTab}
                        aggDraft={activeTab.agg}
                        onAggDraftChange={(agg) => updateActiveTabs((current) => patchTab(current, activeTab.id, { agg }))}
                        persisted={activeTab.doc}
                        onPersist={(doc) => updateActiveTabs((current) => patchTab(current, activeTab.id, { doc }))}
                      />
                    ) : activeTab?.kind === "mongosh" ? (
                      <ShellTab
                        key={`${activeConnId}:${activeTab.id}`}
                        conn={activeConnId}
                        connKey={stableKeyOf(activeConnId)}
                        db={activeTab.db}
                        tabKey={`${activeConnId}:${activeTab.id}`}
                        text={activeTab.text}
                        onTextChange={(text) => updateActiveTabs((current) => patchTab(current, activeTab.id, { text }))}
                        onDbChange={(db) => updateActiveTabs((current) => patchTab(current, activeTab.id, { db }))}
                        safeMode={alertMode}
                        maxTimeMS={settings.queryTimeout > 0 ? settings.queryTimeout * 1000 : undefined}
                        notify={notify}
                      />
                    ) : activeTab?.kind === "server" ? (
                      <ServerInfoPanel key={`${activeConnId}:${activeTab.id}`} conn={activeConnId} />
                    ) : activeTab?.kind === "perf" ? (
                      <PerfTab
                        key={`${activeConnId}:${activeTab.id}`}
                        conn={activeConnId}
                        tabKey={`${activeConnId}:${activeTab.id}`}
                        db={meta !== null ? documentDbOf(meta) : "test"}
                        safeMode={alertMode}
                        notify={notify}
                      />
                    ) : activeTab?.kind === "watch" ? (
                      <ChangeStreamTab key={`${activeConnId}:${activeTab.id}`} conn={activeConnId} db={activeTab.db} tabKey={`${activeConnId}:${activeTab.id}`} notify={notify} />
                    ) : activeTab?.kind === "gridfs" ? (
                      <GridFsTab key={`${activeConnId}:${activeTab.id}`} conn={activeConnId} db={activeTab.db} bucket={activeTab.bucket} tabKey={`${activeConnId}:${activeTab.id}`} notify={notify} onChanged={() => setDocRefreshSeq((value) => value + 1)} />
                    ) : (
                      <EmptyWorkspace onNewQuery={() => openMongoshTab()} onHome={goHome} />
                    )
                  ) : searchHost !== null && activeConnId !== null ? (
                    activeTab?.kind === "searchIndex" ? (
                      <SearchWorkbench
                        key={`${activeConnId}:${activeTab.id}`}
                        host={searchHost}
                        connKey={stableKeyOf(activeConnId)}
                        index={activeTab.index}
                        kind={activeTab.target}
                        tabKey={`${activeConnId}:${activeTab.id}`}
                        persisted={activeTab.search}
                        onPersist={(search) => updateActiveTabs((current) => patchTab(current, activeTab.id, { search }))}
                        active
                        refreshSeq={docRefreshSeq}
                        onChanged={() => {
                          setDocRefreshSeq((value) => value + 1);
                          void refreshActiveMeta();
                        }}
                        onAdmin={setSearchAdmin}
                      />
                    ) : activeTab?.kind === "searchConsole" ? (
                      <ConsoleTab
                        key={`${activeConnId}:${activeTab.id}`}
                        host={searchHost}
                        connKey={stableKeyOf(activeConnId)}
                        tabKey={`${activeConnId}:${activeTab.id}`}
                        text={activeTab.text}
                        onTextChange={(text) => updateActiveTabs((current) => patchTab(current, activeTab.id, { text }))}
                        active
                      />
                    ) : activeTab?.kind === "searchCluster" ? (
                      <ClusterTab key={`${activeConnId}:${activeTab.id}`} host={searchHost} active onOpenIndex={(name) => openSearchIndexTab(name, "index")} />
                    ) : activeTab?.kind === "searchSecurity" ? (
                      <SecurityTab
                        key={`${activeConnId}:${activeTab.id}`}
                        host={searchHost}
                        section={activeTab.section}
                        onSectionChange={(section) => updateActiveTabs((current) => patchTab(current, activeTab.id, { section }))}
                        refreshSeq={docRefreshSeq}
                      />
                    ) : activeTab?.kind === "server" ? (
                      <ServerInfoPanel key={`${activeConnId}:${activeTab.id}`} conn={activeConnId} />
                    ) : (
                      <EmptyWorkspace onNewQuery={() => openSearchConsoleTab()} onHome={goHome} />
                    )
                  ) : meta !== null && activeEngine?.workbench !== "sql" ? (
                    // An engine this page has no workbench for stops here, never falling back to another's.
                    <div className="empty-workspace" role="alert">
                      <div className="empty-workspace-title">{unsupportedEngine(meta.kind)}</div>
                      <div className="empty-workspace-actions">
                        <button type="button" onClick={goHome}>
                          <HomeIcon size={11} />
                          {t("연결 홈")}
                        </button>
                      </div>
                    </div>
                  ) : activeTab === null ? (
                    <EmptyWorkspace onNewQuery={createNewTab} onHome={goHome} />
                  ) : activeTab.kind === "structure" && activeConnId !== null && sqlDialect !== undefined ? (
                    <StructurePanel
                      key={`${activeConnId}:${activeTab.id}`}
                      conn={activeConnId}
                      dialect={sqlDialect}
                      table={activeTab.table}
                      data={activeTab.data}
                      onRename={sqlDialect?.noTableRename === true ? undefined : (name) => renameTable(activeConnId, activeTab.table, name)}
                      onData={(detail) =>
                        updateActiveTabs((current) => patchTab(current, activeTab.id, { data: detail }))
                      }
                      onChanged={() => {
                        void afterStructureChange(activeConnId, activeTab.table);
                      }}
                    />
                  ) : activeTab?.kind === "overview" && activeConnId !== null && meta !== null ? (
                    <OverviewPanel
                      key={`${activeConnId}:${activeTab.id}`}
                      conn={activeConnId}
                      meta={meta}
                      refreshKey={schemaKey}
                      onOpenData={(table) => openDataTab(table)}
                      onOpenStructure={(table) => openDataTab(table, { view: "structure" })}
                    />
                  ) : activeTab?.kind === "diagram" && activeConnId !== null ? (
                    <ErDiagram
                      key={`${activeConnId}:${activeTab.id}`}
                      conn={activeConnId}
                      refreshKey={schemaKey}
                      storageKey={stableKeyOf(activeConnId)}
                      tabId={activeTab.id}
                      focus={activeTab.focus}
                      focusSeq={activeTab.focusSeq}
                      onOpenData={(table) => openDataTab(table, { pin: true })}
                    />
                  ) : activeTab?.kind === "server" && activeConnId !== null ? (
                    <ServerInfoPanel key={`${activeConnId}:${activeTab.id}`} conn={activeConnId} />
                  ) : activeTab?.kind === "definition" && activeConnId !== null ? (
                    <DefinitionPanel
                      key={`${activeConnId}:${activeTab.id}`}
                      conn={activeConnId}
                      tab={activeTab}
                      onDetail={(definition) =>
                        updateActiveTabs((current) =>
                          patchTab(current, activeTab.id, { definition }),
                        )
                      }
                    />
                  ) : (
                    <>
                      {activeDataTab && activeConnId !== null && (activeDataTab.view ?? "data") === "data" ? (
                        <div className="data-toolbar surface-bars">
                              <DataTabToolbar
                                phone={narrow}
                                tab={activeDataTab}
                                viewTabs={tableViewTabs}
                                total={totalOf(activeConnId, activeDataTab)}
                                refreshHint={shortcutHint(settings.keymap, "refresh")}
                                filterHint={shortcutHint(settings.keymap, "openFilter")}
                                running={connRunning}
                                cursorPaging={caps?.cursor_paging === true}
                                loading={resultLoading}
                                counting={countingTabId === activeDataTab.id}
                                progress={stepTask?.tabId === activeDataTab.id ? stepTask : null}
                                filterOpen={narrow ? (activeDataTab.filter?.rows.some(inEffect) ?? false) : filterVisible}
                                columnsOpen={columnsPickOpen}
                                columnsPicker={
                                  columnsPickOpen && !narrow ? (
                                    <ColumnPicker
                                      columns={columnEntries}
                                      onToggle={toggleColumn}
                                      onMove={moveColumn}
                                      onAll={resetColumns}
                                      onReset={resetColumns}
                                      onClose={() => setColumnsPickOpen(false)}
                                    />
                                  ) : null
                                }
                                onRefresh={() =>
                                  runDataWith(
                                    activeConnId,
                                    activeDataTab,
                                    dataSpecOf(
                                      activeDataTab,
                                      activeDataTab.offset,
                                      activeDataTab.pageSize,
                                    ),
                                  )
                                }
                                onToggleFilter={() => {
                                  if (narrow) {
                                    setPhoneFilter(true);
                                  } else if (filterVisible) {
                                    setFilterOpen((prev) => ({ ...prev, [activeDataTab.id]: false }));
                                  } else {
                                    openFilterBar();
                                  }
                                }}
                                onToggleColumns={() => setColumnsPickOpen((value) => !value)}
                                onInsertRow={insertDefaultRow}
                                onLimit={(limit) =>
                                  runDataWith(
                                    activeConnId,
                                    activeDataTab,
                                    dataSpecOf(activeDataTab, activeDataTab.offset, limit),
                                  )
                                }
                                onOffset={(offset) =>
                                  runDataWith(
                                    activeConnId,
                                    activeDataTab,
                                    dataSpecOf(activeDataTab, offset, activeDataTab.pageSize),
                                  )
                                }
                                onCount={() => void refreshCount(activeConnId, activeDataTab.id)}
                                onPrev={() =>
                                  // On a token-paged table the page before
                                  // starts from a token noted on the way here.
                                  runDataWith(
                                    activeConnId,
                                    activeDataTab,
                                    dataSpecOf(
                                      activeDataTab,
                                      Math.max(0, activeDataTab.offset - activeDataTab.pageSize),
                                      activeDataTab.pageSize,
                                    ),
                                  )
                                }
                                onNext={() => {
                                  const next = activeDataTab.meta?.nextPage;
                                  if (caps?.cursor_paging === true) {
                                    if (next !== undefined) {
                                      const at = activeDataTab.offset + (activeDataTab.meta?.rowCount ?? 0);
                                      runDataWith(activeConnId, activeDataTab, {
                                        ...dataSpecOf(activeDataTab, at, activeDataTab.pageSize),
                                        marks: new Map([[at, next]]),
                                      });
                                    }
                                    return;
                                  }
                                  runDataWith(
                                    activeConnId,
                                    activeDataTab,
                                    dataSpecOf(
                                      activeDataTab,
                                      activeDataTab.offset + activeDataTab.pageSize,
                                      activeDataTab.pageSize,
                                    ),
                                  );
                                }}
                              />
                        </div>
                      ) : null}
                      {activeDataTab &&
                      activeConnId !== null &&
                      sqlDialect !== undefined &&
                      (activeDataTab.view === "structure" || activeDataTab.view === "index") ? (
                        // One panel for both views, so edits made in either stay
                        // put while switching between them.
                        <StructurePanel
                          key={`${activeConnId}:${activeDataTab.id}:schema`}
                          section={activeDataTab.view === "index" ? "indexes" : "columns"}
                          conn={activeConnId}
                          dialect={sqlDialect}
                          table={activeDataTab.table}
                          data={activeDataTab.detail}
                          viewTabs={tableViewTabs}
                          onRename={
                            sqlDialect?.noTableRename === true ? undefined : (name) => renameTable(activeConnId, activeDataTab.table, name)
                          }
                          onSelectRows={(pick) =>
                            pickStructureRows(
                              pick === null ? null : { ...pick, key: `${activeDataTab.id}:${activeDataTab.view}` },
                            )
                          }
                          onPending={() => pinTab(activeDataTab.id)}
                          onData={(detail) =>
                            updateActiveTabs((current) =>
                              patchTab(current, activeDataTab.id, { detail }),
                            )
                          }
                          onChanged={() => {
                            void afterStructureChange(activeConnId, activeDataTab.table);
                          }}
                        />
                      ) : (
                        <>
                      {/* Opens and closes in place; another tab's bar is simply there. */}
                      <Collapse
                        key={activeDataTab?.id}
                        className="filter-bar-slot"
                        open={activeConnId !== null && filterVisible}
                      >
                      {activeDataTab && activeConnId !== null && filterVisible ? (
                        <FilterBar
                          key={activeDataTab.id}
                          columns={dataMeta?.columns ?? EMPTY_TABLES}
                          filter={activeDataTab.filter ?? EMPTY_FILTER}
                          running={connRunning}
                          error={filterError}
                          ops={sqlDialect?.filterOps}
                          logics={sqlDialect?.filterLogics}
                          allowFilteringClause={sqlDialect?.allowFilteringClause}
                          focusRequest={filterFocus?.tab === activeDataTab.id ? filterFocus.seq : null}
                          defaultColumn={filterFocus?.tab === activeDataTab.id ? filterFocus.column : null}
                          onFocusHandled={() => setFilterFocus(null)}
                          onApply={(next) =>
                            runDataWith(activeConnId, activeDataTab, {
                              offset: 0,
                              pageSize: activeDataTab.pageSize,
                              filter: next,
                              sorts: activeDataTab.sorts ?? null,
                            })
                          }
                          onEmptied={() => {
                            setFilterOpen((prev) => ({ ...prev, [activeDataTab.id]: false }));
                            runDataWith(activeConnId, activeDataTab, {
                              offset: 0,
                              pageSize: activeDataTab.pageSize,
                              // The "allow filtering" switch stays as it was.
                              filter:
                                activeDataTab.filter?.allowFiltering === true
                                  ? { ...EMPTY_FILTER, allowFiltering: true }
                                  : null,
                              sorts: activeDataTab.sorts ?? null,
                            });
                          }}
                        />
                      ) : null}
                      </Collapse>
                      {narrow && dataView && activeDataTab !== null && activeConnId !== null ? (
                        <PhoneFilterChips
                          filter={activeDataTab.filter ?? EMPTY_FILTER}
                          onApply={(next) => applyPhoneFilter(activeConnId, activeDataTab, next)}
                        />
                      ) : null}
                      {/* Several statements' results: one segment each, the
                          one shown marked, so it's plain which result this is. */}
                      {!dataView && chipsShown && resultChips !== null ? (
                        <div className="result-sets surface-bars" role="tablist" aria-label={t("쿼리 결과")}>
                          {resultChips.entries.map((entry, index) => {
                            const status =
                              entry.outcome.kind === "ok"
                                ? statementStatus(entry.outcome.result.meta)
                                : entry.outcome.kind === "error"
                                  ? t("오류")
                                  : t("취소됨");
                            return (
                              <button
                                type="button"
                                role="tab"
                                aria-selected={resultChips.active === index}
                                key={entry.label}
                                className={`result-set${resultChips.active === index ? " active" : ""}${entry.outcome.kind === "error" ? " failed" : ""}`}
                                title={(() => {
                                  // A long statement (an INSERT batch) is cut short.
                                  const sql = entry.sql.length > 400 ? `${entry.sql.slice(0, 400)}…` : entry.sql;
                                  return entry.outcome.kind === "error" ? `${sql}\n\n${entry.outcome.error.message}` : sql;
                                })()}
                                onClick={() => showResultChip(index)}
                              >
                                <span className="result-set-name">{entry.label}</span>
                                <span className="result-set-status">{status}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                      {dataView && state.info && state.status !== "running" ? (
                        <div className="data-notice info surface-bars">{tServer(state.info)}</div>
                      ) : null}
                      {peek !== null && state.result !== null && paneView === "grid" ? (
                        <PeekStrip key={state.result.queryId} model={peek} />
                      ) : null}
                      <div className="result-body" ref={resultBodyRef}>
                        <div className={`result-layer grid-layer${paneView === "grid" ? "" : " hidden"}${staleRows ? " stale" : ""}`}>
                          {narrow ? (
                            <div className="phone-pull" ref={pullRef} aria-hidden="true">
                              <RefreshIcon size={12} />
                              <span />
                            </div>
                          ) : null}
                          <GridHost
                            ref={gridHostRef}
                            touch={
                              narrow
                                ? {
                                    onOpen: openRowCard,
                                    onHold: (row, col) =>
                                      state.result === null ? undefined : setHeldCell({ row, col, result: state.result }),
                                    canPull: () => dataView && !connRunning,
                                    onPull: (distance) => showPull(distance, "pulling"),
                                    onPullEnd: endPull,
                                  }
                                : null
                            }
                            result={state.result}
                            awaitingRows={resultLoading}
                            widthsKey={
                              activeDataTab !== null &&
                              state.result !== null &&
                              state.result.meta.sourceTable === activeDataTab.table
                                ? columnWidthsKey(stableKeyOf(state.result.conn), activeDataTab.table)
                                : null
                            }
                            sortColumns={sortIndicators}
                            onHeaderClick={activeDataTab !== null || activeQueryTab !== null ? handleHeaderClick : undefined}
                            onColumnMove={moveGridColumn}
                            onSelectionChange={handleSelectionChange}
                            onCellContextMenu={handleCellContextMenu}
                            onDeleteRows={deleteRows}
                            onPasteRows={pasteRows}
                            onQuickLook={(row) => openRowDetail(row)}
                            onCellQuickLook={(row, col) => openCellQuickLook(row, col)}
                            specs={gridSpecs}
                            fixedKeys={sqlDialect?.fixedKeys === true}
                            onLink={(row, col) => void fkJump(row, col)}
                            themeKey={`${activeThemeId(settings)}:${settings.accent}:${settings.rowAlt}`}
                            peek={peekMarks}
                          />
                          {state.result !== null ? null : resultLoading ? (
                            <LoadingState
                              variant="overlay"
                              label={activeTab?.kind === "data" ? t("불러오는 중…") : t("실행 중…")}
                            >
                              {activeTab?.kind === "data" && connRunning && runningTabId === activeTab.id ? (
                                <button type="button" onClick={() => void stopRun()}>
                                  <StopIcon size={10} />
                                  {t("정지")}
                                </button>
                              ) : null}
                            </LoadingState>
                          ) : activeTab?.kind === "data" ? null : (
                            <div className="grid-empty">
                              {!meta
                                ? t("연결 또는 파일 열기로 시작하세요")
                                : narrow
                                  ? t("쿼리를 실행하면 여기에 결과가 나옵니다")
                                  : t("쿼리를 실행하세요 ({key})", { key: shortcutHint(settings.keymap, "run") })}
                            </div>
                          )}
                        </div>
                        {planAvailable ? (
                          <div
                            className={`result-layer plan-layer${resultView === "plan" ? "" : " hidden"}`}
                          >
                            <ExplainPlanPanel result={state.result!} dialect={sqlDialect} />
                          </div>
                        ) : null}
                        {paneView === "chart" || paneView === "pivot" ? (
                          <div className="result-layer analysis-layer">
                            <AnalysisPane
                              view={paneView}
                              state={analysisTab?.analysis}
                              result={state.result}
                              table={
                                activeDataTab !== null && activeConnId !== null && sqlDialect !== undefined
                                  ? {
                                      conn: activeConnId,
                                      dialect: sqlDialect,
                                      table: activeDataTab.table,
                                      filter: activeDataTab.filter ?? null,
                                      sorts: activeDataTab.sorts ?? null,
                                      pk: activeDataTab.pkColumns ?? activeDataTab.meta?.pk ?? null,
                                      columns: activeDataTab.columns ?? null,
                                    }
                                  : null
                              }
                              awaiting={resultLoading}
                              themeKey={`${activeThemeId(settings)}:${settings.accent}:${settings.rowAlt}`}
                              onChange={(analysis) => {
                                const id = analysisTab?.id;
                                if (id !== undefined) {
                                  updateActiveTabs((current) => patchTab(current, id, { analysis }));
                                }
                              }}
                            />
                          </div>
                        ) : null}
                        {cellQuickLook && state.result && paneView === "grid" ? (
                          <CellInspector
                            source={state.result.source}
                            columns={state.result.meta.columns}
                            row={cellQuickLook.row}
                            col={cellQuickLook.col}
                            anchor={cellQuickLook.anchor}
                            table={activeDataTab ? activeDataTab.table : state.result.meta.sourceTable}
                            loadReference={() => fkReference(cellQuickLook.row, cellQuickLook.col)}
                            onOpenReference={() => {
                              setCellQuickLook(null);
                              void fkJump(cellQuickLook.row, cellQuickLook.col);
                            }}
                            onClose={() => {
                              setCellQuickLook(null);
                              gridHostRef.current?.focus();
                            }}
                          />
                        ) : null}
                        {resultView === "message" && (
                          <div className="message-pane">
                            <StatementMessages
                              entries={statementMessages}
                              errorSpot={(error) => errorSpotsRef.current.get(error)}
                              onRevealError={() => editorRef.current?.revealError()}
                              onFix={{ "refresh-schema": () => void refreshActiveMeta() }}
                            />
                            {/* An error no statement line holds (applying edits, say). */}
                            {state.error !== null &&
                            !statementMessages.some(
                              (entry) => entry.outcome.kind === "error" && entry.outcome.error === state.error,
                            ) ? (
                              <ErrorNotice
                                error={state.error}
                                context="data"
                                onFix={{ "refresh-schema": () => void refreshActiveMeta() }}
                                onClose={dismissTabError}
                              />
                            ) : null}
                            {messageNotes.map((note) => (
                              <div className="message-info" key={note}>
                                {tServer(note)}
                              </div>
                            ))}
                            {narrow && activeConnId !== null ? (
                              // The console, which has no pane of its own there.
                              <ConsolePanel conn={activeConnId} height={null} />
                            ) : statementMessages.length === 0 && state.error === null && messageNotes.length === 0 ? (
                              <div className="message-empty">{t("메시지가 없습니다")}</div>
                            ) : null}
                          </div>
                        )}
                        {/* Over the rows, not above them: the grid keeps its place. */}
                        {gridError !== null ? (
                          <div className={`grid-error-banner${editMark?.upper && paneView === "grid" ? " below" : ""}`}>
                            <ErrorNotice
                              error={gridError}
                              context="data"
                              variant="banner"
                              onRetry={
                                activeTab?.kind === "data" || (activeTab?.kind === "query" && activeTab.errorFrom === "apply")
                                  ? () => {
                                      const tab = currentTab();
                                      const conn = activeConnIdRef.current;
                                      if (tab?.kind === "data" && tab.errorFrom !== "apply" && conn !== null) {
                                        runDataWith(conn, tab, dataSpecOf(tab, tab.offset, tab.pageSize));
                                      } else {
                                        void applyChanges();
                                      }
                                    }
                                  : undefined
                              }
                              onFix={{ "refresh-schema": () => void refreshActiveMeta() }}
                              onClose={dismissTabError}
                            />
                          </div>
                        ) : null}
                        {editMark !== null && paneView === "grid" ? (
                          <div className="grid-edit-error" style={{ left: editMark.left, top: editMark.top }}>
                            {editMark.cell ? t("이 칸을 저장하지 못했습니다") : t("이 행을 저장하지 못했습니다")}
                          </div>
                        ) : null}
                        {/* Rows already shown stay while new ones load; the
                            empty case has the loading state in the middle. */}
                        {connRunning &&
                        state.result !== null &&
                        (runningTabId === null || runningTabId === activeTab?.id) ? (
                          <div className="result-loading gauge-host" role="status">
                            <Gauge busy />
                            {activeTab?.kind === "data" && runningTabId === activeTab.id
                              ? t("불러오는 중…")
                              : t("실행 중…")}
                            {activeTab?.kind === "data" && runningTabId === activeTab.id ? (
                              <button type="button" onClick={() => void stopRun()} title={t("정지")}>
                                {t("정지")}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      {/* Under the result, as the Data view's footer is (CSS order). */}
                      {activeQueryTab !== null ? (
                        <ResultBar
                          phone={narrow}
                          view={paneView}
                          planAvailable={planAvailable}
                          shown={shownResult}
                          running={connRunning && runningTabId === activeQueryTab.id}
                          canExport={state.result !== null && state.result.meta.columns.length > 0}
                          peek={settings.peek}
                          onPeek={(on) => setSettings(saveSettings({ peek: on }))}
                          onView={(view) => {
                            if (view === "grid" || view === "chart" || view === "pivot") {
                              setAnalysisView(view);
                              setResultView("grid");
                            } else {
                              setResultView(view);
                            }
                          }}
                          onExport={openExport}
                        />
                      ) : null}
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
              {consoleOpen && !narrow && activeConnId !== null ? (
                <>
                  <div
                    className="console-splitter"
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={t("콘솔 높이")}
                    onPointerDown={onConsoleSplitterDown}
                    onDoubleClick={() => saveConsoleHeight(CONSOLE_DEFAULT)}
                  />
                  <ConsolePanel conn={activeConnId} height={consoleHeight} />
                </>
              ) : null}
            </div>
            {detailPanelOpen && !narrow ? (
              <>
                <div
                  className="detail-splitter"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t("행 상세 패널 너비")}
                  tabIndex={0}
                  title={t("끌어서 너비 조절 · 두 번 누르면 원래대로")}
                  onPointerDown={(event) =>
                    dragPanelEdge(
                      event,
                      event.currentTarget.nextElementSibling,
                      -1,
                      clampDetail,
                      setDetailWidth,
                      saveDetailWidth,
                      () => setDetailPanelOpen(false),
                    )
                  }
                  onDoubleClick={() => saveDetailWidth(null)}
                  onKeyDown={(event) =>
                    keyPanelEdge(event, event.currentTarget.nextElementSibling, -1, clampDetail, saveDetailWidth)
                  }
                />
                {documentConn || searchConn ? (
                  // A document or search tab's views portal their selection
                  // here; the other tabs of those connections have none.
                  activeTab !== null && Object.hasOwn(DOC_PANEL_TABS, activeTab.kind) ? (
                    <aside key="slot" ref={docSlotRef} className="row-detail mg-detail surface-right" aria-label={t("행 상세")} />
                  ) : (
                    <aside key="none" ref={detailMotion} className="row-detail mg-detail surface-right" aria-label={t("행 상세")}>
                      <div className="panel-empty mg-detail-empty">{t("이 탭에는 보여 줄 상세 정보가 없습니다")}</div>
                    </aside>
                  )
                ) : (
                  <RowDetailPanel
                    source={structureRows?.source ?? detailResult?.source ?? null}
                    columns={structureRows?.source.columns ?? detailResult?.meta.columns ?? EMPTY_TABLES}
                    rows={structureRows?.rows ?? detailRows}
                    specs={structureRows === null ? gridSpecs : null}
                    tableRows={structureRows === null}
                    table={detailTable}
                    detail={panelDetail}
                    detailLoading={rowDetailLoading}
                    exactRows={caps?.exact_count === true}
                    onOpenReference={(row, col) => void fkJump(row, col)}
                  />
                )}
              </>
            ) : null}
          </div>
          {narrow && !keyboardOpen ? <PhoneTabs pane={pane} onPane={showPhonePane} /> : null}
          </DetailSlotContext.Provider>
        </>
      )}
      <div className="flash-toast" role="status">
        {flash}
      </div>
      <ExportDock onOpenJobs={() => setJobsOpen(true)} />
      <ErrorToasts onFix={{ "refresh-schema": () => void refreshActiveMeta() }} />
      {menu !== null && menu.result === state.result ? (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu)} onClose={() => setMenu(null)} />
      ) : null}
      {createTableOpen && activeConnId !== null && meta !== null && sqlDialect !== undefined ? (
        <CreateTableModal
          conn={activeConnId}
          dialect={sqlDialect}
          meta={meta}
          onClose={() => setCreateTableOpen(false)}
          onCreated={(table) => {
            setCreateTableOpen(false);
            forgetTableDetails();
            setMetaNonce((value) => value + 1);
            void refreshActiveMeta();
            openDataTab(table);
          }}
        />
      ) : null}
      {discardPrompt !== null ? (
        <DiscardModal
          applyHint={shortcutHint(settings.keymap, "applyChanges")}
          onCancel={() => setDiscardPrompt(null)}
          onDiscard={() => {
            setDiscardPrompt(null);
            for (const source of discardPrompt.sources) {
              source.discardPending();
            }
            discardPrompt.proceed();
          }}
        />
      ) : null}
      {addQueryOpen ? (
        <PromptModal
          title={t("쿼리에 추가")}
          label={t("이름")}
          placeholder={t("쿼리 이름")}
          confirmLabel={t("저장")}
          onSubmit={addEditorToQueries}
          onClose={() => setAddQueryOpen(false)}
        />
      ) : null}
      {userMgrOpen && activeConnId !== null && meta !== null ? (
        <UserManagerModal
          conn={activeConnId}
          meta={meta}
          onClose={() => setUserMgrOpen(false)}
        />
      ) : null}
      {dbMenu !== null ? (
        <ContextMenu
          x={dbMenu.x}
          y={dbMenu.y}
          items={[
            ...dbMenu.databases.map((database) => ({
              label: database === currentDatabase() ? `✓ ${database}` : database,
              onSelect: () => {
                void switchToDatabase(database);
              },
            })),
            {
              label: t("데이터베이스 만들기…"),
              separatorBefore: true,
              onSelect: () => {
                void createDatabase();
              },
            },
            {
              // The database in use can't be dropped from its own session.
              label: t("데이터베이스 삭제"),
              danger: true,
              submenu: dbMenu.databases.map((database) => ({
                label: database,
                danger: true,
                disabled: database === currentDatabase(),
                onSelect: () => {
                  void dropDatabase(database);
                },
              })),
            },
            {
              label: t("백업 (SQL 덤프)…"),
              separatorBefore: true,
              onSelect: () => {
                setDbMenu(null);
                setDumpTab("backup");
              },
            },
            {
              label: t("복원 (SQL 실행)…"),
              onSelect: () => {
                setDbMenu(null);
                setDumpTab("restore");
              },
            },
          ]}
          onClose={() => setDbMenu(null)}
        />
      ) : null}
      {rowCard !== null && rowCard.tabId === activeTabId ? (
        <PhoneRowCard
          title={activeDataTab?.table ?? rowCard.result.meta.sourceTable ?? t("행 상세")}
          source={rowCard.result.source}
          columns={rowCard.result.meta.columns}
          row={rowCard.row}
          offset={activeDataTab?.offset ?? 0}
          total={
            (activeDataTab !== null && activeConnId !== null ? totalOf(activeConnId, activeDataTab)?.rows : undefined) ??
            (activeDataTab?.offset ?? 0) + rowCard.result.source.rowCount
          }
          specs={gridSpecs}
          types={new Map((resultDetail?.columns ?? []).map((column) => [column.name.toLowerCase(), column.decl_type]))}
          canEdit={(col) => rowCard.result === state.result && canEditOnPhone(rowCard.result, rowCard.row, col)}
          linked={new Set(resultDetail?.foreign_keys.flatMap((entry) => entry.columns) ?? [])}
          onOpenReference={(col) => {
            setRowCard(null);
            void fkJump(rowCard.row, col);
          }}
          onStep={openRowCard}
          onSave={(col, value) => savePhoneEdit(rowCard.row, col, value)}
          onNotify={notify}
          onClose={() => setRowCard(null)}
        />
      ) : null}
      {phoneReview !== null ? (
        <PhoneReview
          sql={phoneReview.sql}
          onRun={() => phoneReview.answer(true)}
          onClose={() => phoneReview.answer(false)}
        />
      ) : null}
      {heldCell !== null && heldCell.result === state.result ? (
        <PhoneMenu
          title={heldCell.result.meta.columns[heldCell.col]}
          lead={
            <div className="phone-lead-value mono">
              {cellToString(heldCell.result.source.cell(heldCell.row, heldCell.col)) ?? "NULL"}
            </div>
          }
          items={heldItems(heldCell)}
          onClose={() => setHeldCell(null)}
        />
      ) : null}
      {narrow && phoneFilter && activeDataTab !== null && activeConnId !== null ? (
        <PhoneFilterSheet
          columns={dataMeta?.columns ?? EMPTY_TABLES}
          filter={activeDataTab.filter ?? EMPTY_FILTER}
          ops={sqlDialect?.filterOps}
          allowFilteringClause={sqlDialect?.allowFilteringClause}
          onApply={(next) => applyPhoneFilter(activeConnId, activeDataTab, next)}
          onClose={() => setPhoneFilter(false)}
        />
      ) : null}
      {narrow && columnsPickOpen ? (
        <PhoneSheet title={t("보일 열 고르기")} onClose={() => setColumnsPickOpen(false)}>
          <ColumnPicker
            columns={columnEntries}
            onToggle={toggleColumn}
            onMove={moveColumn}
            onAll={resetColumns}
            onReset={resetColumns}
            onClose={() => setColumnsPickOpen(false)}
          />
        </PhoneSheet>
      ) : null}
      {moreMenu !== null && narrow && !documentConn && !searchConn ? (
        <PhoneMenu title={t("더 보기")} items={phoneMoreItems()} onClose={() => setMoreMenu(null)} />
      ) : moreMenu !== null ? (
        <ContextMenu
          x={moreMenu.x}
          y={moreMenu.y}
          anchor={moreMenu.anchor}
          title={t("더 보기")}
          items={(searchConn ? [
            { label: t("새 콘솔 탭"), onSelect: () => openSearchConsoleTab() },
            { label: t("서버 정보"), onSelect: openServerTab },
            { label: t("클러스터"), onSelect: openSearchClusterTab },
            { label: t("보안 (사용자·역할·API 키)"), onSelect: openSearchSecurityTab },
            { label: t("인덱스 만들기…"), separatorBefore: true, onSelect: () => setSearchAdmin({ kind: "create" }) },
            { label: t("파일에서 가져오기…"), onSelect: () => setSearchAdmin({ kind: "import", index: activeTab?.kind === "searchIndex" ? activeTab.index : null }) },
            ...(activeTab?.kind === "searchIndex"
              ? [{ label: t("내보내기 (NDJSON·JSON·CSV)…"), onSelect: () => setSearchAdmin({ kind: "export", index: activeTab.index }) }]
              : []),
          ] : documentConn ? [
            { label: t("새 mongosh 탭"), onSelect: () => openMongoshTab() },
            { label: t("서버 정보"), onSelect: openServerTab },
            { label: t("성능"), onSelect: () => openSingleTab("perf") },
            { label: t("데이터베이스 만들기…"), separatorBefore: true, onSelect: () => setDocAdmin({ kind: "createDatabase" }) },
            ...(activeTab?.kind === "collection"
              ? [
                  { label: t("가져오기 (JSON·CSV)…"), disabled: activeTab.isView === true, onSelect: () => setDocAdmin({ kind: "import", db: activeTab.db, coll: activeTab.coll }) },
                  { label: t("내보내기 (JSON·CSV)…"), onSelect: () => setDocAdmin({ kind: "export", db: activeTab.db, coll: activeTab.coll }) },
                ]
              : []),
          ] : [
            {
              label: t("결과 내보내기…"),
              disabled: state.result === null,
              onSelect: openExport,
            },
            {
              label: t("테이블 내보내기…"),
              disabled: meta === null,
              onSelect: () => openTableExport(activeDataTab !== null ? [activeDataTab.table] : []),
            },
            {
              label: t("가져오기"),
              disabled: meta === null,
              submenu: [
                { label: t("CSV에서…"), onSelect: () => openImport("csv", activeDataTab?.table ?? null) },
                { label: t("JSON에서…"), onSelect: () => openImport("json", activeDataTab?.table ?? null) },
                { label: t("SQL 덤프에서…"), onSelect: () => openImport("sql", null) },
              ],
            },
            {
              label: t("백업 (SQL 덤프)…"),
              separatorBefore: true,
              disabled: meta === null,
              onSelect: () => setDumpTab("backup"),
            },
            {
              label: t("복원 (SQL 실행)…"),
              disabled: meta === null,
              onSelect: () => setDumpTab("restore"),
            },
          ]).concat(
            narrow ? [{ label: t("설정"), separatorBefore: true, onSelect: () => setSettingsOpen(true) }] : [],
          )}
          onClose={() => setMoreMenu(null)}
        />
      ) : null}
      {docAdmin !== null && documentConn && activeConnId !== null ? (
        <DocAdminDialogs key={activeConnId} conn={activeConnId} request={docAdmin} safeMode={alertMode} notify={notify} onEffect={applyDocAdminEffect} onClose={() => setDocAdmin(null)} />
      ) : null}
      {searchAdmin !== null && searchHost !== null ? (
        <SearchAdminDialogs key={searchHost.conn} host={searchHost} request={searchAdmin} onEffect={applySearchAdminEffect} onClose={() => setSearchAdmin(null)} />
      ) : null}
      {searchConfirm.pending !== null ? <SearchConfirmModal request={searchConfirm.pending.request} onResult={searchConfirm.pending.resolve} /> : null}
      {snippetMenu !== null ? (
        <ContextMenu
          x={snippetMenu.x}
          y={snippetMenu.y}
          items={snippetItems()}
          onClose={() => setSnippetMenu(null)}
        />
      ) : null}
      {paletteOpen ? (
        <CommandPalette
          actions={paletteActions()}
          sources={paletteSources()}
          onClose={() => setPaletteOpen(false)}
        />
      ) : null}
      {state.filePickOpening ? (
        <div className="file-pick-pending gauge-host" role="status">
          <Gauge busy />
          {t("파일 선택 창을 여는 중…")}
        </div>
      ) : null}
      {fsOpen && (
        <FsModal
          onClose={() => setFsOpen(false)}
          onOpenDb={(path) => {
            setFsOpen(false);
            if (path === null) {
              void openDemo();
            } else {
              void openPathFile(path);
            }
          }}
        />
      )}
      {connectOpen && (
        <ConnectModal
          key={
            connectEditing?.saved.id ??
            `new:${newConnOptions?.driver ?? ""}:${newConnOptions?.group ?? ""}:${newConnOptions?.url ?? ""}`
          }
          editing={connectEditing?.saved ?? null}
          initialDriver={newConnOptions?.driver ?? null}
          initialGroup={newConnOptions?.group ?? null}
          initialUrl={newConnOptions?.url ?? null}
          notice={connectEditing?.notice ?? null}
          missingSecret={connectEditing?.missingSecret ?? null}
          openConnId={
            connectEditing !== null
              ? (conns.find((conn) => conn.saved_id === connectEditing.saved.id)?.id ?? null)
              : null
          }
          onClose={() => {
            // Closed without connecting: a pending backup/restore is dropped.
            pendingDumpRef.current = null;
            closeConnectionDialog();
          }}
          onSaved={() => setSavedVersion((value) => value + 1)}
          onSwitch={(connId) => {
            if (pendingDumpRef.current !== null) {
              pendingDumpRef.current = { ...pendingDumpRef.current, target: { connId } };
            }
            closeConnectionDialog();
            void enterConn(connId);
          }}
          onConnected={(live) => {
            // Connected from the dialog (e.g. after typing a password): the dump waits for this one.
            if (pendingDumpRef.current !== null) {
              pendingDumpRef.current = { ...pendingDumpRef.current, target: { connId: live.conn } };
            }
            closeConnectionDialog();
            void afterOpen(live);
          }}
        />
      )}
      {openPicker !== null && (
        <ConnectionPickerModal
          title={t("연결 열기")}
          conns={conns}
          saved={openPicker}
          onPick={pickToOpen}
          onNew={() => {
            setOpenPicker(null);
            openNewConnection();
          }}
          onClose={() => setOpenPicker(null)}
        />
      )}
      {driverPick !== null && (
        <DriverPickerModal
          onPick={(kind) => {
            const group = driverPick.group;
            setDriverPick(null);
            openNewConnection({ driver: kind, group });
          }}
          onClose={() => setDriverPick(null)}
        />
      )}
      {dumpPicker !== null && (
        <ConnectionPickerModal
          title={dumpPicker.kind === "backup" ? t("백업할 연결 선택") : t("복원할 연결 선택")}
          conns={conns}
          saved={dumpPicker.saved}
          onPick={(target) => void pickForDump(target)}
          onClose={() => setDumpPicker(null)}
        />
      )}
      {exportTarget !== null && meta !== null && sqlDialect !== undefined && (
        <ExportModal
          target={exportTarget}
          meta={meta}
          dialect={sqlDialect}
          onClose={() => setExportTarget(null)}
          onRefreshSchema={() => void refreshActiveMeta()}
        />
      )}
      {importTarget !== null && activeConnId !== null && meta !== null && sqlDialect !== undefined && (
        <ImportModal
          conn={activeConnId}
          dialect={sqlDialect}
          kind={meta.kind}
          format={importTarget.format}
          tables={meta.tables}
          table={importTarget.table}
          onImported={(table) => {
            // Row counts, and a new table in the list; an open tab on the
            // table shows what came in (the import may finish in the background).
            const conn = activeConnId;
            forgetTableDetails();
            setMetaNonce((value) => value + 1);
            void refreshActiveMeta();
            const ws = workspacesRef.current[conn];
            const tab = ws !== undefined ? activeTabOf(ws.tabs) : null;
            if (tab !== null && tab.kind === "data" && tab.table === table) {
              runDataWith(conn, tab, dataSpecOf(tab, 0, tab.pageSize));
            }
          }}
          onClose={() => setImportTarget(null)}
        />
      )}
      {dumpTab !== null && activeConnId !== null && meta !== null && sqlDialect !== undefined && (
        <DumpModal
          conn={activeConnId}
          meta={meta}
          dialect={sqlDialect}
          initialTab={dumpTab}
          onClose={() => setDumpTab(null)}
          onRestored={() => {
            forgetTableDetails();
            setMetaNonce((value) => value + 1);
            void refreshActiveMeta();
          }}
        />
      )}
      {jobsOpen && <JobsModal onClose={() => setJobsOpen(false)} />}
      {paramPrompt !== null && (
        <ParamModal
          params={paramPrompt.params}
          initial={loadParamValues()}
          onSubmit={runWithParams}
          onClose={() => setParamPrompt(null)}
        />
      )}
      {reviewPrompt !== null && (
        <ReviewModal
          mode={alertMode}
          items={reviewPrompt.items}
          offerTx={state.tx !== "active" && caps?.transactions !== "none"}
          onRun={runReviewed}
          onClose={() => setReviewPrompt(null)}
        />
      )}
      {activityOpen && <ActivityModal onClose={() => setActivityOpen(false)} />}
      {metricsOpen && activeConnId !== null && (
        <MetricsModal conn={activeConnId} onClose={() => setMetricsOpen(false)} />
      )}
      {settingsOpen && (
        <SettingsSheet
          settings={settings}
          page={settingsPage}
          onChange={(patch) => setSettings(saveSettings(patch))}
          onLock={() => {
            setSettingsOpen(false);
            setSettingsPage(undefined);
            setLocked(true);
          }}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsPage(undefined);
          }}
        />
      )}
      <ConfirmDialogHost />
      <BinaryCellDialogHost />
      <ChatGptWelcomeHost />
    </div>
    {locked ? <LockScreen onUnlock={() => setLocked(false)} /> : null}
    {launchIntro ? <LaunchIntro onDone={() => setLaunchIntro(false)} /> : null}
    <HoverTooltip />
    </>
  );
}
