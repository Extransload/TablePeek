import { addActivity } from "./activity";
import type { ExportLive } from "./exportLive";
import { t } from "./i18n";

export type JobStatus = "running" | "done" | "error" | "cancelled";

export interface Job {
  id: string;
  label: string;
  detail: string;
  total: number;
  done: number;
  status: JobStatus;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
  // The job watches its handle's signal, so the queue can offer to stop it.
  cancellable: boolean;
  // What `done` and `total` count: steps, or bytes (a restore reading its file).
  unit: "steps" | "bytes";
  // The file the job wrote, once done (an export): the queue offers to show it.
  file?: string;
  // A server export's live progress (path, rows, size, speeds): the export
  // dock and the queue show it in place of `detail`.
  export?: ExportLive;
}

export interface JobHandle {
  readonly id: string;
  // Aborted once the job is stopped; the work checks it between steps.
  readonly signal: AbortSignal;
  update(done: number, detail?: string, total?: number): void;
  // Past the point a stop could undo (an import's COMMIT): the queue stops
  // offering it, and a stop asked for now is ignored.
  setCancellable(cancellable: boolean): void;
  setExport(live: ExportLive): void;
  // What a stop also does, once the work knows (the server's id of an
  // export that was still being planned when the job began).
  setCancelHook(hook: () => void): void;
  finish(file?: string): void;
  fail(message: string): void;
}

export interface JobOptions {
  cancellable?: boolean;
  // Called on a stop: the work's statement in flight can be interrupted
  // rather than waited for (a chunk stuck on a row lock).
  onCancel?: () => void;
  unit?: Job["unit"];
  export?: ExportLive;
}

type Listener = (jobs: Job[]) => void;

let jobSeq = 0;
let jobs: Job[] = [];
const listeners = new Set<Listener>();
const controllers = new Map<string, AbortController>();
const cancelHooks = new Map<string, () => void>();

function emit(): void {
  const snapshot = jobs.slice();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function subscribeJobs(listener: Listener): () => void {
  listeners.add(listener);
  listener(jobs.slice());
  return () => {
    listeners.delete(listener);
  };
}

export function jobsSnapshot(): Job[] {
  return jobs.slice();
}

// Only a running job changes: a stopped one ignores the work's last reports.
function patchRunning(id: string, patch: (job: Job) => Job): boolean {
  const job = jobs.find((entry) => entry.id === id);
  if (job === undefined || job.status !== "running") {
    return false;
  }
  jobs = jobs.map((entry) => (entry.id === id ? patch(entry) : entry));
  return true;
}

export function startJob(label: string, detail: string, total: number, options: JobOptions = {}): JobHandle {
  jobSeq += 1;
  const id = `job-${jobSeq}`;
  const controller = new AbortController();
  controllers.set(id, controller);
  if (options.onCancel !== undefined) {
    cancelHooks.set(id, options.onCancel);
  }
  const job: Job = {
    id,
    label,
    detail,
    total,
    done: 0,
    status: "running",
    error: null,
    startedAt: Date.now(),
    finishedAt: null,
    cancellable: options.cancellable ?? false,
    unit: options.unit ?? "steps",
    ...(options.export === undefined ? {} : { export: options.export }),
  };
  jobs = [job, ...jobs];
  emit();
  return {
    id,
    signal: controller.signal,
    update(done, nextDetail, nextTotal) {
      if (
        patchRunning(id, (entry) => ({
          ...entry,
          done,
          detail: nextDetail ?? entry.detail,
          total: nextTotal ?? entry.total,
        }))
      ) {
        emit();
      }
    },
    setCancellable(cancellable) {
      if (patchRunning(id, (entry) => ({ ...entry, cancellable }))) {
        emit();
      }
    },
    setCancelHook(hook) {
      if (controllers.has(id)) {
        cancelHooks.set(id, hook);
      }
    },
    setExport(live) {
      if (patchRunning(id, (entry) => ({ ...entry, export: live }))) {
        emit();
      }
    },
    finish(file) {
      controllers.delete(id);
      cancelHooks.delete(id);
      if (
        patchRunning(id, (entry) => ({
          ...entry,
          done: entry.total,
          status: "done",
          finishedAt: Date.now(),
          ...(file === undefined ? {} : { file }),
        }))
      ) {
        addActivity("job", job.label, job.detail);
        emit();
      }
    },
    fail(message) {
      controllers.delete(id);
      cancelHooks.delete(id);
      if (
        patchRunning(id, (entry) => ({ ...entry, status: "error", error: message, finishedAt: Date.now() }))
      ) {
        addActivity("job", t("{label} 실패", { label: job.label }), message);
        emit();
      }
    },
  };
}

export function cancelJob(id: string): void {
  if (jobs.find((entry) => entry.id === id)?.cancellable !== true) {
    return;
  }
  const controller = controllers.get(id);
  controllers.delete(id);
  if (patchRunning(id, (entry) => ({ ...entry, status: "cancelled", finishedAt: Date.now() }))) {
    const job = jobs.find((entry) => entry.id === id);
    if (job !== undefined) {
      addActivity("job", t("{label} 중지", { label: job.label }), job.detail);
    }
    emit();
  }
  controller?.abort();
  const onCancel = cancelHooks.get(id);
  cancelHooks.delete(id);
  onCancel?.();
}

export function clearFinishedJobs(): void {
  jobs = jobs.filter((job) => job.status === "running");
  emit();
}
