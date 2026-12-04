import { describe, expect, it } from "vitest";
import {
  priceGridRows,
  sixHourBoundaries,
  sixHourFloor,
  spacedMarks,
  usesSixHourGrid,
} from "@/lib/market/chart-grid";

describe("chart grid", () => {
  it("vertical divisions fall every 6 hours of the same day", () => {
    const day = Date.UTC(2026, 11, 3) / 1000;
    const m15 = Array.from({ length: 96 }, (_, i) => day + i * 900);
    const hours = sixHourBoundaries(m15).map((t) => (t - day) / 3600);
    expect(hours).toEqual([6, 12, 18]);
  });

  it("a candle after a gap still opens the next 6-hour block", () => {
    const day = Date.UTC(2026, 11, 3) / 1000;
    const times = [day + 5 * 3600 + 3300, day + 6 * 3600 + 600];
    expect(sixHourBoundaries(times)).toEqual([day + 6 * 3600 + 600]);
    expect(sixHourFloor(day + 6 * 3600 + 600)).toBe(day + 6 * 3600);
  });

  it("6-hour divisions apply to M5 through H1 only", () => {
    expect(usesSixHourGrid(60)).toBe(false);
    expect(usesSixHourGrid(900)).toBe(true);
    expect(usesSixHourGrid(14400)).toBe(false);
  });

  it("time labels skip divisions too close to show a full date", () => {
    const marks = [0, 40, 95, 120, 200, 290].map((x) => ({ x }));
    expect(spacedMarks(marks, 90).map((m) => m.x)).toEqual([0, 95, 200, 290]);
  });

  it("price rows keep decimals with a 3–4 point step on gold", () => {
    // Wider M15 range: about 7.75 points per 56px still gets a 3–4 point step.
    const rows = priceGridRows(560, (y) => 3705 - y * 0.1384, 2);
    expect(rows.length).toBeGreaterThan(5);
    const first = rows[0];
    const second = rows[1];
    if (!first || !second) throw new Error("Missing price rows");
    const step = Number(first.text) - Number(second.text);
    expect(step).toBeGreaterThanOrEqual(3);
    expect(step).toBeLessThanOrEqual(4.001);
    expect(first.text).toMatch(/^\d+\.\d{2}$/);
  });
});
