//! Exports the server writes straight to a file on disk (`/api/export*`).
//! The page plans the file: its path, the format and its options, and per
//! item (a table, a result) the read whose rows go in, the text around them
//! (an SQL file's comments and CREATE TABLE, written in the engine's own SQL
//! from the structure the page already reads) and how its columns are
//! written. The server reads every row of each read once, as the database
//! sends them (no paging, no row limit, no query time limit), and a thread
//! of the job's own formats them (export_file) into `<file>.part`, which
//! becomes the file only once all of it is on disk: a failure or a stop
//! removes it, so a file under its final name is always whole.
//!
//! A job runs on its own, apart from the request that started it: the page
//! polls its progress and may stop it. An item marked `own_session` (a
//! table, a data tab) is read on a connection the job makes for itself, so
//! the page keeps working on its session meanwhile. Other reads (a query the
//! user wrote may lean on the page's session: a temporary table, a variable)
//! and every read of a file or the demo run on the page's session as a
//! job's statement, the way a restore's do.
//!
//! Also here: a file the page made itself saved to a path (`/api/fs/save`),
//! a file shown in the system's file manager (`/api/fs/reveal`) and the
//! folder a save starts in (`/api/fs/downloads`).

use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Json;
use axum::routing::{get, post};
use axum::Router;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tablepeek_engine::driver::{CancelRequest, Driver, NativeExport, RowSink};
use tablepeek_engine::{EngineError, QueryData};
use tablepeek_types::ApiError;
use tokio::sync::{mpsc, watch};

use super::export_file::{
    ColumnSpec, CsvOptions, Export, ExportError, ExportSpec, Format, ItemSpec, PartFile,
};
use super::export_sources::{self, ItemSource};
use super::{
    authorized, bad_request, default_dir, engine_error, internal_error, not_found, slot_for,
    unauthorized, AppState, ConnSlot, Holder, InflightGuard,
};

type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

/// Rows read from the database at a time.
const BATCH_ROWS: usize = 5000;
/// Pieces on their way to the writer: a batch or two, however far ahead of
/// the disk the read is.
const PIECES: usize = 2;
/// The largest plan: the text of every table's structure.
const PLAN_LIMIT: usize = 64 * 1024 * 1024;
/// How long an ended export's outcome waits for the page to read it.
const ENDED_KEPT: Duration = Duration::from_secs(10 * 60);
/// How long a read on the job's own connection gets, after Stop, to end by
/// its cancel before the job lets go of it (and of the connection).
const STOP_GRACE: Duration = Duration::from_secs(2);
/// How long Stop waits for its cancel request to go out.
const CANCEL_WAIT: Duration = Duration::from_secs(2);
/// How long the job's own connection gets to close.
const CLOSE_LIMIT: Duration = Duration::from_secs(5);

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/export",
            post(start).layer(DefaultBodyLimit::max(PLAN_LIMIT)),
        )
        .route("/api/export/progress", get(progress))
        .route("/api/export/stop", post(stop))
        .route(
            "/api/fs/save",
            post(fs_save).layer(DefaultBodyLimit::disable()),
        )
        .route("/api/fs/reveal", post(fs_reveal))
        .route("/api/fs/downloads", get(fs_downloads))
        .route("/api/notify", post(notify))
}

/// The file, in order: `head`, then per item its `before`, its rows and its
/// `after`, then `tail`. The texts are written as they are.
#[derive(Deserialize)]
struct Plan {
    path: String,
    #[serde(default)]
    overwrite: bool,
    format: Format,
    #[serde(default)]
    gzip: bool,
    #[serde(default)]
    csv: CsvOptions,
    /// How the database writes the items marked `native` (ClickHouse).
    #[serde(default)]
    native: Option<NativeExport>,
    #[serde(default)]
    head: String,
    #[serde(default)]
    tail: String,
    items: Vec<PlanItem>,
}

