// Rows a statement returned, put in another order by the page: its statement
// isn't run again, as a heavy or changing one mustn't be for a look at its
// rows another way.

import { cellToString } from "../rowOps";

export interface RowSort {
  // The column's place in the statement's own order.
  col: number;
  dir: "asc" | "desc";
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const PLAIN = /^([+-]?)(\d*)\.?(\d*)$/;

// Two numbers a double can't tell apart (long ids, exact decimals), by their
// digits.
function compareDigits(a: string, b: string): number {
  const [x, y] = [PLAIN.exec(a), PLAIN.exec(b)];
  if (x === null || y === null) {
    return 0;
  }
  const places = Math.max(x[3].length, y[3].length);
  const whole = (parts: RegExpExecArray): bigint =>
    BigInt(`${parts[2]}${parts[3].padEnd(places, "0")}` || "0") * (parts[1] === "-" ? -1n : 1n);
  const [m, n] = [whole(x), whole(y)];
  return m < n ? -1 : m > n ? 1 : 0;
}

// Compares two rows by one column, NULLs aside. Text that reads as a number in
// every row (an exact decimal, a long id) compares as one.
function comparer(texts: (string | null)[]): (a: number, b: number) => number {
  if (texts.every((text) => text === null || NUMBER.test(text))) {
    const numbers = Float64Array.from(texts, (text) => (text === null ? 0 : Number(text)));
    return (a, b) => {
      const [x, y] = [numbers[a], numbers[b]];
      return x < y ? -1 : x > y ? 1 : compareDigits(texts[a] ?? "", texts[b] ?? "");
    };
  }
  const { compare } = new Intl.Collator();
  return (a, b) => compare(texts[a] ?? "", texts[b] ?? "");
}

// Which row comes where: the first of `sorts` decides, the next among equals,
// and rows equal in all keep the statement's order. NULLs come last either way.
export function sortedOrder(rows: unknown[][], sorts: RowSort[]): Uint32Array {
  const keys = sorts.map(({ col, dir }) => {
    const texts = rows.map((row) => cellToString(row[col]));
    return { texts, compare: comparer(texts), sign: dir === "asc" ? 1 : -1 };
  });
  const order = Uint32Array.from(rows, (_, index) => index);
  return order.sort((a, b) => {
    for (const { texts, compare, sign } of keys) {
      const [x, y] = [texts[a] === null, texts[b] === null];
      if (x || y) {
        if (x !== y) {
          return x ? 1 : -1;
        }
        continue;
      }
      const found = compare(a, b);
      if (found !== 0) {
        return found * sign;
      }
    }
    return a - b;
  });
}
