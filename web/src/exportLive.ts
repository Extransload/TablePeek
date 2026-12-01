import { formatBytes } from "./format";
import { t, uiLocale } from "./i18n";
import type { ApiRequestError, ExportPlan, ExportProgress } from "./store";

// A server export as the page follows it: what the server last reported,
// with speeds measured over the last few seconds and the time left.
export interface ExportLive {
  path: string;
  file: string;
  state: ExportProgress["state"];
  item: string | null;
  // 0-based: the item being written (the items done, while running).
  itemIndex: number;
  items: number;
  // Rows (documents, hits) written across all items so far.
  rows: number;
  // The items' estimates added up, from table statistics; null when one has none.
  expected: number | null;
  // A raw file (a key's value, a GridFS file) has no rows to count.
  countsRows: boolean;
  // The current item has started but no row has come yet: the database is
  // still preparing its first rows.
  waiting: boolean;
  // The server's clock (`elapsedMs`) when that wait began.
  waitingSince: number | null;
  elapsedMs: number;
  // On disk so far (compressed, with Gzip).
  bytes: number;
  rowsPerSec: number | null;
  bytesPerSec: number | null;
  // Approximate: from the estimate and the current speed.
  etaMs: number | null;
  error: ApiRequestError | null;
  // Before the server has it: the page reads each item's structure (the
  // columns, the CREATE TABLE) to plan the file, one item at a time.
  preparing: { done: number; total: number; item: string | null } | null;
  // How long that took, on the page's clock: part of the export's time.
  preparedMs: number;
}

// One look at a running export, on the server's clock.
export interface ExportSample {
  at: number;
  rows: number;
  bytes: number;
}

export interface ExportRates {
  rowsPerSec: number | null;
  bytesPerSec: number | null;
  // How much time the samples behind the speeds cover.
  spanMs: number;
}

// How far back speeds are measured: long enough to even out batches that
// arrive in lumps, short enough to follow a table that writes slower.
export const RATE_WINDOW_MS = 5000;
// Speeds need this much behind them to mean anything.
const RATE_MIN_SPAN_MS = 1000;
// And this much before they're steady enough to say how long is left.
const ETA_MIN_SPAN_MS = 3000;
// A bar stays short of full until the export ends: the estimate comes from
// table statistics, so rows can pass it while more are still coming.
const RUNNING_CAP = 0.99;
// How long the database may prepare an item's first rows before the page
// says so; shorter waits (every item has one) would only flicker.
export const WAIT_NOTICE_MS = 1000;

// An export the page is still planning: shown at once, before the server
// has anything to report.
export function preparingExport(path: string, file: string, total: number, countsRows: boolean): ExportLive {
  return {
    path,
    file,
    state: "running",
    item: null,
    itemIndex: 0,
    items: total,
    rows: 0,
    expected: null,
    countsRows,
    waiting: false,
    waitingSince: null,
    elapsedMs: 0,
    bytes: 0,
    rowsPerSec: null,
    bytesPerSec: null,
    etaMs: null,
    error: null,
    preparing: { done: 0, total, item: null },
    preparedMs: 0,
  };
}

// The server has the export from here; `preparedMs` is how long planning took.
export function initialExport(path: string, file: string, plan: ExportPlan, preparedMs = 0): ExportLive {
  const estimates = plan.items.map((item) => item.expected_rows);
  return {
    path,
    file,
    state: "running",
    item: plan.items[0]?.name ?? null,
    itemIndex: 0,
    items: plan.items.length,
    rows: 0,
    expected: estimates.some((rows) => rows === null) ? null : estimates.reduce<number>((sum, rows) => sum + (rows ?? 0), 0),
    countsRows: plan.format !== "raw",
    waiting: true,
    waitingSince: 0,
    elapsedMs: 0,
    bytes: 0,
    rowsPerSec: null,
    bytesPerSec: null,
    etaMs: null,
    error: null,
    preparing: null,
    preparedMs,
  };
}

// The samples within the window before the newest one, then it.
export function addSample(samples: readonly ExportSample[], sample: ExportSample): ExportSample[] {
  const kept = samples.filter((entry) => entry.at < sample.at && entry.at >= sample.at - RATE_WINDOW_MS);
  kept.push(sample);
  return kept;
}

export function ratesOf(samples: readonly ExportSample[]): ExportRates {
  const first = samples[0];
  const last = samples[samples.length - 1];
  const spanMs = first === undefined || last === undefined ? 0 : last.at - first.at;
  if (first === undefined || last === undefined || spanMs < RATE_MIN_SPAN_MS) {
    return { rowsPerSec: null, bytesPerSec: null, spanMs };
  }
  const seconds = spanMs / 1000;
  return {
    rowsPerSec: (last.rows - first.rows) / seconds,
    bytesPerSec: (last.bytes - first.bytes) / seconds,
    spanMs,
  };
}

