import { useMemo } from "react";
import { quoteIdentifier } from "../dataQuery";
import type { SqlDialect } from "../engines/sqlDialect";
import { t } from "../i18n";
import { PlayIcon, StopIcon } from "./icons";

interface PhoneSqlKeysProps {
  // The tables and their columns, as completion has them.
  schema: Record<string, { name: string }[]>;
  // The SQL typed so far: the tables it names offer their columns.
  sql: string;
  dialect: SqlDialect | undefined;
  running: boolean;
  onKey(text: string, word: boolean): void;
  onRun(): void;
  onStop(): void;
}

const WORDS_FIRST = ["SELECT", "FROM", "WHERE"];
const MARKS = ["*", "(", ")", ";", "'", "=", ">", "<", "%", ","];
const WORDS_LAST = ["AND", "ORDER BY", "DESC", "LIMIT", "GROUP BY", "JOIN", "ON"];
const TABLES_MAX = 20;
const COLUMNS_MAX = 40;
const PLAIN_NAME = /^[a-z_][a-z0-9_]*$/;

// Tables, those the SQL already names first, and the columns of those.
export function namesFor(schema: Record<string, { name: string }[]>, sql: string): { tables: string[]; columns: string[] } {
  const words = new Set(sql.toLowerCase().match(/[\p{L}\p{N}_$]+/gu) ?? []);
  const names = Object.keys(schema);
  const used = names.filter((name) => words.has((name.split(".").pop() ?? name).toLowerCase()));
  const columns = new Set(used.flatMap((name) => schema[name].map((column) => column.name)));
  const rest = names.filter((name) => !used.includes(name));
  return { tables: [...used, ...rest].slice(0, TABLES_MAX), columns: [...columns].slice(0, COLUMNS_MAX) };
}

// Over a phone's keyboard while SQL is typed: the marks its letters hide, the
// words SQL is made of and the names in this database, with Run always at the
// end. Pressing one leaves the keyboard up.
export function PhoneSqlKeys({ schema, sql, dialect, running, onKey, onRun, onStop }: PhoneSqlKeysProps) {
  const names = useMemo(() => namesFor(schema, sql), [schema, sql]);
  const quoted = (name: string): string =>
    dialect === undefined || PLAIN_NAME.test(name) ? name : quoteIdentifier(name, dialect);
  const key = (label: string, text: string, word: boolean, kind: string) => (
    <button key={`${kind}:${label}`} type="button" className={`phone-key ${kind}`} onClick={() => onKey(text, word)}>
      {label}
    </button>
  );
  return (
    // The editor keeps the focus, and with it the keyboard.
    <div className="phone-keys" onMouseDown={(event) => event.preventDefault()}>
      <div className="phone-keys-strip">
        {WORDS_FIRST.map((word) => key(word, word, true, "word"))}
        {MARKS.map((mark) => key(mark, mark, false, "mark"))}
        {WORDS_LAST.map((word) => key(word, word, true, "word"))}
        {names.columns.map((name) => key(name, quoted(name), true, "column"))}
        {names.tables.map((name) => key(name, quoted(name), true, "table"))}
      </div>
      <button type="button" className="phone-run" onClick={running ? onStop : onRun}>
        {running ? <StopIcon size={10} /> : <PlayIcon size={10} />}
        {running ? t("정지") : t("실행")}
      </button>
    </div>
  );
}
