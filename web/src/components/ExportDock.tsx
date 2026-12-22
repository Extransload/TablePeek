import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  exportFigures,
  exportFraction,
  exportItemLine,
  formatDuration,
  formatRows,
  waitedMs,
  WAIT_NOTICE_MS,
  type ExportLive,
} from "../exportLive";
import { formatBytes } from "../format";
import { t, uiLocale } from "../i18n";
import { cancelJob, subscribeJobs, type Job } from "../jobs";
import { store } from "../store";
import { confirmDialog } from "./ConfirmDialog";
import { ErrorNotice, notifyError } from "./ErrorNotice";
import { AlertIcon, CheckIcon, ChevronDownIcon, CloseIcon, StopIcon } from "./icons";
import { Spinner } from "./Spinner";

// Cards shown at once; the rest are a click away in the job queue.
const DOCK_LIMIT = 3;

// What the system's file manager is called where the page runs.
const revealLabel = /Mac/.test(navigator.platform) ? "Finder에서 보기" : "폴더에서 보기";

// The way to a finished export: shown in the file manager, or in the Android
// app, whose own folder no other app sees, handed to one.
export function FileButton({ path }: { path: string }) {
  if (window.TablePeekAndroid === undefined) {
    return (
      <button type="button" className="link-button" onClick={() => void store.revealFile(path)}>
        {t(revealLabel)}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="link-button"
      onClick={() => {
        if (window.TablePeekAndroid?.share(path) !== true) {
          notifyError(t("공유하지 못했습니다"));
        }
      }}
    >
      {t("공유…")}
    </button>
  );
}

type ExportJob = Job & { export: ExportLive };

function isExport(job: Job): job is ExportJob {
  return job.export !== undefined;
}

// The bar of an export: filled as far as the estimate allows (never full
// before the end), sliding while there's nothing to measure against.
function ExportBar({ job }: { job: ExportJob }) {
  const running = job.status === "running";
  const fraction = job.status === "done" ? 1 : exportFraction(job.export);
  const indeterminate = running && fraction === null;
  const ended = job.status === "error" ? " error" : job.status === "cancelled" ? " cancelled" : "";
  return (
    <div
      className={`job-bar${indeterminate ? " indeterminate" : running && job.export.waiting ? " waiting" : ""}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fraction === null ? undefined : Math.floor(fraction * 100)}
    >
      <div
        className={`job-bar-fill${ended}`}
        style={indeterminate ? undefined : { width: `${(fraction ?? 1) * 100}%` }}
      />
    </div>
  );
}

// An export's progress, in its dock card and in the job queue: the item it's
// on, the bar, rows · size · speed · time left (rows · size · time taken once
// done), and a note while the database prepares an item's first rows.
export function ExportLines({ job }: { job: Job }) {
  if (!isExport(job)) {
    return null;
  }
  const live = job.export;
  const running = job.status === "running";
  const item = running ? exportItemLine(live) : null;
  const waited = running ? waitedMs(live) : 0;
  const estimate =
    running && live.expected !== null
      ? t("예상 {count}행: 테이블 통계로 어림한 값이라 실제와 다를 수 있습니다", {
          count: live.expected.toLocaleString(uiLocale()),
        })
      : undefined;
  return (
    <>
      {item !== null ? (
        <div className="export-line dim" title={item}>
          {item}
        </div>
      ) : null}
      <ExportBar job={job} />
      {running || job.status === "done" ? (
        <div className="export-line export-figures" title={estimate}>
          {exportFigures(live, running).join(" · ")}
        </div>
      ) : null}
      {waited >= WAIT_NOTICE_MS ? (
        <div className="export-line export-wait">
          {t("데이터베이스가 첫 행을 준비하는 중… {time}", { time: formatDuration(waited) })}
        </div>
      ) : null}
    </>
  );
}

// Stopping drops the part file, so it is asked first.
async function confirmStop(job: ExportJob): Promise<void> {
  const stop = await confirmDialog({
    title: t("내보내기 중지"),
    message: t("{file}에 지금까지 쓴 내용은 지워집니다.", { file: job.export.file }),
    confirmLabel: t("중지"),
    danger: true,
  });
  if (stop) {
    cancelJob(job.id);
  }
}

interface ExportCardProps {
  job: ExportJob;
  collapsed: boolean;
  onCollapse(collapsed: boolean): void;
  onDismiss(): void;
}

function ExportCard({ job, collapsed, onCollapse, onDismiss }: ExportCardProps) {
  const live = job.export;
  const running = job.status === "running";
  if (running && collapsed) {
    const fraction = exportFraction(live);
    return (
      <div className="export-card running collapsed" role="group" aria-label={live.file}>
        <span className="export-card-name" title={live.path}>
          {live.file}
        </span>
        <ExportBar job={job} />
        <span className="export-card-figure">
          {fraction !== null
            ? `${Math.floor(fraction * 100)}%`
            : live.countsRows
              ? formatRows(live.rows)
              : (formatBytes(live.bytes) ?? "")}
        </span>
        {live.bytesPerSec !== null ? (
          <span className="export-card-figure dim">{`${formatBytes(live.bytesPerSec)}/s`}</span>
        ) : null}
        <button
          type="button"
          className="icon-button export-card-button export-expand"
          title={t("펼치기")}
          aria-label={t("펼치기")}
          onClick={() => onCollapse(false)}
        >
          <ChevronDownIcon size={12} />
        </button>
      </div>
    );
  }
  return (
    <div className={`export-card ${job.status}`} role="group" aria-label={live.file}>
      <div className="export-card-head">
        <span className="export-card-state" aria-hidden="true">
          {running ? (
            <Spinner size={11} />
          ) : job.status === "done" ? (
            <CheckIcon size={12} />
          ) : job.status === "cancelled" ? (
            <StopIcon size={10} />
          ) : (
            <AlertIcon size={12} />
          )}
        </span>
        <span className="export-card-name" title={live.path}>
          {live.file}
        </span>
        {running ? (
          <>
            <span className="export-card-time dim" title={t("경과 시간")}>
              {formatDuration(live.elapsedMs + live.preparedMs)}
            </span>
            <button
              type="button"
              className="icon-button export-card-button"
              title={t("접기")}
              aria-label={t("접기")}
              onClick={() => onCollapse(true)}
            >
              <ChevronDownIcon size={12} />
            </button>
            {job.cancellable ? (
              <button
                type="button"
                className="icon-button export-card-button"
                title={t("중지")}
                aria-label={t("중지")}
                onClick={() => void confirmStop(job)}
              >
                <StopIcon size={10} />
              </button>
            ) : null}
          </>
        ) : (
          <button
            type="button"
            className="icon-button export-card-button"
            title={t("닫기")}
            aria-label={t("닫기")}
            onClick={onDismiss}
          >
            <CloseIcon size={12} />
          </button>
        )}
      </div>
      <ExportLines job={job} />
      {job.status === "done" ? (
        <div className="export-card-actions">
          <FileButton path={job.file ?? live.path} />
        </div>
      ) : null}
      {job.status === "error" ? (
        <ErrorNotice error={live.error ?? job.error ?? t("내보내기에 실패했습니다")} context="export" variant="compact" />
      ) : null}
      {job.status === "cancelled" ? (
        <div className="export-line dim">{t("내보내기를 중지했습니다. 쓰던 파일은 지웠습니다.")}</div>
      ) : null}
    </div>
  );
}

function toggled(set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (on) {
    next.add(id);
  } else {
    next.delete(id);
  }
  return next;
}

// Server exports at the bottom right, from the moment one starts (its window
// closes then) until it ends, and after that until dismissed.
export function ExportDock({ onOpenJobs }: { onOpenJobs(): void }) {
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const dockRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeJobs((list) => setJobs(list.filter(isExport))), []);

  // Error toasts, at the same corner, stack above the dock rather than over it.
  useLayoutEffect(() => {
    const dock = dockRef.current;
    if (dock === null) {
      return;
    }
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      const height = dock.offsetHeight;
      root.style.setProperty("--export-dock-space", `${height > 0 ? height + 8 : 0}px`);
    });
    observer.observe(dock);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--export-dock-space");
    };
  }, []);

  // Running ones first; newest first within each, as the queue lists them.
  const shown = jobs.filter((job) => !dismissed.has(job.id));
  const ordered = [...shown.filter((job) => job.status === "running"), ...shown.filter((job) => job.status !== "running")];
  const visible = ordered.slice(0, DOCK_LIMIT);
  const more = ordered.length - visible.length;

  return (
    <div className="export-dock" ref={dockRef} role="region" aria-label={t("내보내기")}>
      {more > 0 ? (
        <button type="button" className="export-dock-more" onClick={onOpenJobs}>
          {t("+{count}개 더 보기", { count: more })}
        </button>
      ) : null}
      {visible.map((job) => (
        <ExportCard
          key={job.id}
          job={job}
          collapsed={collapsed.has(job.id)}
          onCollapse={(on) => setCollapsed((set) => toggled(set, job.id, on))}
          onDismiss={() => setDismissed((set) => toggled(set, job.id, true))}
        />
      ))}
    </div>
  );
}
