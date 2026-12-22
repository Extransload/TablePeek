import { useState } from "react";
import { FILTER_OPS, inEffect, type FilterOp, type FilterState } from "../dataQuery";
import { t } from "../i18n";
import { needsValue, newRow, opLabel, valuePlaceholder } from "./FilterBar";
import { CloseIcon } from "./icons";
import { PhoneSheet } from "./PhoneSheet";

interface PhoneFilterSheetProps {
  columns: string[];
  filter: FilterState;
  // As FilterBar takes them.
  ops?: readonly FilterOp[];
  allowFilteringClause?: string;
  onApply(next: FilterState): void;
  onClose(): void;
}

// One condition at a time: a column, how to compare it, and a value. It joins
// those in effect, which show over the rows (PhoneFilterChips).
export function PhoneFilterSheet({
  columns,
  filter,
  ops = FILTER_OPS,
  allowFilteringClause,
  onApply,
  onClose,
}: PhoneFilterSheetProps) {
  const [row, setRow] = useState(() => newRow(columns[0] ?? "", ops));
  const [allow, setAllow] = useState(filter.allowFiltering === true);
  const wanted = needsValue(row);
  return (
    <PhoneSheet title={t("필터")} onClose={onClose}>
      <form
        className="phone-pad"
        onSubmit={(event) => {
          event.preventDefault();
          onClose();
          onApply({
            ...filter,
            rows: [...filter.rows.filter(inEffect), { ...row, enabled: true, applied: true }],
            allowFiltering: allowFilteringClause === undefined ? filter.allowFiltering : allow,
          });
        }}
      >
        <div className="phone-pair">
          <select
            className="phone-input"
            aria-label={t("컬럼")}
            value={row.column}
            onChange={(event) => setRow({ ...row, column: event.target.value })}
          >
            {columns.map((column) => (
              <option key={column} value={column}>
                {column}
              </option>
            ))}
          </select>
          <select
            className="phone-input"
            aria-label={t("조건")}
            value={row.op}
            onChange={(event) => setRow({ ...row, op: event.target.value as FilterOp })}
          >
            {ops.map((op) => (
              <option key={op} value={op}>
                {opLabel(op)}
              </option>
            ))}
          </select>
        </div>
        {wanted ? (
          <input
            className="phone-input mono"
            aria-label={t("값")}
            placeholder={valuePlaceholder(row)}
            value={row.value}
            autoFocus
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            onChange={(event) => setRow({ ...row, value: event.target.value })}
          />
        ) : null}
        {allowFilteringClause !== undefined ? (
          <label className="phone-check">
            <input type="checkbox" checked={allow} onChange={(event) => setAllow(event.target.checked)} />
            {allowFilteringClause}
          </label>
        ) : null}
        <div className="phone-buttons">
          <button type="submit" className="phone-button primary" disabled={row.column === "" || (wanted && row.value === "")}>
            {t("적용")}
          </button>
        </div>
      </form>
    </PhoneSheet>
  );
}

// The conditions in effect, always in sight over the rows; a press takes one off.
export function PhoneFilterChips({ filter, onApply }: { filter: FilterState; onApply(next: FilterState): void }) {
  const rows = filter.rows.filter(inEffect);
  if (rows.length === 0) {
    return null;
  }
  return (
    <div className="phone-chips">
      {rows.map((row) => {
        const text = row.raw ? row.value : `${row.column} ${opLabel(row.op)}${needsValue(row) ? ` ${row.value}` : ""}`;
        return (
          <button
            key={row.id}
            type="button"
            className="phone-chip"
            aria-label={t("{label} 지우기", { label: text })}
            onClick={() => onApply({ ...filter, rows: rows.filter((entry) => entry.id !== row.id) })}
          >
            <span className="phone-chip-text">{text}</span>
            <CloseIcon size={9} />
          </button>
        );
      })}
    </div>
  );
}
