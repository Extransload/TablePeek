// 내보내기 and 덤프: the 문서 tab's query (or the whole index) through the
// server's export stream (PIT + search_after or scroll, 1,000 at a time)
// into NDJSON (sources, or with `_index`/`_id`), a JSON array, CSV (fields
// picked from the mapping, nested ones as dotted paths, arrays as JSON) or
// `_bulk` lines that import again. 덤프 is the `_bulk` file with the index's
// definition in its head, which 가져오기 can make the index from. The server
// writes the file where the user picked (export_search.rs) as a job in the
// queue; the dialog closes once it starts.

import { useEffect, useMemo, useState } from "react";
import { Select } from "../../../components/Select";
import { Gauge } from "../../../components/Gauge";
import { Spinner } from "../../../components/Spinner";
import { joinPath, RAW_CSV, SaveLocation, startServerExport, useSaveFolder } from "../../../components/SaveLocation";
import { exportBaseName } from "../../../export";
import { t, uiLocale } from "../../../i18n";
import type { ExportPlan } from "../../../store";
import { AdminModal } from "../../mongodb/ui/AdminModal";
import { count, definition, type ExportRequest } from "../api";
import type { Json } from "../json";
import { EXPORT_EXTENSION, dumpHead, type ExportFormat } from "../transfer";
import { requestText, type SearchHost } from "./common";
import { DialogFailure, RequestPreview, useIndexFields } from "./IndexDialogs";

interface ExportDialogProps {
  host: SearchHost;
  index: string;
  query?: Json;
  sort?: Json;
  source?: Json;
  onClose(): void;
}

const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "ndjson", label: "NDJSON (한 줄에 _source 하나)" },
  { value: "ndjson-meta", label: "NDJSON (_index · _id · _source)" },
  { value: "json", label: "JSON 배열" },
  { value: "csv", label: "CSV (중첩은 점 경로)" },
  { value: "bulk", label: "_bulk (다시 가져올 수 있는 동작 + 문서 줄)" },
  { value: "dump", label: "덤프 (인덱스 정의 + _bulk)" },
];

