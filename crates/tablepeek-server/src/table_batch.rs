//! Many tables' structures at once (`POST /api/tables`), for an export or a
//! backup that plans a file from every table's columns and CREATE TABLE.
//! Read one by one on the page's connection, a hundred tables cost a hundred
//! times a table's handful of catalog queries, each a round trip to the
//! server (through a tunnel or a cloud proxy, tens of milliseconds). Here a
//! few connections of the request's own read them side by side with the
//! page's, and each table's structure goes back on a line of its own as soon
//! as it is read, so the page can show how far it has got.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json, Response};
use axum::routing::post;
use axum::Router;
use serde::Deserialize;
use serde_json::{json, Value};
use tablepeek_engine::driver::Driver;
use tablepeek_engine::EngineError;
use tablepeek_types::ApiError;
use tokio::sync::mpsc;

use super::{authorized, engine_error, slot_for, unauthorized, AppState, ConnQuery, ConnSlot};

/// Connections reading at once, the page's included: enough to hide the
/// round trips, few enough not to crowd a server's connection limit.
const READERS: usize = 6;
/// How long a reading connection gets to close.
const CLOSE_LIMIT: Duration = Duration::from_secs(5);

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/tables", post(tables))
}

#[derive(Deserialize)]
struct TablesBody {
    names: Vec<String>,
}

/// POST /api/tables: NDJSON, a line per table as it is read, in the order
/// they finish: `{"index", "name", "detail"}` (as `/api/table` answers) or
/// `{"index", "name", "error"}`, then `{"done": true}`. The page going away
/// stops the reads.
async fn tables(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<ConnQuery>,
    Json(body): Json<TablesBody>,
) -> Result<Response, (StatusCode, Json<ApiError>)> {
    if !authorized(&state, &headers, None) {
        return Err(unauthorized());
    }
    let slot = slot_for(&state, params.conn.as_deref()).await?;
    let (lines, mut received) = mpsc::unbounded_channel::<Bytes>();
    tokio::spawn(read_all(slot, body.names, lines));
    let stream = futures_util::stream::poll_fn(move |cx| {
        received
            .poll_recv(cx)
            .map(|line| line.map(Ok::<_, std::convert::Infallible>))
    });
    Ok((
        [(header::CONTENT_TYPE, "application/x-ndjson")],
        Body::from_stream(stream),
    )
        .into_response())
}

fn line(value: Value) -> Bytes {
    Bytes::from(format!("{value}\n"))
}

async fn read_all(slot: Arc<ConnSlot>, names: Vec<String>, lines: mpsc::UnboundedSender<Bytes>) {
    let names = Arc::new(names);
    // The extra connections, made together: none for a file or the demo, or
    // where the server won't take more (the page's own still reads them all).
    let extra = names.len().clamp(1, READERS) - 1;
    let readers: Vec<Arc<dyn Driver>> = match slot.net_route().await {
        Ok(net) => {
            futures_util::future::join_all((0..extra).map(|_| slot.engine.connect_sibling(&net)))
                .await
                .into_iter()
                .filter_map(|made| made.ok().flatten())
                .collect()
        }
        Err(_) => Vec::new(),
    };
    let next = Arc::new(AtomicUsize::new(0));
    let work = |driver: Option<Arc<dyn Driver>>| {
        let (slot, names, next, lines) = (slot.clone(), names.clone(), next.clone(), lines.clone());
        async move {
            loop {
                let index = next.fetch_add(1, Ordering::SeqCst);
                let Some(name) = names.get(index) else {
                    return;
                };
                if lines.is_closed() {
                    return;
                }
                let read = match &driver {
                    Some(driver) => match driver.sql() {
                        Some(sql) => sql.table_detail(name).await,
                        None => Err(EngineError::Unsupported(
                            "SQL로 읽을 수 없는 연결입니다".into(),
                        )),
                    },
                    None => slot.engine.table_detail(name).await,
                };
                let reply = match read {
                    Ok(detail) => json!({ "index": index, "name": name, "detail": detail }),
                    Err(err) => {
                        let (_, Json(error)) = engine_error(err);
                        json!({ "index": index, "name": name, "error": error })
                    }
                };
                if lines.send(line(reply)).is_err() {
                    return;
                }
            }
        }
    };
    let mut workers = vec![work(None)];
    workers.extend(readers.iter().cloned().map(|driver| work(Some(driver))));
    futures_util::future::join_all(workers).await;
    for driver in readers {
        let _ = tokio::time::timeout(CLOSE_LIMIT, driver.close()).await;
    }
    let _ = lines.send(line(json!({ "done": true })));
}