#[derive(Deserialize)]
struct PlanItem {
    name: String,
    /// The zip entry's file name, or the sheet's title.
    #[serde(default)]
    entry: String,
    #[serde(default)]
    before: String,
    #[serde(default)]
    after: String,
    /// The read whose rows are written; None for an item without rows (a
    /// table backed up without its data).
    #[serde(default)]
    select: Option<String>,
    /// The rows come as the file the database writes itself (`native`).
    #[serde(default)]
    native: bool,
    /// The table's name as the INSERTs write it.
    #[serde(default)]
    target: String,
    #[serde(default)]
    columns: Vec<ColumnSpec>,
    /// One row to a statement, where VALUES takes one row (CQL, Oracle).
    #[serde(default)]
    single_row: bool,
    /// The rows the page expects, for its progress bar.
    #[serde(default)]
    expected_rows: Option<u64>,
    /// Read on a connection of the job's own where the engine can make one.
    #[serde(default)]
    own_session: bool,
    /// Where the item's bytes come from when they aren't SQL rows: a
    /// document store's or a search index's export, a file the database
    /// holds (`Format::Raw` plans only).
    #[serde(default)]
    source: Option<ItemSource>,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Phase {
    Running,
    Done,
    Failed,
    Stopped,
}

/// What `/api/export/progress` answers.
#[derive(Serialize)]
struct Progress {
    state: Phase,
    /// The item being written.
    item: Option<String>,
    items_done: usize,
    items: usize,
    /// Rows written of the item being written, and how many it should have.
    rows: u64,
    expected_rows: Option<u64>,
    /// The item being written, from 0 (`items_done` while it runs).
    item_index: usize,
    /// Rows (documents, hits) written across every item so far, and how
    /// many the plan expects in all (none when an item had no estimate).
    rows_total: u64,
    expected_total: Option<u64>,
    /// The item has started and no row has come yet: the database is still
    /// working on its first rows (a sort, a scan), not stuck.
    waiting: bool,
    /// Since the job started; frozen once it ends.
    elapsed_ms: u64,
    /// Bytes of the file on disk.
    bytes: u64,
    path: String,
    error: Option<ApiError>,
}

struct Job {
    progress: Mutex<Progress>,
    /// Stop was pressed: the reads and the writer end, the file goes.
    stop: watch::Sender<bool>,
    /// The job's own connection once made, for Stop to cancel its statement.
    sibling: Mutex<Option<Arc<dyn Driver>>>,
    /// A read runs on the page's session now, as a job's statement.
    on_page: AtomicBool,
    /// When it started, and when it ended.
    started: Instant,
    ended: Mutex<Option<Instant>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Job {
    fn new(items: &[PlanItem], path: &Path) -> Self {
        let expected_total = items
            .iter()
            .map(|item| item.expected_rows)
            .sum::<Option<u64>>();
        Self {
            progress: Mutex::new(Progress {
                state: Phase::Running,
                item: None,
                items_done: 0,
                items: items.len(),
                rows: 0,
                expected_rows: None,
                item_index: 0,
                rows_total: 0,
                expected_total,
                waiting: false,
                elapsed_ms: 0,
                bytes: 0,
                path: path.to_string_lossy().into_owned(),
                error: None,
            }),
            stop: watch::channel(false).0,
            sibling: Mutex::new(None),
            on_page: AtomicBool::new(false),
            started: Instant::now(),
            ended: Mutex::new(None),
        }
    }

    fn stopped(&self) -> bool {
        *self.stop.borrow()
    }

    /// Done once Stop is pressed (at once if it was already).
    async fn stop_pressed(&self) {
        let mut stop = self.stop.subscribe();
        // The sender lives as long as the job, so this only ends by a Stop.
        let _ = stop.wait_for(|stopped| *stopped).await;
    }

    /// Stops it: the reads end and the writer drops the part file. The
    /// statement running now is cancelled where it runs; a read on the
    /// page's session is a job's statement there, which only this cancels.
    async fn stop(&self, slot: &ConnSlot) {
        self.stop.send_replace(true);
        if self.on_page.load(Ordering::SeqCst) {
            slot.cancel_job();
        }
        let sibling = lock(&self.sibling).clone();
        if let Some(driver) = sibling {
            if let CancelRequest::Sent { request, .. } = driver.cancel() {
                let _ = tokio::time::timeout(CANCEL_WAIT, request).await;
            }
        }
    }

    fn end(&self, state: Phase, error: Option<ApiError>) {
        let mut progress = lock(&self.progress);
        progress.state = state;
        progress.error = error;
        *lock(&self.ended) = Some(Instant::now());
    }

    /// Ended and unread for a while: the page that started it went away.
    fn stale(&self) -> bool {
        lock(&self.ended).is_some_and(|at| at.elapsed() > ENDED_KEPT)
    }
}

/// A connection's exports, by id.
#[derive(Default)]
pub struct Exports(Mutex<HashMap<String, Arc<Job>>>);

impl Exports {
    fn insert(&self, job: Arc<Job>) -> String {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let mut map = lock(&self.0);
        map.retain(|_, job| !job.stale());
        map.insert(id.clone(), job);
        id
    }

    fn get(&self, id: &str) -> Option<Arc<Job>> {
        lock(&self.0).get(id).cloned()
    }

    fn remove(&self, id: &str) {
        lock(&self.0).remove(id);
    }

