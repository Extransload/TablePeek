import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { writeClipboard } from "../clipboard";
import type { GridColumnSpec } from "../grid/columns";
import type { RowSource } from "../grid/rowSource";
import { classifyCell } from "../grid/valueKind";
import { t, uiLocale } from "../i18n";
import { animate, DURATION, EASE } from "../motion";
import { cellToString } from "../rowOps";
import { ChevronIcon, CloseIcon, CopyIcon, LinkIcon, PencilIcon } from "./icons";
import { PhoneSheet } from "./PhoneSheet";

interface PhoneRowCardProps {
  title: string;
  source: RowSource;
  columns: string[];
  row: number;
  // The row's place among all of them: the page's first row, and how many
  // there are where that is known.
  offset: number;
  total: number;
  specs: (GridColumnSpec | null)[] | null;
  // Each column's declared type, by its lower-case name.
  types: ReadonlyMap<string, string | null>;
  canEdit(col: number): boolean;
  // Columns whose value points at another table's row.
  linked: ReadonlySet<string>;
  onOpenReference(col: number): void;
  onStep(row: number): void;
  // Resolves false when nothing was changed (cancelled, or refused).
  onSave(col: number, value: string | null): Promise<boolean>;
  onNotify(message: string): void;
  onClose(): void;
}

// Slid this far sideways, letting go goes to the next row.
const STEP_SLIDE = 60;
// A value longer than this is edited over several lines.
const LONG_VALUE = 40;