export function ExportDialog(props: ExportDialogProps) {
  const { host, onClose } = props;
  // What to export is fixed when the dialog opens; callers may pass new
  // objects on every render.
  const [initial] = useState({ index: props.index, query: props.query, sort: props.sort, source: props.source });
  const index = initial.index;
  const narrowed = initial.query !== undefined || initial.sort !== undefined || initial.source !== undefined;
  const [whole, setWhole] = useState(!narrowed);
  const [format, setFormat] = useState<ExportFormat>("ndjson");
  const [limit, setLimit] = useState("");
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [extra, setExtra] = useState("");
  const [withId, setWithId] = useState(true);
  const [expected, setExpected] = useState<number | null>(null);
  const [gzip, setGzip] = useState(false);
  const [folder, setFolder] = useSaveFolder();
  const [name, setName] = useState(() => exportBaseName(index));
  // Starting: the definition (덤프) is read and the job handed over.
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const mapped = useIndexFields(host.conn, format === "csv" ? index : "");
  // Leaves of the mapping as `_source` holds them: no multi-fields, no
  // object containers (nested arrays are one JSON cell).
  const fields = useMemo(() => (format !== "csv" || mapped.fields === null ? null : mapped.fields.filter((f) => !f.multi && f.type !== "object").map((f) => f.path)), [format, mapped.fields]);

  // Every field starts picked once the list arrives.
  useEffect(() => {
    if (fields !== null && picked === null) {
      setPicked(new Set(fields));
    }
  }, [fields, picked]);

  const request = useMemo((): ExportRequest | { error: string } => {
    const req: ExportRequest = { index };
    if (!whole) {
      if (initial.query !== undefined) {
        req.query = initial.query;
      }
      if (initial.sort !== undefined) {
        req.sort = initial.sort;
      }
      if (initial.source !== undefined) {
        req.source = initial.source;
      }
    }
    if (limit.trim() !== "") {
      if (!/^\d+$/.test(limit.trim()) || Number(limit) < 1) {
        return { error: t("최대 문서 수: 1 이상의 정수를 쓰세요") };
      }
      req.limit = Number(limit);
    }
    return req;
  }, [index, whole, initial, limit]);

  // How many documents to expect.
  const countQuery = whole ? undefined : initial.query;
  useEffect(() => {
    setExpected(null);
    const controller = new AbortController();
    count(host.conn, index, countQuery, controller.signal).then(setExpected, () => setExpected(null));
    return () => controller.abort();
  }, [host.conn, index, countQuery]);
  const total = expected === null ? null : "error" in request || request.limit === undefined ? expected : Math.min(expected, request.limit);

  const columns = useMemo(() => {
    const out = (fields ?? []).filter((f) => picked?.has(f) ?? true);
    for (const f of extra.split(",").map((x) => x.trim())) {
      if (f !== "" && !out.includes(f)) {
        out.push(f);
      }
    }
    return out;
  }, [fields, picked, extra]);

  const extension = `.${EXPORT_EXTENSION[format]}${gzip ? ".gz" : ""}`;
  const problem =
    "error" in request
      ? request.error
      : format === "csv" && fields !== null && columns.length === 0 && !withId
        ? t("CSV에 쓸 필드를 하나 이상 고르세요")
        : name.trim() === ""
          ? t("파일 이름을 입력하세요")
          : null;
  let command: string | null = null;
  if (!("error" in request)) {
    const body: Record<string, Json> = { size: 1000 };
    if (request.query !== undefined) {
      body.query = request.query;
    }
    if (request.sort !== undefined) {
      body.sort = request.sort;
    }
    if (request.source !== undefined) {
      body._source = request.source;
    }
    command = `${format === "dump" ? `${requestText("GET", `/${index}`)}\n\n` : ""}${requestText("POST", `/${index}/_search`, body)}`;
  }

  const run = async () => {
    if (running || problem !== null || "error" in request || folder === null || (format === "csv" && fields === null && mapped.error === null)) {
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const head = format === "dump" ? dumpHead(index, await definition(host.conn, index)) : "";
      const file = `${name.trim()}${extension}`;
      const plan: ExportPlan = {
        path: joinPath(folder, file),
        overwrite: false,
        format: "raw",
        gzip,
        csv: RAW_CSV,
        native: null,
        head: "",
        tail: "",
        items: [
          {
            name: index,
            entry: file,
            before: "",
            after: "",
            select: null,
            native: false,
            target: "",
            columns: [],
            single_row: false,
            expected_rows: total,
            own_session: false,
            source: { kind: "hits", request, file: { format, fields: format === "csv" ? columns : [], with_id: withId, head } },
          },
        ],
      };
      // The export dock follows it from here, failures included.
      void startServerExport(host.conn, plan, format === "dump" ? t("덤프") : t("내보내기"));
      onClose();
      return;
    } catch (err) {
      setError(err);
    }
    setRunning(false);
  };

  const waitingFields = format === "csv" && fields === null && mapped.error === null;

  return (
    <AdminModal
      title={format === "dump" ? t("덤프") : t("내보내기")}
      path={index}
      className="mg-export-modal"
      busy={running}
      onClose={onClose}
      foot={
        <>
          <span className="spacer" />
          <button type="button" disabled={running} onClick={onClose}>
            {t("취소")}
          </button>
          <button type="button" className="primary gauge-host" disabled={running || problem !== null || waitingFields || folder === null} aria-busy={running} onClick={() => void run()}>
            <Gauge busy={running} value={null} outcome={error !== null ? "error" : "ok"} />
            {t("내보내기")}
          </button>
        </>
      }
    >
      {narrowed ? (
        <div className="mg-checks mg-col" role="radiogroup" aria-label={t("범위")}>
          <label>
            <input type="radio" name="es-export-scope" checked={!whole} disabled={running} onChange={() => setWhole(false)} />
            {t("지금 쿼리 결과")}
          </label>
          <label>
            <input type="radio" name="es-export-scope" checked={whole} disabled={running} onChange={() => setWhole(true)} />
            {t("인덱스 전체")}
          </label>
        </div>
      ) : null}
      <div className="mg-form-grid">
        <label className="mg-form-row">
          <span className="mg-form-label">{t("형식")}</span>
          <Select className="mg-input" disabled={running} value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)}>
            {FORMATS.map((f) => (
              <option key={f.value} value={f.value}>
                {t(f.label)}
              </option>
            ))}
          </Select>
        </label>
        <label className="mg-form-row">
          <span className="mg-form-label">{t("최대 문서 수")}</span>
          <input type="number" min={1} className="mg-input mono" placeholder={t("전체")} disabled={running} value={limit} onChange={(event) => setLimit(event.target.value)} />
        </label>
      </div>
      {format === "dump" ? <p className="panel-dim">{t("첫 줄에 # PUT /{index}와 인덱스 정의(설정·매핑·별칭)를 쓰고 그 뒤에 _bulk 줄을 씁니다. 가져오기가 이 파일로 인덱스를 다시 만들 수 있습니다.", { index })}</p> : null}
      {format === "bulk" ? <p className="panel-dim">{t("동작 줄에 _index를 쓰지 않아 어느 인덱스로든 다시 가져올 수 있습니다.")}</p> : null}
      {format === "csv" ? (
        <>
          <div className="mg-export-fieldhead">
            <span className="mg-form-label">{fields === null ? t("매핑에서 필드를 읽는 중…") : t("필드 (매핑에서 {fields}개)", { fields: fields.length })}</span>
            <span className="spacer" />
            <button type="button" className="mg-qbtn" disabled={running || fields === null} onClick={() => setPicked(new Set(fields ?? []))}>
              {t("모두")}
            </button>
            <button type="button" className="mg-qbtn" disabled={running || fields === null} onClick={() => setPicked(new Set())}>
              {t("없음")}
            </button>
          </div>
          {mapped.error !== null ? <DialogFailure error={mapped.error} context="export" /> : null}
          <div className="mg-export-fields">
            {waitingFields ? <Spinner size={12} /> : null}
            <label className="mono">
              <input type="checkbox" checked={withId} disabled={running} onChange={(event) => setWithId(event.target.checked)} />
              _id
            </label>
            {(fields ?? []).map((f) => (
              <label key={f} className="mono">
                <input
                  type="checkbox"
                  checked={picked?.has(f) ?? true}
                  disabled={running}
                  onChange={(event) => {
                    const next = new Set(picked ?? fields ?? []);
                    if (event.target.checked) {
                      next.add(f);
                    } else {
                      next.delete(f);
                    }
                    setPicked(next);
                  }}
                />
                {f}
              </label>
            ))}
          </div>
          <label className="mg-form-row">
            <span className="mg-form-label">{t("매핑에 없는 필드 더하기 (쉼표로 구분, 점 경로)")}</span>
            <input type="text" className="mg-input mono" spellCheck={false} disabled={running} value={extra} onChange={(event) => setExtra(event.target.value)} />
          </label>
        </>
      ) : null}
      <RequestPreview text={command} problem={problem} />
      <span className="panel-dim">{t("서버가 1,000건씩 끝까지 읽습니다 (PIT + search_after, 또는 scroll).")}</span>
      {total !== null ? <span className="panel-dim">{t("문서 {count}개를 내보냅니다", { count: total.toLocaleString(uiLocale()) })}</span> : null}
      <label className="check-row">
        <input type="checkbox" checked={gzip} disabled={running} onChange={(event) => setGzip(event.target.checked)} />
        <span>{`${t("Gzip으로 압축")} (.${EXPORT_EXTENSION[format]}.gz)`}</span>
      </label>
      <SaveLocation folder={folder} name={name} extension={extension} disabled={running} onFolder={setFolder} onName={setName} />
      <DialogFailure error={error} context="export" />
    </AdminModal>
  );
}
