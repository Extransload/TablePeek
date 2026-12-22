import { useEffect, useState } from "react";
import {
  addSample,
  advanceExport,
  formatDuration,
  initialExport,
  preparingExport,
  type ExportLive,
  type ExportSample,
} from "../exportLive";
import { formatBytes } from "../format";
import { t } from "../i18n";
import { cancelJob, startJob, type JobHandle } from "../jobs";
import * as uiState from "../persist";
import { ApiRequestError, store, type ExportItemSource, type ExportPlan } from "../store";
import { confirmDialog } from "./ConfirmDialog";

// The folder the last export went to; the next one starts there.
const LAST_DIR_KEY = "tablepeek.export.lastDir";
// How often a running export is asked how far it has got.
const POLL_MS = 500;
// Polls in a row that may fail before the job is reported lost (about 10 s).
const POLL_MISSES = 20;

// Windows paths use backslashes; everything else, slashes.
function separatorOf(path: string): string {
  return path.includes("\\") && !path.includes("/") ? "\\" : "/";
}

export function joinPath(folder: string, file: string): string {
  const separator = separatorOf(folder);
  return folder.endsWith(separator) ? `${folder}${file}` : `${folder}${separator}${file}`;
}

// A path split into its folder and file name.
function splitPath(path: string): { folder: string; file: string } {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (at < 0) {
    return { folder: "", file: path };
  }
  // The root keeps its separator ("/", "C:\").
  return { folder: at === 0 || path[at - 1] === ":" ? path.slice(0, at + 1) : path.slice(0, at), file: path.slice(at + 1) };
}

// The folder exports start in: the last one used, else the Downloads folder
// (null until the server says where that is).
export function useSaveFolder(): [string | null, (folder: string) => void] {
  const [folder, setFolder] = useState<string | null>(() => uiState.getItem(LAST_DIR_KEY));
  useEffect(() => {
    if (folder !== null) {
      return;
    }
    let live = true;
    store
      .downloadsDir()
      .then((path) => {
        if (live) {
          setFolder((prev) => prev ?? path);
        }
      })
      .catch(() => {
        if (live) {
          setFolder((prev) => prev ?? "~");
        }
      });
    return () => {
      live = false;
    };
  }, [folder]);
  return [folder, setFolder];
}

interface SaveLocationProps {
  folder: string | null;
  // The file name without `extension`.
  name: string;
  // Follows the format and compression: ".csv", ".sql.gz", ".zip".
  extension: string;
  disabled: boolean;
  onFolder(folder: string): void;
  onName(name: string): void;
}

