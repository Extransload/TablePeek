//! Where an export's bytes come from when they aren't SQL rows
//! (`export_job`, `Format::Raw` plans): a MongoDB find or aggregation and an
//! Elasticsearch/OpenSearch search, formatted here as the page asked
//! (export_mongo, export_search), and files the database holds as they are:
//! a Redis key's value, a GridFS file, a binary cell. Each is read beside the
//! page's statements, as the routes that sent them to the browser did; the
//! job drops the stream on Stop, which ends the read on the server.

use futures_util::stream::BoxStream;
use futures_util::StreamExt;
use serde::Deserialize;
use tablepeek_engine::driver::{self, FileStream};
use tablepeek_engine::keyvalue::ExportRequest as KeyExport;
use tablepeek_engine::search::SearchExportRequest;
use tablepeek_engine::EngineError;
use tablepeek_types::{ApiError, CellRef};

use super::export_mongo::{DocFile, DocWriter};
use super::export_search::{HitFile, HitWriter};
use super::{engine_error, ConnSlot, InflightGuard};

/// Documents (or hits) formatted into one chunk before it goes to the file:
/// this many, or fewer once the chunk's text reaches CHUNK_BYTES (a few
/// large documents), so memory stays small and the progress moves.
const CHUNK_ITEMS: usize = 1000;
const CHUNK_BYTES: usize = 8 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum ItemSource {
    /// A MongoDB find or aggregation.
    Docs {
        request: Box<driver::ExportRequest>,
        file: DocFile,
    },
    /// An Elasticsearch/OpenSearch search read whole.
    Hits {
        request: Box<SearchExportRequest>,
        file: HitFile,
    },
    /// A Redis key's value, as JSON or as its text.
    Key { request: KeyExport },
    /// A GridFS file's bytes.
    GridFs { file: driver::GridFsFileRef },
    /// A binary cell's whole value (`/api/sql/cell`'s).
    Cell { cell: CellRef },
}

/// Bytes on their way into the file, and the documents or hits they hold.
pub(crate) struct Chunk {
    pub bytes: Vec<u8>,
    pub rows: u64,
}

pub(crate) type Chunks = BoxStream<'static, Result<Chunk, ApiError>>;

fn failed(err: EngineError) -> ApiError {
    engine_error(err).1 .0
}

/// Opens the source's read.
pub(crate) async fn open(slot: &ConnSlot, source: &ItemSource) -> Result<Chunks, ApiError> {
    let _inflight = InflightGuard::new(slot.inflight.clone());
    match source {
        ItemSource::Docs { request, file } => {
            let docs = async {
                let session = slot.engine.document().await?;
                session.ops().export(request).await
            }
            .await
            .map_err(failed)?;
            Ok(formatted(docs, DocWriter::new(file), |writer, doc, out| {
                writer.push(&doc, out)
            }))
        }
        ItemSource::Hits { request, file } => {
            let hits = async {
                let session = slot.engine.search().await?;
                session.ops().export(request).await
            }
            .await
            .map_err(failed)?;
            Ok(formatted(hits, HitWriter::new(file), |writer, hit, out| {
                writer.push(hit.get(), out)
            }))
        }
        ItemSource::Key { request } => {
            let bytes = async {
                let session = slot.engine.keyvalue().await?;
                slot.engine.noted(session.ops().export(request).await)
            }
            .await
            .map_err(failed)?;
            Ok(passed(bytes))
        }
        ItemSource::GridFs { file } => {
            let download = async {
                let session = slot.engine.document().await?;
                session.ops().gridfs_download(file).await
            }
            .await
            .map_err(failed)?;
            Ok(passed(download.bytes))
        }
        ItemSource::Cell { cell } => {
            let bytes = slot.engine.read_cell(cell).await.map_err(failed)?;
            Ok(passed(bytes))
        }
    }
}

/// A file's bytes as they come.
fn passed(bytes: FileStream) -> Chunks {
    bytes
        .map(|piece| piece.map(|bytes| Chunk { bytes, rows: 0 }).map_err(failed))
        .boxed()
}

/// What formats one export's items into the file's text.
pub(crate) trait ItemWriter: Send + 'static {
    /// The file's start (a JSON array's `[`, a CSV header).
    fn head(&mut self, out: &mut Vec<u8>);
    /// Its end.
    fn tail(&mut self, out: &mut Vec<u8>);
}

impl ItemWriter for DocWriter {
    fn head(&mut self, out: &mut Vec<u8>) {
        DocWriter::head(self, out);
    }
    fn tail(&mut self, out: &mut Vec<u8>) {
        DocWriter::tail(self, out);
    }
}

impl ItemWriter for HitWriter {
    fn head(&mut self, out: &mut Vec<u8>) {
        HitWriter::head(self, out);
    }
    fn tail(&mut self, out: &mut Vec<u8>) {
        HitWriter::tail(self, out);
    }
}

/// `items` formatted by `writer` a chunk at a time (CHUNK_ITEMS, CHUNK_BYTES):
/// the head, the items, then the tail once the read ends. A failure ends the
/// stream with it.
fn formatted<T, W>(
    items: BoxStream<'static, Result<T, EngineError>>,
    writer: W,
    push: fn(&mut W, T, &mut Vec<u8>),
) -> Chunks
where
    T: Send + 'static,
    W: ItemWriter,
{
    struct State<T, W> {
        items: BoxStream<'static, Result<T, EngineError>>,
        writer: W,
        started: bool,
        ended: bool,
    }
    let state = State {
        items,
        writer,
        started: false,
        ended: false,
    };
    futures_util::stream::unfold(state, move |mut state| async move {
        if state.ended {
            return None;
        }
        let mut out = Vec::new();
        if !state.started {
            state.started = true;
            state.writer.head(&mut out);
        }
        let mut rows = 0u64;
        while rows < CHUNK_ITEMS as u64 && out.len() < CHUNK_BYTES {
            match state.items.next().await {
                Some(Ok(item)) => {
                    push(&mut state.writer, item, &mut out);
                    rows += 1;
                }
                Some(Err(err)) => {
                    state.ended = true;
                    return Some((Err(failed(err)), state));
                }
                None => {
                    state.writer.tail(&mut out);
                    state.ended = true;
                    break;
                }
            }
        }
        Some((Ok(Chunk { bytes: out, rows }), state))
    })
    .boxed()
}