    /// Stops every export of a connection being closed: its file goes too.
    pub(crate) async fn stop_all(&self, slot: &ConnSlot) {
        let jobs: Vec<Arc<Job>> = lock(&self.0).values().cloned().collect();
        for job in jobs {
            job.stop(slot).await;
        }
    }
}

#[derive(Deserialize)]
struct ExportParams {
    conn: Option<String>,
    #[serde(default)]
    id: String,
}

async fn job_of(state: &AppState, params: &ExportParams) -> ApiResult<(Arc<ConnSlot>, Arc<Job>)> {
    let slot = slot_for(state, params.conn.as_deref()).await?;
    let job = slot
        .exports
        .get(&params.id)
        .ok_or_else(|| not_found("내보내기를 찾을 수 없습니다"))?;
    Ok((slot, job))
}

/// A path the page names: a leading `~` is the home folder; anything else
/// must be absolute, as the server's own working folder means nothing to
/// the user.
fn user_path(path: &str) -> ApiResult<PathBuf> {
    let path = path.trim();
    let path = match path.strip_prefix('~') {
        Some(rest) if rest.is_empty() || rest.starts_with(['/', '\\']) => {
            default_dir().join(rest.trim_start_matches(['/', '\\']))
        }
        _ => PathBuf::from(path),
    };
    if !path.is_absolute() {
        return Err(bad_request(
            "invalid_path",
            format!("전체 경로를 지정하세요: {}", path.display()),
        ));
    }
    Ok(path)
}

/// A file that can't be written, as a reply: a file already there is a
/// conflict the page asks about, the rest are the path's problem.
fn export_reply(error: ExportError) -> (StatusCode, Json<ApiError>) {
    let status = match error {
        ExportError::Exists(_) => StatusCode::CONFLICT,
        ExportError::Io { .. } | ExportError::Invalid(_) => StatusCode::BAD_REQUEST,
    };
    (status, Json(error.api()))
}

/// POST /api/export: creates the file's part file (so a file already there
/// or a path that can't be written answers at once), starts the job and
/// answers its id.
async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<ExportParams>,
    Json(plan): Json<Plan>,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let slot = slot_for(&state, params.conn.as_deref()).await?;
    let path = user_path(&plan.path)?;
    // Only SQL engines write SQL files, in their own SQL.
    let dialect = match plan.format {
        Format::Sql => Some(slot.engine.sql_dialect().map_err(engine_error)?),
        Format::Csv | Format::Json | Format::Xlsx | Format::Raw => None,
    };
    // A raw file takes its bytes from sources; rows only go into the others.
    let raw = plan.format == Format::Raw;
    if plan.items.iter().any(|item| item.source.is_some() != raw) {
        return Err(bad_request(
            "invalid_request",
            "내보낼 항목과 파일 형식이 맞지 않습니다",
        ));
    }
    if plan.native.is_none() && plan.items.iter().any(|item| item.native) {
        return Err(bad_request(
            "invalid_request",
            "데이터베이스가 직접 쓰는 파일의 설정이 없습니다",
        ));
    }
    let zip = plan.items.len() > 1 && matches!(plan.format, Format::Csv | Format::Json);
    let spec = ExportSpec {
        path: path.clone(),
        overwrite: plan.overwrite,
        format: plan.format,
        gzip: plan.gzip && !zip && plan.format != Format::Xlsx,
        zip,
        csv: plan.csv.clone(),
        dialect,
    };
    let export = tokio::task::spawn_blocking(move || Export::create(spec))
        .await
        .map_err(|err| internal_error(err.to_string()))?
        .map_err(export_reply)?;
    let job = Arc::new(Job::new(&plan.items, &path));
    let id = slot.exports.insert(job.clone());
    tokio::spawn(run(slot, job, Arc::new(plan), export));
    Ok(Json(json!({ "id": id, "path": path.to_string_lossy() })))
}

/// GET /api/export/progress. An export that has ended is forgotten once its
/// outcome is read.
async fn progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<ExportParams>,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let (slot, job) = job_of(&state, &params).await?;
    let (reply, ended) = {
        let mut progress = lock(&job.progress);
        let until = (*lock(&job.ended)).unwrap_or_else(Instant::now);
        progress.elapsed_ms = until.duration_since(job.started).as_millis() as u64;
        (json!(&*progress), progress.state != Phase::Running)
    };
    if ended {
        slot.exports.remove(&params.id);
    }
    Ok(Json(reply))
}

/// POST /api/export/stop: cancels the read running now; the part file goes.
async fn stop(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<ExportParams>,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let (slot, job) = job_of(&state, &params).await?;
    job.stop(&slot).await;
    Ok(Json(json!({ "ok": true })))
}

/// What the writer is handed, in the file's order.
enum Piece {
    /// Item `n` of the plan starts.
    Begin(usize),
    Batch(QueryData),
    /// Bytes as they go in the file, and the rows (documents, hits) they hold.
    Native(Vec<u8>, u64),
    /// Item `n` of the plan is read whole.
    End(usize),
    /// Every item is read: the file is finished.
    Finish,
}

/// Why the reads ended before the file was whole.
enum Halt {
    Stopped,
    /// The writer ended first; its outcome says why.
    WriterGone,
    Failed(ApiError),
}

/// Runs the job: the reads here, the writing on a thread of its own, both at
/// once. Records how it ended; the file is reported done only once it is on
/// disk under its name.
async fn run(slot: Arc<ConnSlot>, job: Arc<Job>, plan: Arc<Plan>, export: Export) {
    let (pieces, receiver) = mpsc::channel(PIECES);
    let writer = {
        let (job, plan) = (job.clone(), plan.clone());
        tokio::task::spawn_blocking(move || write_pieces(export, &plan, receiver, &job))
    };
    let mut reads = Reads {
        slot: &slot,
        job: &job,
        plan: &plan,
        pieces,
        sibling: None,
    };
    let read = reads.items().await;
    // The writer sees the reads are over: without Finish, it drops the file.
    drop(reads);
    let sibling = lock(&job.sibling).take();
    if let Some(driver) = sibling {
        if job.stopped() {
            // Its statement may still be running: let go of it at once.
            driver.sever();
        } else {
            let _ = tokio::time::timeout(CLOSE_LIMIT, driver.close()).await;
        }
    }
    let (state, error) = match writer.await {
        Ok(Ok(Some(_))) => (Phase::Done, None),
        _ if job.stopped() => (Phase::Stopped, None),
        Ok(Err(error)) => (Phase::Failed, Some(error.api())),
        // Dropping the export as the thread unwound removed its part file.
        Err(_) => (
            Phase::Failed,
            Some(ApiError::new(
                "internal",
                "파일을 쓰다가 내보내기가 멈췄습니다",
            )),
        ),
        Ok(Ok(None)) => match read {
            Err(Halt::Failed(error)) => (Phase::Failed, Some(error)),
            _ => (Phase::Stopped, None),
        },
    };
    job.end(state, error);
}

