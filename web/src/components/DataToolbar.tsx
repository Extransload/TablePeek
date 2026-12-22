import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useMenuDismiss } from "./useMenuDismiss";
import type { DataTab } from "../tabs";
import { t, uiLocale } from "../i18n";
import { withHint } from "../shortcuts";
import { ChevronIcon, ColumnsIcon, FilterIcon, ListIcon, PlusIcon, RefreshIcon } from "./icons";
import { RollingNumber } from "./RollingNumber";
import { Gauge } from "./Gauge";

interface NumBoxProps {
  value: number;
  min: number;
  max?: number;
  disabled: boolean;
  title: string;
  onCommit(value: number): void;
}

function NumBox({ value, min, max, disabled, title, onCommit }: NumBoxProps) {
  const [text, setText] = useState(String(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setText(String(value));
    }
  }, [value]);

  function commit(): void {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      setText(String(value));
      return;
    }
    let next = Math.trunc(parsed);
    next = Math.max(min, next);
    if (max !== undefined) {
      next = Math.min(max, next);
    }
    setText(String(next));
    if (next !== value) {
      onCommit(next);
    }
  }

  return (
    <input
      type="number"
      className="num-box"
      value={text}
      min={min}
      max={max}
      disabled={disabled}
      title={title}
      spellCheck={false}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={() => {
        focusedRef.current = false;
        commit();
      }}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          // Leaving the box commits it: once, not again on the blur.
          (event.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

interface PageSizeMenuProps {
  tab: DataTab;
  running: boolean;
  counting: boolean;
  hasMeta: boolean;
  // Pages come by the server's token: OFFSET is reached by the server
  // walking the rows before it, which the footer shows.
  cursorPaging: boolean;
  onLimit(limit: number): void;
  onOffset(offset: number): void;
  onCount(): void;
}

// LIMIT, OFFSET and an exact COUNT, kept behind the page size so the footer
// stays one quiet line.
function PageSizeMenu({ tab, running, counting, hasMeta, cursorPaging, onLimit, onOffset, onCount }: PageSizeMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dismiss = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, rootRef, dismiss);
  return (
    <div className="page-size-menu" ref={rootRef}>
      <button
        type="button"
        className={open ? "icon-button page-size-button active" : "icon-button page-size-button"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("가져올 행 수 (LIMIT)")}
        onClick={() => setOpen((value) => !value)}
        title={`${t("가져올 행 수 (LIMIT)")} · ${t("{count}행씩", { count: tab.pageSize.toLocaleString(uiLocale()) })}`}
      >
        <ListIcon size={13} />
      </button>
      {open ? (
        <div className="page-size-panel" role="dialog" aria-label={t("페이지 설정")}>
          <label className="page-size" title={t("가져올 행 수 (LIMIT)")}>
            LIMIT
            <NumBox
              value={tab.pageSize}
              min={1}
              max={MAX_LIMIT}
              disabled={running}
              title="LIMIT"
              onCommit={onLimit}
            />
          </label>
          <label
            className="page-size"
            title={cursorPaging ? t("시작 행 (OFFSET) · 서버가 앞의 행을 건너뛰어 갑니다") : t("시작 행 (OFFSET)")}
          >
            OFFSET
            <NumBox
              value={tab.offset}
              min={0}
              disabled={running}
              title="OFFSET"
              onCommit={(offset) => {
                // The footer shows the way there (and its stop) once the menu is out of the way.
                setOpen(false);
                onOffset(offset);
              }}
            />
          </label>
          <button
            type="button"
            disabled={running || counting || !hasMeta}
            onClick={onCount}
            title={t("정확한 총 행 수 (COUNT) 새로고침")}
          >
            {counting ? t("계산 중…") : "COUNT"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

// The rows a table view holds in all, when known: counted (exact) or the
// driver's estimate.
export interface DataTotal {
  rows: number;
  exact: boolean;
}

// A far page reached, or rows counted, in steps on the server: how far it
// got (0 to 1, null when unknown) and its stop.
export interface DataProgress {
  label: string;
  fraction: number | null;
  onCancel(): void;
}

interface DataTabToolbarProps {
  // A phone's width: the views, the filter, the rows' place and paging; the
  // rest is in the top bar's menu.
  phone?: boolean;
  tab: DataTab;
  // The Data | Structure | Index switch, which leads the footer.
  viewTabs: ReactNode;
  // The refresh and filter shortcuts as the keymap has them, for the tooltips.
  refreshHint?: string;
  filterHint?: string;
  total: DataTotal | null;
  running: boolean;
  // The engine pages by the server's token (capabilities.cursor_paging):
  // Next follows the last result's token, Prev goes back along the tab's.
  cursorPaging: boolean;
  // The rows are on their way (a run, or an open about to start one).
  loading: boolean;
  counting: boolean;
  // A walk to a far page or a count in steps running for this tab.
  progress: DataProgress | null;
  filterOpen: boolean;
  columnsOpen: boolean;
  // The column list, opened over its button.
  columnsPicker?: ReactNode;
  onRefresh(): void;
  onToggleFilter(): void;
  onToggleColumns(): void;
  onInsertRow(): void;
  onLimit(limit: number): void;
  onOffset(offset: number): void;
  onCount(): void;
  onPrev(): void;
  onNext(): void;
}

const MAX_LIMIT = 500000;

// "1–300 / 1,126 rows": the rows on this page and how many there are.
function rangeText(offset: number, shown: number, total: DataTotal | null): string {
  if (shown === 0 && offset === 0) {
    return t("행 없음");
  }
  const range = `${(offset + 1).toLocaleString(uiLocale())}–${(offset + shown).toLocaleString(uiLocale())}`;
  if (total === null) {
    return t("{range} / ?행", { range });
  }
  // `count` gives English its singular: "1–1 of 1 row".
  const values = { range, total: total.rows.toLocaleString(uiLocale()), count: total.rows };
  return total.exact ? t("{range} / {total}행", values) : t("{range} / ≈ {total}행", values);
}

// The Data view's footer: the views and + Row on the
// left, where the page sits among all the rows in the middle, and filters,
// columns and paging on the right.
export function DataTabToolbar({
  phone = false,
  tab,
  viewTabs,
  refreshHint,
  filterHint,
  total,
  running,
  cursorPaging,
  loading,
  counting,
  progress,
  filterOpen,
  columnsOpen,
  columnsPicker,
  onRefresh,
  onToggleFilter,
  onToggleColumns,
  onInsertRow,
  onLimit,
  onOffset,
  onCount,
  onPrev,
  onNext,
}: DataTabToolbarProps) {
  const meta = tab.meta;
  const hasMeta = meta !== undefined;
  const canInsert = hasMeta && meta.sourceTable !== null;
  const size = Math.max(1, tab.pageSize);
  const page = Math.floor(Math.max(0, tab.offset) / size) + 1;
  const pages = total !== null ? Math.max(1, Math.ceil(total.rows / size)) : null;
  const fullPage = hasMeta && (meta.rowCount >= size || meta.truncated);
  const busy = running || progress !== null;
  const nextEnabled =
    hasMeta &&
    !busy &&
    (cursorPaging
      ? meta.nextPage !== undefined && !(total !== null && total.exact && tab.offset + meta.rowCount >= total.rows)
      : total !== null && total.exact && pages !== null
        ? page < pages
        : fullPage);
  const prevEnabled = hasMeta && !busy && tab.offset !== 0;
  const place = (
      <div className="footer-middle">
        {progress !== null ? (
          <span className="row-range step-progress gauge-host" role="status" aria-live="polite">
            <Gauge busy value={progress.fraction} step={progress.label} />
            <RollingNumber value={progress.label} />
            <button type="button" className="footer-button" onClick={progress.onCancel} title={t("중지")}>
              {t("중지")}
            </button>
          </span>
        ) : hasMeta && tab.error !== undefined && tab.errorFrom !== "apply" ? (
          // A failed reload or filter: the rows shown are the last ones read,
          // so neither their place nor a total is known.
          <span className="row-range stale" title={t("다시 불러오지 못해 이전 결과를 보여 주고 있습니다")}>
            {t("이전 결과 · {count}행", { count: meta.rowCount.toLocaleString(uiLocale()) })}
          </span>
        ) : hasMeta ? (
          <button
            type="button"
            className="row-range gauge-host"
            disabled={busy || counting}
            onClick={onCount}
            title={t("정확한 행 수 세기")}
            aria-busy={counting}
          >
            <Gauge busy={counting} />
            <RollingNumber value={rangeText(Math.max(0, tab.offset), meta.rowCount, total)} />
          </button>
        ) : running || loading ? (
          <span className="row-range delayed-in">{t("불러오는 중…")}</span>
        ) : null}
      </div>
  );
  if (phone) {
    return (
      <>
        {viewTabs}
        <button
          type="button"
          className={`phone-icon${filterOpen ? " active" : ""}`}
          aria-label={t("필터")}
          onClick={onToggleFilter}
        >
          <FilterIcon size={13} />
        </button>
        {place}
        <button type="button" className="phone-icon back" aria-label={t("이전 페이지")} disabled={!prevEnabled} onClick={onPrev}>
          <ChevronIcon size={11} />
        </button>
        <button type="button" className="phone-icon" aria-label={t("다음 페이지")} disabled={!nextEnabled} onClick={onNext}>
          <ChevronIcon size={11} />
        </button>
      </>
    );
  }
  return (
    <>
      <div className="footer-start">
        {viewTabs}
        <button
          type="button"
          className="footer-button"
          disabled={running || !canInsert}
          onClick={onInsertRow}
          title={t("새 행 추가 (변경사항 적용 시 저장)")}
        >
          <PlusIcon size={11} />
          <span className="footer-label">{t("새 행")}</span>
        </button>
      </div>
      {place}
      <div className="footer-end">
        <button
          type="button"
          className={filterOpen ? "footer-button active" : "footer-button"}
          onClick={onToggleFilter}
          title={withHint(t("필터 표시/숨김"), filterHint)}
        >
          <FilterIcon size={11} />
          <span className="footer-label">{t("필터")}</span>
        </button>
        <span className="footer-anchor">
          <button
            type="button"
            className={columnsOpen ? "footer-button active" : "footer-button"}
            onClick={onToggleColumns}
            title={t("컬럼 표시/숨김·순서")}
          >
            <ColumnsIcon size={11} />
            <span className="footer-label">{t("컬럼")}</span>
          </button>
          {columnsPicker}
        </span>
        <button
          type="button"
          className="icon-button"
          disabled={running}
          onClick={onRefresh}
          title={withHint(t("데이터 새로고침"), refreshHint)}
        >
          <RefreshIcon size={12} />
        </button>
        <PageSizeMenu
          tab={tab}
          running={busy}
          counting={counting}
          hasMeta={hasMeta}
          cursorPaging={cursorPaging}
          onLimit={onLimit}
          onOffset={onOffset}
          onCount={onCount}
        />
        <span className="page-nav">
          <button
            type="button"
            disabled={!prevEnabled}
            onClick={onPrev}
            title={t("이전 페이지")}
            aria-label={t("이전 페이지")}
          >
            ‹
          </button>
          <span className="page-label" title={t("페이지")}>
            <RollingNumber
              value={pages === null ? String(page) : total?.exact ? `${page} / ${pages}` : `${page} / ≈${pages}`}
            />
          </span>
          <button
            type="button"
            disabled={!nextEnabled}
            onClick={onNext}
            title={t("다음 페이지")}
            aria-label={t("다음 페이지")}
          >
            ›
          </button>
        </span>
      </div>
    </>
  );
}