// A whole row, one field under another, as nothing else on a phone can show
// it. Slid sideways it goes to the next row; the pencil edits one field.
export function PhoneRowCard({
  title,
  source,
  columns,
  row,
  offset,
  total,
  specs,
  types,
  canEdit,
  linked,
  onOpenReference,
  onStep,
  onSave,
  onNotify,
  onClose,
}: PhoneRowCardProps) {
  const [, setVersion] = useState(0);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [toNull, setToNull] = useState(false);
  const [saving, setSaving] = useState(false);
  const fieldsRef = useRef<HTMLDivElement | null>(null);
  const editRef = useRef<HTMLDivElement | null>(null);
  const slideRef = useRef<{ id: number; x: number; y: number; going: boolean } | null>(null);
  const cameFromRef = useRef(0);

  // Cells still loading arrive through the source.
  useEffect(() => source.onUpdate?.(() => setVersion((value) => value + 1)), [source]);

  // The next row comes in from the side it was called from.
  useEffect(() => {
    const fields = fieldsRef.current;
    if (fields === null) {
      return;
    }
    fields.style.transform = "";
    fields.scrollTop = 0;
    if (cameFromRef.current !== 0) {
      animate(
        fields,
        [{ transform: `translateX(${cameFromRef.current * 120}px)`, opacity: 0.2 }, { transform: "none", opacity: 1 }],
        { duration: DURATION.base, easing: EASE.out },
      );
      cameFromRef.current = 0;
    }
  }, [row]);

  // The field being edited stays in sight as the keyboard comes up under it.
  useEffect(() => {
    if (editing === null) {
      return;
    }
    const show = (): void => editRef.current?.scrollIntoView({ block: "nearest" });
    show();
    window.addEventListener("resize", show);
    window.visualViewport?.addEventListener("resize", show);
    return () => {
      window.removeEventListener("resize", show);
      window.visualViewport?.removeEventListener("resize", show);
    };
  }, [editing]);

  function step(by: 1 | -1): boolean {
    const next = row + by;
    if (next < 0 || next >= source.rowCount) {
      return false;
    }
    cameFromRef.current = by;
    onStep(next);
    return true;
  }

  function startEdit(col: number): void {
    const value = source.cell(row, col);
    setDraft(cellToString(value) ?? "");
    setToNull(value === null);
    setEditing(col);
  }

  async function save(col: number): Promise<void> {
    const before = cellToString(source.cell(row, col));
    const next = toNull ? null : draft;
    if (next === before) {
      setEditing(null);
      return;
    }
    setSaving(true);
    try {
      if (await onSave(col, next)) {
        setEditing(null);
      }
    } finally {
      setSaving(false);
    }
  }

  function slide(event: ReactPointerEvent<HTMLDivElement>): void {
    const from = slideRef.current;
    const fields = fieldsRef.current;
    if (from === null || from.id !== event.pointerId || fields === null) {
      return;
    }
    const dx = event.clientX - from.x;
    if (!from.going && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(event.clientY - from.y)) {
      from.going = true;
      fields.setPointerCapture(event.pointerId);
    }
    if (from.going) {
      fields.style.transform = `translateX(${dx * 0.6}px)`;
    }
  }

  function endSlide(event: ReactPointerEvent<HTMLDivElement>): void {
    const from = slideRef.current;
    slideRef.current = null;
    if (from === null || !from.going || fieldsRef.current === null) {
      return;
    }
    const dx = event.clientX - from.x;
    if (event.type !== "pointerup" || Math.abs(dx) <= STEP_SLIDE || !step(dx < 0 ? 1 : -1)) {
      fieldsRef.current.style.transform = "";
    }
  }

  function editor(col: number) {
    const spec = specs?.[col] ?? null;
    const label = columns[col];
    const change = (value: string): void => {
      setDraft(value);
      setToNull(false);
    };
    const shown = toNull ? "" : draft;
    const listed = spec !== null && (spec.kind === "enum" || spec.kind === "boolean") ? spec.options : undefined;
    if (listed !== undefined) {
      return (
        <select className="phone-input mono" aria-label={label} value={shown} onChange={(event) => change(event.target.value)}>
          {listed.includes(shown) ? null : <option value={shown}>{toNull ? "NULL" : shown}</option>}
          {listed.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    }
    const shared = {
      autoFocus: true,
      "aria-label": label,
      value: shown,
      placeholder: toNull ? "NULL" : undefined,
      spellCheck: false,
      autoCapitalize: "off",
      autoComplete: "off",
    };
    if (draft.includes("\n") || draft.length > LONG_VALUE) {
      return <textarea {...shared} className="phone-input mono" rows={5} onChange={(event) => change(event.target.value)} />;
    }
    const numeric = spec?.kind === "number";
    return (
      <span className="phone-edit-line">
        <input
          {...shared}
          className="phone-input mono"
          inputMode={numeric ? "decimal" : undefined}
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void save(col);
            }
          }}
        />
        {/* A phone's number keys may have no minus. */}
        {numeric ? (
          <button
            type="button"
            className="phone-button sign"
            aria-label={t("부호 바꾸기")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => change(shown.startsWith("-") ? shown.slice(1) : `-${shown}`)}
          >
            ±
          </button>
        ) : null}
      </span>
    );
  }

  const place = (offset + row + 1).toLocaleString(uiLocale());
  return (
    <PhoneSheet
      title={title}
      className="card"
      onClose={() => (editing === null ? onClose() : setEditing(null))}
      actions={
        <>
          <button type="button" className="phone-icon back" aria-label={t("이전 행")} disabled={row === 0 || editing !== null} onClick={() => step(-1)}>
            <ChevronIcon size={14} />
          </button>
          <span className="phone-card-place">{`${place} / ${total.toLocaleString(uiLocale())}`}</span>
          <button
            type="button"
            className="phone-icon"
            aria-label={t("다음 행")}
            disabled={row >= source.rowCount - 1 || editing !== null}
            onClick={() => step(1)}
          >
            <ChevronIcon size={14} />
          </button>
          <button type="button" className="phone-icon" aria-label={t("닫기")} onClick={onClose}>
            <CloseIcon size={12} />
          </button>
        </>
      }
    >
      <div
        className={`phone-fields${editing === null ? "" : " editing"}`}
        ref={fieldsRef}
        onPointerDown={(event) => {
          if (editing === null && event.isPrimary) {
            slideRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, going: false };
          }
        }}
        onPointerMove={slide}
        onPointerUp={endSlide}
        onPointerCancel={endSlide}
      >
        {columns.map((column, col) => {
          const value = source.cell(row, col);
          const type = types.get(column.toLowerCase())?.toLowerCase() ?? null;
          const head = (
            <div className="phone-field-head">
              <span className="phone-field-name">{column}</span>
              {type !== null ? <span className="phone-field-type">{type}</span> : null}
            </div>
          );
          if (editing === col) {
            return (
              <div className="phone-field open" key={col} ref={editRef}>
                {head}
                {editor(col)}
                <div className="phone-buttons">
                  {(specs?.[col]?.nullable ?? true) && !toNull ? (
                    <button type="button" className="phone-button null" disabled={saving} onClick={() => setToNull(true)}>
                      NULL
                    </button>
                  ) : null}
                  <button type="button" className="phone-button" disabled={saving} onClick={() => setEditing(null)}>
                    {t("취소")}
                  </button>
                  <button type="button" className="phone-button primary" disabled={saving} onClick={() => void save(col)}>
                    {t("저장")}
                  </button>
                </div>
              </div>
            );
          }
          // A new row's value not given yet, or one the database will write.
          const written = source.cellState?.(row, col) === "default" ? "DEFAULT" : (source.cellExpr?.(row, col) ?? null);
          const text = value === undefined ? "…" : value === null ? "NULL" : value === "" ? "EMPTY" : (cellToString(value) ?? "");
          const kind = classifyCell(value, specs?.[col]?.kind);
          const blank = value === undefined || value === null || value === "";
          return (
            <div className="phone-field" key={col}>
              {head}
              <div className="phone-field-row">
                <span className={`phone-field-value${blank ? " blank" : kind === null ? "" : ` jv-${kind}`}`}>
                  {written ?? text}
                </span>
                {linked.has(column) && !blank ? (
                  <button type="button" className="phone-icon" aria-label={t("참조 행 열기")} onClick={() => onOpenReference(col)}>
                    <LinkIcon size={13} />
                  </button>
                ) : null}
                {blank ? null : (
                  <button
                    type="button"
                    className="phone-icon"
                    aria-label={t("값 복사")}
                    onClick={() => {
                      let failed: string | null = null;
                      void writeClipboard(text, (message) => {
                        failed = message;
                      }).then(() => onNotify(failed ?? t("복사했습니다")));
                    }}
                  >
                    <CopyIcon size={13} />
                  </button>
                )}
                {canEdit(col) && value !== undefined ? (
                  <button type="button" className="phone-icon" aria-label={t("수정")} onClick={() => startEdit(col)}>
                    <PencilIcon size={13} />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </PhoneSheet>
  );
}

// What an edit made on a phone runs, asked every time whatever the safe mode:
// a slip of the thumb mustn't change the database.
export function PhoneReview({ sql, onRun, onClose }: { sql: string; onRun(): void; onClose(): void }) {
  return (
    <PhoneSheet title={t("실행 전 확인")} onClose={onClose}>
      <div className="phone-pad">
        <p className="phone-lead">{t("다음 {count}개 문장이 데이터를 변경합니다.", { count: 1 })}</p>
        <pre className="phone-sql mono">{sql}</pre>
        <div className="phone-buttons">
          <button type="button" className="phone-button" onClick={onClose}>
            {t("취소")}
          </button>
          <button type="button" className="phone-button primary" onClick={onRun}>
            {t("실행")}
          </button>
        </div>
      </div>
    </PhoneSheet>
  );
}
