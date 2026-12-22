import { describe, expect, it } from "vitest";
import { sortedOrder } from "./grid/sortRows";
import { WindowedRowSource } from "./grid/windowSource";

function column(values: unknown[], dir: "asc" | "desc" = "asc"): unknown[] {
  const rows = values.map((value) => [value]);
  return [...sortedOrder(rows, [{ col: 0, dir }])].map((index) => values[index]);
}

describe("sortedOrder", () => {
  it("orders numbers by value, sent as text too", () => {
    expect(column([10, 9, -1])).toEqual([-1, 9, 10]);
    expect(column(["10.50", "9", "-1.2"])).toEqual(["-1.2", "9", "10.50"]);
  });

  it("tells apart ids and decimals a double can't", () => {
    expect(column(["9007199254740993", "9007199254740992"])).toEqual(["9007199254740992", "9007199254740993"]);
    expect(column(["-0.10000000000000000002", "-0.10000000000000000003"], "desc")).toEqual([
      "-0.10000000000000000002",
      "-0.10000000000000000003",
    ]);
  });

  it("keeps NULLs last either way", () => {
    expect(column([null, "b", "a"])).toEqual(["a", "b", null]);
    expect(column([null, "b", "a"], "desc")).toEqual(["b", "a", null]);
  });

  it("orders equal rows by the next column, then as they came", () => {
    const rows = [
      ["b", 1],
      ["a", 2],
      ["a", 3],
      ["a", 2],
    ];
    expect([
      ...sortedOrder(rows, [
        { col: 0, dir: "asc" },
        { col: 1, dir: "desc" },
      ]),
    ]).toEqual([2, 1, 3, 0]);
  });
});

describe("WindowedRowSource.sorted", () => {
  const server = [
    ["c", 1],
    ["a", 2],
    ["b", 3],
  ];

  function source(fetched: number[] = []): WindowedRowSource {
    return new WindowedRowSource({
      columns: ["name", "id"],
      rowCount: server.length,
      windowSize: 2,
      fetchWindow: (offset, limit) => {
        fetched.push(offset);
        return Promise.resolve(server.slice(offset, offset + limit).map((row) => [...row]));
      },
    });
  }

  const shown = (rows: WindowedRowSource): unknown[][] =>
    server.map((_, row) => rows.columns.map((_, col) => rows.baseCell(row, col)));

  it("sorts every row and goes back to the statement's order", async () => {
    const byName = await source().sorted([{ col: 0, dir: "asc" }]);
    expect(shown(byName)).toEqual([
      ["a", 2],
      ["b", 3],
      ["c", 1],
    ]);
    expect(shown(await byName.sorted([]))).toEqual(server);
  });

  it("follows a column moved before and after sorting", async () => {
    const first = source();
    await first.ensureRow(0);
    first.moveColumn(1, 0);
    const sorted = await first.sorted([{ col: first.statementColumn(1), dir: "asc" }]);
    expect(shown(sorted)).toEqual([
      [2, "a"],
      [3, "b"],
      [1, "c"],
    ]);
    expect(sorted.sortMarks()).toEqual([{ columnIndex: 1, dir: "asc" }]);
    sorted.moveColumn(0, 1);
    expect(shown(sorted)[0]).toEqual(["a", 2]);
    expect(sorted.sortMarks()).toEqual([{ columnIndex: 0, dir: "asc" }]);
    // The server's own row and column: what an edit there must name.
    expect(sorted.storedCell(0, 0)).toEqual({ row: 1, col: 0 });
  });

  it("keeps an applied change through another sort", async () => {
    const sorted = await source().sorted([{ col: 0, dir: "asc" }]);
    sorted.setCell(0, 0, "z");
    expect(shown(await sorted.sorted([{ col: 0, dir: "desc" }]))[0]).toEqual(["z", 2]);
  });

  it("doesn't read again the rows it has", async () => {
    const fetched: number[] = [];
    const rows = source(fetched);
    rows.baseCell(0, 0);
    await rows.sorted([{ col: 0, dir: "asc" }]);
    expect(fetched).toEqual([0, 2]);
  });
});