/// Writes the pieces as they come and finishes the file once told to. None
/// when the reads ended without that (a failure, a stop): the export is
/// dropped unfinished, which removes its part file.
fn write_pieces(
    mut export: Export,
    plan: &Plan,
    mut pieces: mpsc::Receiver<Piece>,
    job: &Job,
) -> Result<Option<u64>, ExportError> {
    write_text(&mut export, &plan.head)?;
    lock(&job.progress).bytes = export.bytes();
    while let Some(piece) = pieces.blocking_recv() {
        if job.stopped() {
            return Ok(None);
        }
        let mut rows = 0;
        match piece {
            Piece::Begin(index) => {
                let item = &plan.items[index];
                export.begin_item(ItemSpec {
                    entry: &item.entry,
                    target: &item.target,
                    columns: &item.columns,
                    single_row: item.single_row,
                    native: item.native || item.source.is_some(),
                })?;
                write_text(&mut export, &item.before)?;
                let mut progress = lock(&job.progress);
                progress.item = Some(item.name.clone());
                progress.rows = 0;
                progress.expected_rows = item.expected_rows;
                progress.item_index = index;
                // Structure-only items have no rows to wait for.
                progress.waiting = item.select.is_some() || item.source.is_some();
            }
            Piece::Batch(batch) => {
                export.write_batch(&batch)?;
                rows = batch.row_count as u64;
            }
            Piece::Native(bytes, count) => {
                export.write_native(&bytes)?;
                rows = count;
            }
            Piece::End(index) => {
                write_text(&mut export, &plan.items[index].after)?;
                export.end_item()?;
                let mut progress = lock(&job.progress);
                progress.items_done += 1;
                progress.waiting = false;
            }
            Piece::Finish => {
                write_text(&mut export, &plan.tail)?;
                let size = export.finish()?;
                lock(&job.progress).bytes = size;
                return Ok(Some(size));
            }
        }
        let mut progress = lock(&job.progress);
        progress.rows += rows;
        progress.rows_total += rows;
        if rows > 0 {
            progress.waiting = false;
        }
        progress.bytes = export.bytes();
    }
    Ok(None)
}

/// Text the plan puts around the rows; most formats have none.
fn write_text(export: &mut Export, text: &str) -> Result<(), ExportError> {
    if text.is_empty() {
        return Ok(());
    }
    export.write_text(text)
}

/// The job's reads, item by item, handed to the writer as they come.
struct Reads<'a> {
    slot: &'a ConnSlot,
    job: &'a Job,
    plan: &'a Plan,
    pieces: mpsc::Sender<Piece>,
    /// The job's own connection once asked for: None inside where the
    /// engine can't make one (a file, the demo).
    sibling: Option<Option<Arc<dyn Driver>>>,
}

