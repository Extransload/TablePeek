import { useEffect, useState } from "react";
import { formatBytes } from "../format";
import { t, uiLocale } from "../i18n";
import { startJob, type JobHandle } from "../jobs";
import * as uiState from "../persist";
import { ApiRequestError, store, type ExportItemSource, type ExportPlan } from "../store";
import { confirmDialog } from "./ConfirmDialog";
import { notifyError } from "./ErrorNotice";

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
// a binary cell), written by the server where the user picks, as a job in
// the queue. Resolves to the job's id, or null when cancelled.
export async function saveSourceAs(conn: string, name: string, source: ExportItemSource, label: string): Promise<string | null> {
  const path = await askSavePath(name);
  if (path === null) {
    return null;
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

// Hands the server an export to write and follows it in the jobs queue,
// which keeps showing it after the window that started it closes. Resolves
// to the job's id, or null when the user would not replace an existing file.
export async function startServerExport(conn: string, plan: ExportPlan, label: string): Promise<string | null> {
  let started: { id: string; path: string };
  try {
    started = await store.startExport(conn, confirmedByDialog.has(plan.path) ? { ...plan, overwrite: true } : plan);
  } catch (err) {
    if (!isFileExists(err) || !(await confirmOverwrite(plan.path))) {
      if (isFileExists(err)) {
        return null;
      }
      throw err;
    }
    started = await store.startExport(conn, { ...plan, overwrite: true });
  }
  rememberFolder(started.path);
  const { id, path } = started;
  const expected = plan.items.reduce((sum, item) => sum + Math.max(0, item.expected_rows ?? 0), 0);
  const job = startJob(label, splitPath(path).file, expected, {
    cancellable: true,
    onCancel: () => void store.stopExport(conn, id).catch(() => undefined),
  });
  void followExport(conn, id, job);
  return job.id;
}

// Polls the export until it ends, reporting it on the job. Runs on its own,
// not in a component, so it outlives the window.
async function followExport(conn: string, id: string, job: JobHandle): Promise<void> {
  const startedAt = Date.now();
  // Rows of the items already written; `rows` counts the current one's.
  let before = 0;
  let itemsDone = 0;
  let lastRows = 0;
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
        notifyError(message);
      }
      return;
    }
    if (progress.state === "done") {
      job.finish(progress.path);
      store.setInfo(t("내보내기를 마쳤습니다: {file}", { file: progress.path }));
      return;
    }
    if (progress.state === "failed") {
      const message = progress.error?.message || t("내보내기에 실패했습니다");
      job.fail(message);
      notifyError(progress.error ?? message, { context: "export" });
      return;
    }
    if (progress.state === "stopped") {
      job.fail(t("내보내기를 중지했습니다"));
      return;
    }
    if (progress.items_done > itemsDone) {
      before += lastRows;
      itemsDone = progress.items_done;
    }
    lastRows = progress.rows;
    const rows = before + progress.rows;
    const seconds = (Date.now() - startedAt) / 1000;
    const parts = [
      ...(progress.item !== null ? [progress.item] : []),
      ...(progress.rows > 0 ? [t("{count}행", { count: progress.rows.toLocaleString(uiLocale()) })] : []),
      formatBytes(progress.bytes) ?? "",
      ...(seconds >= 1 && rows > 0 ? [t("{count}행/초", { count: Math.round(rows / seconds).toLocaleString(uiLocale()) })] : []),
    ];
    job.update(rows, parts.join(" · "));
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
  return saved.path;
}
