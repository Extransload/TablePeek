import { describe, expect, it } from "vitest";
import {
  addSample,
  advanceExport,
  etaOf,
  exportFraction,
  exportItemLine,
  formatDuration,
  formatEta,
  initialExport,
  preparingExport,
  ratesOf,
  waitedMs,
  type ExportSample,
} from "./exportLive";
import type { ExportPlan, ExportProgress } from "./store";

// Polls every 500 ms from `from`, each adding `rowsPerPoll` rows and ten bytes a row.
function poll(samples: ExportSample[], from: number, polls: number, rowsPerPoll: number): ExportSample[] {
  let list = samples;
  let last = list[list.length - 1] ?? { at: from, rows: 0, bytes: 0 };
  for (let step = 1; step <= polls; step += 1) {
    const next = { at: last.at + 500, rows: last.rows + rowsPerPoll, bytes: last.bytes + rowsPerPoll * 10 };
    list = addSample(list, next);
    last = next;
  }
  return list;
}

describe("export rates and time left", () => {
  it("reads a steady speed and the time left from the estimate", () => {
    const samples = poll([{ at: 0, rows: 0, bytes: 0 }], 0, 20, 500);
    const rates = ratesOf(samples);
    expect(rates.rowsPerSec).toBe(1000);
    expect(rates.bytesPerSec).toBe(10_000);
    // The window holds the last five seconds only.
    expect(rates.spanMs).toBe(5000);
    // 10,000 of 100,000 rows at 1,000 rows/s: 90 s left.
    expect(etaOf(10_000, 100_000, rates)).toBe(90_000);
  });

  it("waits for a steady speed before saying how long is left", () => {
    const samples = poll([{ at: 0, rows: 0, bytes: 0 }], 0, 1, 500);
    expect(ratesOf(samples).rowsPerSec).toBeNull();
    expect(etaOf(500, 100_000, ratesOf(poll(samples, 0, 2, 500)))).toBeNull();
  });

  it("lets a stall slow the speed and grow the time left, then hides it", () => {
    let samples = poll([{ at: 0, rows: 0, bytes: 0 }], 0, 20, 500);
    const rows = samples[samples.length - 1].rows;
    let previous = etaOf(rows, 100_000, ratesOf(samples)) ?? 0;
    for (let step = 0; step < 10; step += 1) {
      samples = poll(samples, 0, 1, 0);
      const rates = ratesOf(samples);
      const eta = etaOf(rows, 100_000, rates);
      expect(rates.rowsPerSec).toBeGreaterThanOrEqual(0);
      if (eta !== null) {
        expect(eta).toBeGreaterThan(previous);
        previous = eta;
      }
    }
    // Five seconds without a row: no speed, no time left.
    expect(ratesOf(samples).rowsPerSec).toBe(0);
    expect(etaOf(rows, 100_000, ratesOf(samples))).toBeNull();
  });

  it("has no time left or bar fill without an estimate", () => {
    const rates = ratesOf(poll([{ at: 0, rows: 0, bytes: 0 }], 0, 20, 500));
    expect(etaOf(10_000, null, rates)).toBeNull();
    expect(exportFraction({ rows: 10_000, expected: null, waiting: false, preparing: null })).toBeNull();
  });

  it("caps the bar and drops the time left once rows pass the estimate", () => {
    const rates = ratesOf(poll([{ at: 0, rows: 0, bytes: 0 }], 0, 20, 500));
    expect(etaOf(120_000, 100_000, rates)).toBeNull();
    expect(exportFraction({ rows: 120_000, expected: 100_000, waiting: false, preparing: null })).toBe(0.99);
    expect(exportFraction({ rows: 25_000, expected: 100_000, waiting: false, preparing: null })).toBe(0.25);
  });

  it("has no bar fill while the database prepares the first rows", () => {
    expect(exportFraction({ rows: 0, expected: 100_000, waiting: true, preparing: null })).toBeNull();
    // A later item's wait keeps what the earlier ones filled.
    expect(exportFraction({ rows: 50_000, expected: 100_000, waiting: true, preparing: null })).toBe(0.5);
  });

  it("fills the bar by tables read while the page plans the export", () => {
    const planning = { rows: 0, expected: null, waiting: false };
    expect(exportFraction({ ...planning, preparing: { done: 23, total: 100, item: "users" } })).toBe(0.23);
    // Every structure read, the plan on its way to the server: not full yet.
    expect(exportFraction({ ...planning, preparing: { done: 100, total: 100, item: null } })).toBe(0.99);
  });

  it("counts the structures read, not the one being read, while planning", () => {
    const live = preparingExport("/tmp/db.sql", "db.sql", 103, true);
    // Nothing read yet (connections still opening): no table to name.
    expect(exportItemLine(live)).toBe("구조 읽는 중 0/103");
    const reading = { ...live, preparing: { done: 23, total: 103, item: "users" } };
    expect(exportItemLine(reading)).toBe("구조 읽는 중 23/103 · users");
    // All read, the plan on its way to the server.
    expect(exportItemLine({ ...live, preparing: { done: 103, total: 103, item: "zips" } })).toBe("준비 중…");
  });
});

describe("following an export", () => {
  const plan = {
    format: "csv",
    items: [
      { name: "users", expected_rows: 1000 },
      { name: "orders", expected_rows: null },
    ],
  } as unknown as ExportPlan;

  function progress(patch: Partial<ExportProgress>): ExportProgress {
    return {
      state: "running",
      item: "users",
      items_done: 0,
      items: 2,
      rows: 0,
      expected_rows: 1000,
      bytes: 0,
      path: "/tmp/out.csv",
      error: null,
      rows_total: 0,
      item_index: 0,
      expected_total: null,
      waiting: true,
      elapsed_ms: 0,
      ...patch,
    };
  }

  it("has no total estimate when an item has none", () => {
    expect(initialExport("/tmp/out.csv", "out.csv", plan).expected).toBeNull();
  });

  it("counts a wait from when its item started waiting", () => {
    let live = initialExport("/tmp/out.csv", "out.csv", plan);
    live = advanceExport(live, progress({ elapsed_ms: 4000 }), []);
    expect(waitedMs(live)).toBe(4000);
    live = advanceExport(live, progress({ waiting: false, rows_total: 10, elapsed_ms: 5000 }), []);
    expect(waitedMs(live)).toBe(0);
    live = advanceExport(live, progress({ item_index: 1, item: "orders", rows_total: 1000, elapsed_ms: 6000 }), []);
    live = advanceExport(live, progress({ item_index: 1, item: "orders", rows_total: 1000, elapsed_ms: 9000 }), []);
    expect(waitedMs(live)).toBe(3000);
  });
});

describe("durations", () => {
  it("reads whole seconds, minutes and hours", () => {
    expect(formatDuration(12_400)).toBe("12초");
    expect(formatDuration(456_000)).toBe("7분 36초");
    expect(formatDuration(3_660_000)).toBe("1시간 1분");
  });

  it("rounds the time left coarsely", () => {
    expect(formatEta(12_000)).toBe("약 15초 남음");
    expect(formatEta(170_000)).toBe("약 3분 남음");
    expect(formatEta(4_000_000)).toBe("약 1시간 7분 남음");
  });
});