impl Reads<'_> {
    async fn items(&mut self) -> Result<(), Halt> {
        let plan = self.plan;
        for (index, item) in plan.items.iter().enumerate() {
            if self.job.stopped() {
                return Err(Halt::Stopped);
            }
            self.send(Piece::Begin(index)).await?;
            if let Some(source) = &item.source {
                self.read_source(source).await?;
            } else if let Some(select) = &item.select {
                if item.native {
                    self.read_native(select).await?;
                } else {
                    let sibling = if item.own_session {
                        self.sibling().await?
                    } else {
                        None
                    };
                    self.read_rows(sibling.as_ref(), select).await?;
                }
            }
            self.send(Piece::End(index)).await?;
        }
        self.send(Piece::Finish).await
    }

    async fn send(&self, piece: Piece) -> Result<(), Halt> {
        self.pieces.send(piece).await.map_err(|_| Halt::WriterGone)
    }

    /// A read's error, or the stop it came from.
    fn failed(&self, err: EngineError) -> Halt {
        if self.job.stopped() {
            Halt::Stopped
        } else {
            Halt::Failed(engine_error(err).1 .0)
        }
    }

    /// The job's own connection, made the first time an item asks for it,
    /// through the tunnel the page's connection went through (never a new
    /// one: that would replace the page's). None where the engine can't make
    /// one: the read goes on the page's session.
    async fn sibling(&mut self) -> Result<Option<Arc<dyn Driver>>, Halt> {
        if let Some(known) = &self.sibling {
            return Ok(known.clone());
        }
        let slot = self.slot;
        let connect = async {
            let net = slot.net_route().await.map_err(|(_, Json(error))| error)?;
            slot.engine
                .connect_sibling(&net)
                .await
                .map_err(|err| engine_error(err).1 .0)
        };
        let driver = tokio::select! {
            made = connect => made.map_err(Halt::Failed)?,
            () = self.job.stop_pressed() => return Err(Halt::Stopped),
        };
        *lock(&self.job.sibling) = driver.clone();
        self.sibling = Some(driver.clone());
        Ok(driver)
    }

    /// Every row of `select` to the writer, read on the job's own connection
    /// when there is one, else on the page's session.
    async fn read_rows(&self, sibling: Option<&Arc<dyn Driver>>, select: &str) -> Result<(), Halt> {
        let (sink, mut batches) = mpsc::channel::<QueryData>(PIECES);
        let read = async {
            let result = match sibling {
                Some(driver) => self.read_beside(driver, select, &sink).await,
                None => self.read_on_page(select, &sink).await,
            };
            drop(sink);
            result
        };
        // Owns the receiving end: when it stops early (a stop, the writer
        // gone) the read sees its rows unwanted and ends.
        let (job, pieces) = (self.job, &self.pieces);
        let forward = async move {
            while let Some(batch) = batches.recv().await {
                if job.stopped() {
                    return Err(Halt::Stopped);
                }
                pieces
                    .send(Piece::Batch(batch))
                    .await
                    .map_err(|_| Halt::WriterGone)?;
            }
            Ok(())
        };
        let (read, forward) = tokio::join!(read, forward);
        forward?;
        read
    }

    /// A read on the job's own connection. Stop cancels its statement; one
    /// the server doesn't end within STOP_GRACE is let go, and the
    /// connection with it.
    async fn read_beside(
        &self,
        driver: &Arc<dyn Driver>,
        select: &str,
        sink: &RowSink,
    ) -> Result<(), Halt> {
        let sql = driver.sql().ok_or_else(|| {
            self.failed(EngineError::Unsupported(
                "SQL로 읽을 수 없는 연결입니다".into(),
            ))
        })?;
        if self.job.stopped() {
            return Err(Halt::Stopped);
        }
        let read = sql.stream_rows(select, BATCH_ROWS, sink);
        tokio::pin!(read);
        let result = tokio::select! {
            result = &mut read => result,
            () = self.job.stop_pressed() => match tokio::time::timeout(STOP_GRACE, &mut read).await {
                Ok(result) => result,
                Err(_) => return Err(Halt::Stopped),
            },
        };
        result.map_err(|err| self.failed(err))
    }

    /// A read on the page's session, as a job's statement: the page's
    /// statements wait their turn, and only Stop cancels it.
    async fn read_on_page(&self, select: &str, sink: &RowSink) -> Result<(), Halt> {
        let slot = self.slot;
        let job = self.job;
        let _inflight = InflightGuard::new(slot.inflight.clone());
        let result = slot
            .gated(Holder::Job, true, async {
                job.on_page.store(true, Ordering::SeqCst);
                // A Stop that came before the flag went up found nothing to cancel.
                let result = if job.stopped() {
                    Ok(())
                } else {
                    slot.engine.stream_rows(select, BATCH_ROWS, sink).await
                };
                job.on_page.store(false, Ordering::SeqCst);
                result
            })
            .await;
        match result {
            _ if job.stopped() => Err(Halt::Stopped),
            Ok(()) => Ok(()),
            Err(err) => Err(self.failed(err)),
        }
    }

    /// The bytes of a source other than SQL rows, as they come. It is read
    /// beside the page's statements; a stop drops the stream, which ends the
    /// read on the server.
    async fn read_source(&self, source: &ItemSource) -> Result<(), Halt> {
        let opened = tokio::select! {
            opened = export_sources::open(self.slot, source) => opened,
            () = self.job.stop_pressed() => return Err(Halt::Stopped),
        };
        let mut chunks = opened.map_err(Halt::Failed)?;
        loop {
            let chunk = tokio::select! {
                chunk = chunks.next() => chunk,
                () = self.job.stop_pressed() => return Err(Halt::Stopped),
            };
            match chunk {
                Some(Ok(chunk)) => self.send(Piece::Native(chunk.bytes, chunk.rows)).await?,
                Some(Err(_)) if self.job.stopped() => return Err(Halt::Stopped),
                Some(Err(error)) => return Err(Halt::Failed(error)),
                None => return Ok(()),
            }
        }
    }

    /// The file the database writes for `select` (ClickHouse), as it comes.
    /// It is read beside the page's statements; a stop drops the stream,
    /// which ends the request.
    async fn read_native(&self, select: &str) -> Result<(), Halt> {
        let Some(options) = &self.plan.native else {
            return Err(Halt::Failed(ApiError::new(
                "invalid_request",
                "데이터베이스가 직접 쓰는 파일의 설정이 없습니다",
            )));
        };
        let opened = tokio::select! {
            opened = self.slot.engine.export_native(select, options) => opened,
            () = self.job.stop_pressed() => return Err(Halt::Stopped),
        };
        let mut chunks = opened.map_err(|err| self.failed(err))?;
        loop {
            let chunk = tokio::select! {
                chunk = chunks.next() => chunk,
                () = self.job.stop_pressed() => return Err(Halt::Stopped),
            };
            match chunk {
                Some(Ok(bytes)) => self.send(Piece::Native(bytes, 0)).await?,
                Some(Err(err)) => return Err(self.failed(err)),
                None => return Ok(()),
            }
        }
    }
}

#[derive(Deserialize)]
struct SaveParams {
    #[serde(default)]
    path: String,
    #[serde(default)]
    overwrite: bool,
}