// Time left at the current speed: none without an estimate, before the
// speed is steady, while nothing moves, or once rows pass the estimate
// (it was off, so how much is left isn't known).
export function etaOf(rows: number, expected: number | null, rates: ExportRates): number | null {
  if (
    expected === null ||
    rows >= expected ||
    rates.rowsPerSec === null ||
    rates.rowsPerSec <= 0 ||
    rates.spanMs < ETA_MIN_SPAN_MS
  ) {
    return null;
  }
  return ((expected - rows) / rates.rowsPerSec) * 1000;
}

// How full the bar of a running export is; null for one that can't say
// (no estimate, or no row yet while the database prepares the first ones).
export function exportFraction(live: Pick<ExportLive, "rows" | "expected" | "waiting" | "preparing">): number | null {
  if (live.preparing !== null) {
    return live.preparing.total > 0 ? Math.min(RUNNING_CAP, live.preparing.done / live.preparing.total) : null;
  }
  if (live.expected === null || live.expected <= 0 || (live.waiting && live.rows === 0)) {
    return null;
  }
  return Math.min(RUNNING_CAP, live.rows / live.expected);
}

export function advanceExport(live: ExportLive, progress: ExportProgress, samples: readonly ExportSample[]): ExportLive {
  const rates = ratesOf(samples);
  const sameWait = live.waiting && live.itemIndex === progress.item_index;
  return {
    ...live,
    path: progress.path,
    state: progress.state,
    // Done, the server names no item: the last one stays.
    item: progress.item ?? live.item,
    itemIndex: progress.item_index,
    items: progress.items,
    rows: progress.rows_total,
    expected: progress.expected_total,
    waiting: progress.waiting,
    waitingSince: progress.waiting ? (sameWait ? live.waitingSince : progress.elapsed_ms) : null,
    elapsedMs: progress.elapsed_ms,
    bytes: progress.bytes,
    rowsPerSec: rates.rowsPerSec,
    bytesPerSec: rates.bytesPerSec,
    etaMs: etaOf(progress.rows_total, progress.expected_total, rates),
    error: progress.error,
  };
}

// How long the database has been preparing the current item's first rows.
export function waitedMs(live: ExportLive): number {
  return live.waiting && live.waitingSince !== null ? Math.max(0, live.elapsedMs - live.waitingSince) : 0;
}

// Whole seconds, minutes and hours: "7분 36초".
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) {
    return t("{seconds}초", { seconds });
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) {
    return rest === 0 ? t("{minutes}분", { minutes }) : t("{minutes}분 {seconds}초", { minutes, seconds: rest });
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes === 0 ? t("{hours}시간", { hours }) : t("{hours}시간 {minutes}분", { hours, minutes: restMinutes });
}

// Coarse, as the estimate is: "약 3분 남음", seconds in fives under a minute.
export function formatEta(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  let time: string;
  if (seconds < 60) {
    time = t("{seconds}초", { seconds: Math.ceil(seconds / 5) * 5 });
  } else if (seconds < 3600) {
    time = t("{minutes}분", { minutes: Math.round(seconds / 60) });
  } else {
    time = formatDuration(Math.round(seconds / 60) * 60_000);
  }
  return t("약 {time} 남음", { time });
}

export function formatRows(rows: number): string {
  return t("{count}행", { count: rows.toLocaleString(uiLocale()) });
}

// The figures of an export, joined with " · " on screen: rows, size, speed
// and time left while it runs; rows, size and how long it took once done.
export function exportFigures(live: ExportLive, running: boolean): string[] {
  if (live.preparing !== null) {
    return [];
  }
  const figures = [...(live.countsRows ? [formatRows(live.rows)] : []), formatBytes(live.bytes) ?? ""];
  if (!running) {
    return [...figures, formatDuration(live.elapsedMs + live.preparedMs)];
  }
  return [
    ...figures,
    ...(live.bytesPerSec !== null ? [`${formatBytes(live.bytesPerSec)}/s`] : []),
    ...(live.etaMs !== null ? [formatEta(live.etaMs)] : []),
  ];
}

// "항목 3/42 · users" for an export of several items; null for one.
export function exportItemLine(live: ExportLive): string | null {
  if (live.preparing !== null) {
    const { done, total, item } = live.preparing;
    // Every structure read: the page is only handing the plan over.
    if (done >= total) {
      return t("준비 중…");
    }
    // "구조 읽는 중 23/103 · users": 23 read, users the last of them.
    const step = t("구조 읽는 중 {index}/{count}", {
      index: done.toLocaleString(uiLocale()),
      count: total.toLocaleString(uiLocale()),
    });
    return item === null ? step : `${step} · ${item}`;
  }
  if (live.items <= 1) {
    return null;
  }
  const index = Math.min(live.itemIndex + 1, live.items);
  const position = t("항목 {index}/{count}", {
    index: index.toLocaleString(uiLocale()),
    count: live.items.toLocaleString(uiLocale()),
  });
  return live.item === null ? position : `${position} · ${live.item}`;
}
