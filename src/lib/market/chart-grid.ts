/** MT5-style chart grid helpers: fixed-pixel price rows and 6-hour time boundaries. */

export const SIX_HOURS = 6 * 3600;

/** Timeframes whose time axis uses 6-hour divisions on the same trading day. */
export function usesSixHourGrid(tfSeconds: number): boolean {
  return tfSeconds >= 300 && tfSeconds <= 3600;
}

/**
 * Candle times (already shifted to the device clock) that open a new 6-hour block.
 * Mirrors how the chart picks tick marks: a candle crossing a 6-hour boundary
 * (or a new day) becomes a mark, even when the market gap skips the exact hour.
 */
export function sixHourBoundaries(times: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const prev = times[i - 1];
    const cur = times[i];
    if (prev === undefined || cur === undefined) continue;
    if (Math.floor(prev / SIX_HOURS) !== Math.floor(cur / SIX_HOURS)) out.push(cur);
  }
  return out;
}

/**
 * Keep only marks at least `minGap` px apart (left to right) so every full
 * "3 Dec 08:00" time label has room, as MT5 skips divisions when zoomed out.
 */
export function spacedMarks<T extends { x: number }>(marks: readonly T[], minGap: number): T[] {
  const out: T[] = [];
  let lastX = -Infinity;
  for (const mark of [...marks].sort((a, b) => a.x - b.x)) {
    if (mark.x - lastX < minGap) continue;
    out.push(mark);
    lastX = mark.x;
  }
  return out;
}

/** Start of the 6-hour block containing `time` (seconds). */
export function sixHourFloor(time: number): number {
  return Math.floor(time / SIX_HOURS) * SIX_HOURS;
}

/**
 * Pixel gap between price rows: a 3–4 point step (scaled by powers of ten for other
 * symbols) when it fits legibly on screen, otherwise an even 56px spacing.
 */
export function priceRowGap(pricePerPx: number, minGap = 26, maxGap = 90, preferred = 40): number {
  if (!(pricePerPx > 0) || !Number.isFinite(pricePerPx)) return 56;
  let best: number | null = null;
  for (let k = -6; k <= 6; k++) {
    for (const m of [3, 3.5, 4]) {
      const gap = (m * 10 ** k) / pricePerPx;
      if (gap < minGap || gap > maxGap) continue;
      if (best === null || Math.abs(gap - preferred) < Math.abs(best - preferred)) best = gap;
    }
  }
  return best ?? 56;
}

/**
 * Horizontal grid rows labelled with the exact price at that height (as MT5 does),
 * so labels keep their decimals instead of snapping to round numbers.
 */
export function priceGridRows(
  paneHeight: number,
  toPrice: (y: number) => number | null,
  digits: number,
): { y: number; text: string }[] {
  const top = toPrice(0);
  const bottom = toPrice(paneHeight);
  if (paneHeight < 60 || top === null || bottom === null) return [];
  const gap = priceRowGap(Math.abs(top - bottom) / paneHeight);
  const rows: { y: number; text: string }[] = [];
  for (let y = gap / 2; y < paneHeight; y += gap) {
    const price = toPrice(y);
    if (price === null || !Number.isFinite(price)) continue;
    rows.push({ y, text: price.toFixed(digits) });
  }
  return rows;
}