/// POST /api/fs/save: a file the page made (a chart, a page-built export)
/// written to `path` as its body arrives. Like an export it goes to a part
/// file first: a body cut off midway leaves nothing behind.
async fn fs_save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SaveParams>,
    body: Body,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let path = user_path(&params.path)?;
    // None: the whole body arrived. The channel closing without it (the
    // body broke off, the request went away) drops the part file.
    let (pieces, mut receiver) = mpsc::channel::<Option<Bytes>>(PIECES);
    let (target, overwrite) = (path.clone(), params.overwrite);
    let writer = tokio::task::spawn_blocking(move || {
        let mut file = PartFile::create(&target, overwrite)?;
        while let Some(piece) = receiver.blocking_recv() {
            match piece {
                Some(bytes) => file.write_all(&bytes).map_err(|error| ExportError::Io {
                    what: "파일을 쓰지",
                    error,
                })?,
                None => return file.finish(),
            }
        }
        Err(ExportError::Invalid(
            "보낸 파일을 끝까지 받지 못했습니다".into(),
        ))
    });
    let mut data = body.into_data_stream();
    let mut cut_off = None;
    loop {
        let piece = match data.next().await {
            Some(Ok(bytes)) => Some(bytes),
            Some(Err(err)) => {
                cut_off = Some(err);
                break;
            }
            None => None,
        };
        let last = piece.is_none();
        // The writer gave up (the file was there, the disk is full): its
        // outcome answers.
        if pieces.send(piece).await.is_err() || last {
            break;
        }
    }
    drop(pieces);
    let written = writer
        .await
        .map_err(|err| internal_error(err.to_string()))?;
    if let Some(err) = cut_off {
        return Err(bad_request(
            "fs_error",
            format!("보낸 파일을 끝까지 받지 못했습니다: {err}"),
        ));
    }
    let bytes = written.map_err(export_reply)?;
    Ok(Json(
        json!({ "path": path.to_string_lossy(), "bytes": bytes }),
    ))
}

#[derive(Deserialize)]
struct RevealBody {
    path: String,
}

/// POST /api/fs/reveal: shows the file in the system's file manager, picked
/// out in its folder (on Linux, the folder opens).
async fn fs_reveal(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<RevealBody>,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let path = user_path(&body.path)?;
    if !path.exists() {
        return Err(not_found("파일을 찾을 수 없습니다"));
    }
    // Not waited on: the file manager stays open; the runtime collects the
    // finished launcher.
    reveal_command(&path)
        .spawn()
        .map_err(|err| internal_error(format!("파일 관리자를 열 수 없습니다: {err}")))?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(target_os = "macos")]
fn reveal_command(path: &Path) -> tokio::process::Command {
    let mut command = tokio::process::Command::new("open");
    command.arg("-R").arg(path);
    command
}

#[cfg(target_os = "windows")]
fn reveal_command(path: &Path) -> tokio::process::Command {
    let mut command = tokio::process::Command::new("explorer");
    // Explorer reads `/select,"<path>"` as one piece, quoted its own way.
    command.raw_arg(format!("/select,\"{}\"", path.display()));
    command
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn reveal_command(path: &Path) -> tokio::process::Command {
    let mut command = tokio::process::Command::new("xdg-open");
    command.arg(path.parent().unwrap_or(path));
    command
}

#[derive(Deserialize)]
struct NotifyBody {
    title: String,
    #[serde(default)]
    body: String,
}

/// POST /api/notify: a system notification (a long export ended while the
/// user looked elsewhere): Notification Center on macOS, `notify-send` on
/// Linux, nothing on Windows. A system without one answers ok all the same.
async fn notify(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<NotifyBody>,
) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    if let Some(mut command) = notify_command(&body.title, &body.body) {
        // Not waited on, and a missing program is no error.
        let _ = command.spawn();
    }
    Ok(Json(json!({ "ok": true })))
}

#[cfg(target_os = "macos")]
fn notify_command(title: &str, body: &str) -> Option<tokio::process::Command> {
    let mut command = tokio::process::Command::new("osascript");
    // The texts go in as arguments, so no quoting of them in the script.
    command
        .args(["-e", "on run argv", "-e"])
        .arg("display notification (item 2 of argv) with title (item 1 of argv)")
        .args(["-e", "end run", title, body]);
    Some(command)
}

#[cfg(all(unix, not(target_os = "macos")))]
fn notify_command(title: &str, body: &str) -> Option<tokio::process::Command> {
    let mut command = tokio::process::Command::new("notify-send");
    command.args(["--app-name=TablePeek", title, body]);
    Some(command)
}

#[cfg(not(unix))]
fn notify_command(_title: &str, _body: &str) -> Option<tokio::process::Command> {
    None
}