// The "저장 위치" row: the whole path the file goes to, its name to edit and
// the system's save dialog to pick another place. Where the system has no
// such dialog the whole path is edited as text.
export function SaveLocation({ folder, name, extension, disabled, onFolder, onName }: SaveLocationProps) {
  const [typed, setTyped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = folder === null ? null : joinPath(folder, `${name}${extension}`);

  // Takes a whole path: its folder, and its file name less the extension.
  function takePath(path: string): void {
    const { folder: nextFolder, file } = splitPath(path);
    onFolder(nextFolder);
    onName(file.toLowerCase().endsWith(extension.toLowerCase()) ? file.slice(0, file.length - extension.length) : file);
  }

  async function pick(): Promise<void> {
    setError(null);
    try {
      const path = await store.pickSavePath({
        title: t("저장 위치 선택"),
        dir: folder,
        name: `${name}${extension}`,
        extensions: [extension.slice(extension.lastIndexOf(".") + 1)],
      });
      if (path !== null) {
        // The system's dialog has already asked about replacing a file there.
        confirmedByDialog.add(path);
        takePath(path);
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "native_picker_unavailable") {
        setTyped(true);
      } else {
        setError(err instanceof Error ? err.message : t("저장 위치를 고르지 못했습니다"));
      }
    }
  }

  return (
    <div className="export-save-location">
      <label className="field">
        <span>{t("저장 위치")}</span>
        {typed ? (
          <input
            className="mono"
            value={full ?? ""}
            disabled={disabled}
            spellCheck={false}
            onChange={(event) => takePath(event.target.value)}
          />
        ) : (
          <div className="export-file-name">
            <span className="dim mono export-file-folder" title={full ?? ""}>
              {folder === null ? t("불러오는 중…") : joinPath(folder, "")}
            </span>
            <input value={name} disabled={disabled} spellCheck={false} onChange={(event) => onName(event.target.value)} />
            <span className="export-file-ext mono">{extension}</span>
            <button type="button" disabled={disabled || folder === null} onClick={() => void pick()}>
              {t("변경…")}
            </button>
          </div>
        )}
      </label>
      {error !== null ? <p className="helper">{error}</p> : null}
    </div>
  );
}

// Asks before a file already there is replaced.
function confirmOverwrite(path: string): Promise<boolean> {
  return confirmDialog({
    title: t("파일 덮어쓰기"),
    message: `${t("이미 있는 파일입니다. 덮어쓸까요?")}\n${path}`,
    confirmLabel: t("덮어쓰기"),
    danger: true,
  });
}

function isFileExists(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "file_exists";
}

// Remembers the folder a file was saved to, for the next export.
function rememberFolder(path: string): void {
  const { folder } = splitPath(path);
  if (folder !== "") {
    uiState.setItem(LAST_DIR_KEY, folder);
  }
}

// Paths the system's save dialog handed back: it has asked about replacing
// a file already there, so the page doesn't ask again.
const confirmedByDialog = new Set<string>();

// Asks where `name` goes with the system's save dialog, starting in the
// last folder used: the path, or null when cancelled. Where the system has
// no such dialog the file goes to that folder under its name, and the job
// queue or the notice says where.
export async function askSavePath(name: string, title = t("저장 위치 선택")): Promise<string | null> {
  // The last folder used, else Downloads.
  const folder = uiState.getItem(LAST_DIR_KEY) ?? (await store.downloadsDir().catch(() => "~"));
  const dot = name.lastIndexOf(".");
  try {
    const path = await store.pickSavePath({ title, dir: folder, name, extensions: dot > 0 ? [name.slice(dot + 1)] : [] });
    if (path !== null) {
      confirmedByDialog.add(path);
    }
    return path;
  } catch (err) {
    if (err instanceof ApiRequestError && err.code === "native_picker_unavailable") {
      return joinPath(folder, name);
    }
    throw err;
  }
}

// A file the page made (a schema, a connections file), saved where the user
// picks. Resolves to the path written, or null when cancelled.
export async function saveBlobAs(name: string, blob: Blob): Promise<string | null> {
  const path = await askSavePath(name);
  if (path === null) {
    return null;
  }
  const saved = await savePageFile(path, blob);
  if (saved !== null) {
    store.setInfo(t("저장했습니다: {file}", { file: saved }));
  }
  return saved;
}

// A file the server reads from the database (a key's value, a GridFS file,
// a binary cell), written by the server where the user picks, followed in
// the export dock. Resolves to whether it started (false when cancelled).
export async function saveSourceAs(conn: string, name: string, source: ExportItemSource, label: string): Promise<boolean> {
  const path = await askSavePath(name);
  if (path === null) {
    return false;
  }
  return startServerExport(
    conn,
    {
      path,
      overwrite: false,
      format: "raw",
      gzip: false,
      csv: RAW_CSV,
      native: null,
      head: "",
      tail: "",
      items: [
        {
          name,
          entry: name,
          before: "",
          after: "",
          select: null,
          native: false,
          target: "",
          columns: [],
          single_row: false,
          expected_rows: null,
          own_session: false,
          source,
        },
      ],
    },
    label,
  );
}

// CSV options a raw file doesn't use, as the plan carries them.
export const RAW_CSV: ExportPlan["csv"] = {
  header: true,
  bom: false,
  delimiter: ",",
  quote: '"',
  line_break: "\r\n",
  decimal: ".",
  null_as_empty: true,
  line_break_as_space: false,
};

// An export that shows in the dock from the moment it is asked for, while
// the page still plans it (reads each table's structure), then follows the
// server's progress once `start` hands it over.
export interface PendingExport {
  // Aborted when the user stops it during planning.
  readonly signal: AbortSignal;
  // Planning step `done` of `total`, on `item`.
  prepare(done: number, total: number, item: string | null): void;
  // Hands the plan to the server: false when the user would not replace an
  // existing file or stopped it meanwhile.
  start(conn: string, plan: ExportPlan): Promise<boolean>;
  // Planning failed: the dock shows why.
  fail(error: unknown): void;
}

export function beginServerExport(label: string, path: string, items: number, countsRows = true): PendingExport {
  const file = splitPath(path).file;
  const began = Date.now();
  let live = preparingExport(path, file, items, countsRows);
  const job = startJob(label, file, 0, { cancellable: true, export: live });
  return {
    signal: job.signal,
    prepare(done, total, item) {
      live = { ...live, items: total, preparing: { done, total, item }, preparedMs: Date.now() - began };
      job.setExport(live);
    },
    async start(conn, plan) {
      if (job.signal.aborted) {
        return false;
      }
      live = { ...live, preparing: { done: items, total: items, item: null }, preparedMs: Date.now() - began };
      job.setExport(live);
      let started: { id: string; path: string };
      try {
        started = await store.startExport(conn, confirmedByDialog.has(plan.path) ? { ...plan, overwrite: true } : plan);
      } catch (err) {
        if (!isFileExists(err)) {
          throw err;
        }
        if (!(await confirmOverwrite(plan.path))) {
          cancelJob(job.id);
          return false;
        }
        started = await store.startExport(conn, { ...plan, overwrite: true });
      }
      const stop = () => void store.stopExport(conn, started.id).catch(() => undefined);
      if (job.signal.aborted) {
        // Stopped while the server was taking it.
        stop();
        return false;
      }
      job.setCancelHook(stop);
      rememberFolder(started.path);
      live = initialExport(started.path, splitPath(started.path).file, plan, Date.now() - began);
      job.setExport(live);
      void followExport(conn, started.id, job, live);
      return true;
    },
    fail(error) {
      if (job.signal.aborted) {
        return;
      }
      const message = error instanceof Error && error.message ? error.message : t("내보내기에 실패했습니다");
      job.fail(message);
      announceEnd(live, message);
    },
  };
}

// An export planned already (a single source, a document query): the dock
// shows it from here. Resolves to whether the server took it.
export async function startServerExport(conn: string, plan: ExportPlan, label: string): Promise<boolean> {
  const pending = beginServerExport(label, plan.path, plan.items.length, plan.format !== "raw");
  try {
    return await pending.start(conn, plan);
  } catch (err) {
    pending.fail(err);
    return false;
  }
}

// Tells the system an export ended, when the user may not be looking at the
// window: it can take long enough for them to have gone elsewhere.
function announceEnd(live: ExportLive, error: string | null): void {
  if (!document.hidden && document.hasFocus()) {
    return;
  }
  const title = error === null ? t("내보내기 완료") : t("내보내기 실패");
  const body =
    error === null
      ? [live.file, formatBytes(live.bytes) ?? "", formatDuration(live.elapsedMs + live.preparedMs)]
      : [live.file, error];
  void store.notify(title, body.join(" · ")).catch(() => undefined);
}

// Polls the export until it ends, keeping its live progress on the job. Runs
// on its own, not in a component, so it outlives the window.
async function followExport(conn: string, id: string, job: JobHandle, start: ExportLive): Promise<void> {
  let live = start;
  let samples: ExportSample[] = [];
  // Polls failing one after another; a few in a row (the server busy, a
  // moment without network) don't end the job, which goes on writing.
  let misses = 0;
  for (;;) {
    await new Promise((resolve) => window.setTimeout(resolve, POLL_MS));
    if (job.signal.aborted) {
      return;
    }
    let progress;
    try {
      progress = await store.exportProgress(conn, id);
      misses = 0;
    } catch (err) {
      misses += 1;
      if (misses < POLL_MISSES) {
        continue;
      }
      if (!job.signal.aborted) {
        const message = err instanceof Error ? err.message : t("내보내기에 실패했습니다");
        job.fail(message);
        announceEnd(live, message);
      }
      return;
    }
    samples = addSample(samples, { at: progress.elapsed_ms, rows: progress.rows_total, bytes: progress.bytes });
    live = advanceExport(live, progress, samples);
    job.setExport(live);
    if (progress.state === "done") {
      job.finish(progress.path);
      announceEnd(live, null);
      return;
    }
    if (progress.state === "failed") {
      const message = progress.error?.message || t("내보내기에 실패했습니다");
      job.fail(message);
      announceEnd(live, message);
      return;
    }
    if (progress.state === "stopped") {
      job.fail(t("내보내기를 중지했습니다"));
      return;
    }
  }
}

// Saves a file the page made, asking before one already there is replaced.
// Resolves to the path written, or null when the user would not replace it.
export async function savePageFile(path: string, blob: Blob): Promise<string | null> {
  let saved: { path: string };
  try {
    saved = await store.saveFile(path, blob, confirmedByDialog.has(path));
  } catch (err) {
    if (!isFileExists(err)) {
      throw err;
    }
    if (!(await confirmOverwrite(path))) {
      return null;
    }
    saved = await store.saveFile(path, blob, true);
  }
  rememberFolder(saved.path);
  // In the Android app the file is where no other app can open it, so it is
  // offered to one right away.
  window.TablePeekAndroid?.share(saved.path);
  return saved.path;
}