/// GET /api/fs/downloads: the folder a save starts in: the Downloads folder,
/// or the home folder without one.
async fn fs_downloads(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let home = default_dir();
    let downloads = home.join("Downloads");
    let dir = if downloads.is_dir() { downloads } else { home };
    Ok(Json(json!({ "path": dir.to_string_lossy() })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{api_json, restore_text, rows_of, served, temp_dir};

    async fn exec(client: &reqwest::Client, base: &str, conn: &str, sql: &str) {
        api_json(
            client
                .post(format!("{base}/api/exec"))
                .query(&[("conn", conn)])
                .json(&json!({ "sql": sql })),
        )
        .await;
    }

    /// A new SQLite file opened as a saved profile opens it, through the
    /// engine's connect: it can make connections of its own. Its conn id.
    async fn connect_file(client: &reqwest::Client, base: &str, file: &Path) -> String {
        std::fs::write(file, b"").unwrap();
        let connect = json!({ "driver": "sqlite", "sqlite": { "path": file } });
        api_json(client.post(format!("{base}/api/connect")).json(&connect)).await["conn"]
            .as_str()
            .unwrap()
            .to_string()
    }

    async fn start_export(
        client: &reqwest::Client,
        base: &str,
        conn: &str,
        plan: &Value,
    ) -> String {
        let started = api_json(
            client
                .post(format!("{base}/api/export"))
                .query(&[("conn", conn)])
                .json(plan),
        )
        .await;
        started["id"].as_str().unwrap().to_string()
    }

    async fn progress_of(client: &reqwest::Client, base: &str, conn: &str, id: &str) -> Value {
        api_json(
            client
                .get(format!("{base}/api/export/progress"))
                .query(&[("conn", conn), ("id", id)]),
        )
        .await
    }

    /// The export's progress once it has ended.
    async fn ended(client: &reqwest::Client, base: &str, conn: &str, id: &str) -> Value {
        for _ in 0..1500 {
            let progress = progress_of(client, base, conn, id).await;
            if progress["state"] != json!("running") {
                return progress;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("the export never ended");
    }

    /// What `dir` holds: a part file left behind shows here.
    fn files_in(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    fn out_dir(dir: &Path) -> PathBuf {
        let out = dir.join("out");
        std::fs::create_dir_all(&out).unwrap();
        out
    }

    // A table read on the export's own connection: every row, more than a
    // read's batch, in the file under its name once whole. The row the
    // page's open transaction added is its session's alone, so not there.
    #[tokio::test]
    async fn export_job_writes_a_csv_read_on_a_connection_of_its_own() {
        let dir = temp_dir("export-csv");
        let out = out_dir(&dir);
        let (base, server) = served(&dir).await;
        let client = reqwest::Client::new();
        let conn = connect_file(&client, &base, &dir.join("app.db")).await;
        for sql in [
            "CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)",
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 7000) \
             INSERT INTO t SELECT i, CASE WHEN i % 7 = 0 THEN NULL WHEN i = 1 THEN 'a,\"b\"' \
             ELSE 'row ' || i END FROM n",
            "BEGIN",
            "INSERT INTO t VALUES (7001, 'uncommitted')",
        ] {
            exec(&client, &base, &conn, sql).await;
        }
        let path = out.join("t.csv");
        let plan = json!({
            "path": path,
            "overwrite": false,
            "format": "csv",
            "gzip": false,
            "items": [{
                "name": "t",
                "entry": "t.csv",
                "select": "SELECT id, name FROM t ORDER BY id",
                "expected_rows": 7000,
                "own_session": true,
            }],
        });
        let id = start_export(&client, &base, &conn, &plan).await;
        let progress = ended(&client, &base, &conn, &id).await;
        assert_eq!(progress["state"], json!("done"), "{progress}");
        let file = std::fs::read_to_string(&path).unwrap();
        let mut expected = String::from("id,name\r\n1,\"a,\"\"b\"\"\"\r\n");
        for i in 2..=7000 {
            if i % 7 == 0 {
                expected.push_str(&format!("{i},\r\n"));
            } else {
                expected.push_str(&format!("{i},row {i}\r\n"));
            }
        }
        assert_eq!(file, expected);
        assert_eq!(progress["items_done"], json!(1));
        assert_eq!(progress["rows"], json!(7000));
        assert_eq!(progress["expected_rows"], json!(7000));
        assert_eq!(progress["bytes"], json!(file.len()));
        assert_eq!(progress["path"], json!(path));
        assert_eq!(files_in(&out), ["t.csv"]);
        exec(&client, &base, &conn, "ROLLBACK").await;
        server.abort();
        std::fs::remove_dir_all(&dir).unwrap();
    }

    // An SQL backup read on the page's session (the demo has no other):
    // restored, it gives back every row as it was.
    #[tokio::test]
    async fn export_job_sql_file_restores_every_row_as_it_was() {
        let dir = temp_dir("export-sql");
        let out = out_dir(&dir);
        let (base, server) = served(&dir).await;
        let client = reqwest::Client::new();
        // More rows than a read's batch; quotes, a backslash, a ; and a
        // comment marker inside text; NULLs; floats JavaScript writes with
        // an exponent; and blobs past what a grid cell shows.
        for sql in [
            "CREATE TABLE src (id INTEGER PRIMARY KEY, name TEXT, score REAL, data BLOB)",
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 12345) \
             INSERT INTO src SELECT i, \
             CASE WHEN i % 5 = 0 THEN NULL ELSE 'it''s ' || i || ' \\ ; -- é😀' || char(10) || 'next' END, \
             CASE i WHEN 1 THEN 1e21 WHEN 2 THEN 1.5e-7 ELSE i * 0.1 END, \
             CASE WHEN i % 1000 = 0 THEN randomblob(20000) ELSE randomblob(i % 40) END FROM n",
        ] {
            exec(&client, &base, "main", sql).await;
        }
        let column = |name: &str, binary: bool| json!({ "name": name, "quoted": format!("\"{name}\""), "binary": binary, "declared": null });
        let path = out.join("backup.sql");
        let plan = json!({
            "path": path,
            "format": "sql",
            "head": "-- head\n\n",
            "items": [{
                "name": "src",
                "before": "-- src\nCREATE TABLE dst (id INTEGER PRIMARY KEY, name TEXT, score REAL, data BLOB);\n",
                "select": "SELECT * FROM \"src\" ORDER BY \"id\"",
                "target": "\"dst\"",
                "columns": [column("id", false), column("name", false), column("score", false), column("data", true)],
                "single_row": false,
                "after": "\n",
                "expected_rows": 12345,
                "own_session": true,
            }],
            "tail": "-- end\n",
        });
        let id = start_export(&client, &base, "main", &plan).await;
        let progress = ended(&client, &base, "main", &id).await;
        assert_eq!(progress["state"], json!("done"), "{progress}");
        let file = std::fs::read_to_string(&path).unwrap();
        assert!(file.starts_with("-- head\n\n-- src\nCREATE TABLE dst"));
        assert!(file.ends_with(");\n\n-- end\n"));
        assert_eq!(progress["items_done"], json!(1));
        assert_eq!(progress["rows"], json!(12345));
        assert_eq!(progress["bytes"], json!(file.len()));

        // The CREATE TABLE, then 13 INSERTs of at most 1000 rows.
        let restored = restore_text(&client, &base, "r1", file, false).await;
        assert_eq!(
            restored,
            json!({ "statements": 14, "stopped": false, "rolled_back": false, "failure": null })
        );
        let read = "SELECT id, name, score, hex(data) FROM {} ORDER BY id";
        assert_eq!(
            rows_of(&client, &base, &read.replace("{}", "dst")).await,
            rows_of(&client, &base, &read.replace("{}", "src")).await
        );
        server.abort();
        std::fs::remove_dir_all(&dir).unwrap();
    }

    // Stopped while rows are on their way, on its own connection or on the
    // page's session: no file, and no part file left behind.
    #[tokio::test]
    async fn export_job_stopped_midway_leaves_no_file() {
        let dir = temp_dir("export-stop");
        let out = out_dir(&dir);
        let (base, server) = served(&dir).await;
        let client = reqwest::Client::new();
        let conn = connect_file(&client, &base, &dir.join("app.db")).await;
        let endless = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c \
                       WHERE x < 100000000) SELECT x FROM c";
        for own_session in [true, false] {
            let path = out.join(format!("big-{own_session}.csv"));
            let plan = json!({
                "path": path,
                "format": "csv",
                "items": [{ "name": "big", "select": endless, "own_session": own_session }],
            });
            let id = start_export(&client, &base, &conn, &plan).await;
            loop {
                let progress = progress_of(&client, &base, &conn, &id).await;
                assert_eq!(progress["state"], json!("running"), "{progress}");
                if progress["rows"].as_u64().unwrap() > 0 {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            api_json(
                client
                    .post(format!("{base}/api/export/stop"))
                    .query(&[("conn", conn.as_str()), ("id", id.as_str())]),
            )
            .await;
            let progress = ended(&client, &base, &conn, &id).await;
            assert_eq!(progress["state"], json!("stopped"), "{progress}");
            assert_eq!(progress["error"], json!(null));
            assert!(files_in(&out).is_empty(), "{:?}", files_in(&out));
        }
        // The page's session is free again.
        exec(&client, &base, &conn, "SELECT 1").await;
        server.abort();
        std::fs::remove_dir_all(&dir).unwrap();
    }

    // A file already there is never touched unless the page says so: an
    // export and a save of the page's own are refused before anything is
    // written.
    #[tokio::test]
    async fn export_job_refuses_a_file_already_there() {
        let dir = temp_dir("export-exists");
        let out = out_dir(&dir);
        let (base, server) = served(&dir).await;
        let client = reqwest::Client::new();
        let path = out.join("t.csv");
        std::fs::write(&path, "keep").unwrap();
        let plan = json!({
            "path": path,
            "format": "csv",
            "items": [{ "name": "demo", "select": "SELECT 1" }],
        });
        let token = ("x-tablepeek-token", "test-token");
        let refused = client
            .post(format!("{base}/api/export"))
            .header(token.0, token.1)
            .json(&plan)
            .send()
            .await
            .unwrap();
        assert_eq!(refused.status(), StatusCode::CONFLICT);
        assert_eq!(
            refused.json::<Value>().await.unwrap()["code"],
            json!("file_exists")
        );
        let save = |overwrite: &'static str| {
            client
                .post(format!("{base}/api/fs/save"))
                .header(token.0, token.1)
                .query(&[("path", path.to_str().unwrap()), ("overwrite", overwrite)])
                .body("new")
        };
        let refused = save("false").send().await.unwrap();
        assert_eq!(refused.status(), StatusCode::CONFLICT);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "keep");
        assert_eq!(files_in(&out), ["t.csv"]);

        let saved = api_json(save("true")).await;
        assert_eq!(saved, json!({ "path": path, "bytes": 3 }));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "new");
        assert_eq!(files_in(&out), ["t.csv"]);

        // A path the server would read against its own working folder.
        let relative = client
            .post(format!("{base}/api/export"))
            .header(token.0, token.1)
            .json(&json!({ "path": "t.csv", "format": "csv", "items": [] }))
            .send()
            .await
            .unwrap();
        assert_eq!(relative.status(), StatusCode::BAD_REQUEST);
        assert_eq!(
            relative.json::<Value>().await.unwrap()["code"],
            json!("invalid_path")
        );
        server.abort();
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
