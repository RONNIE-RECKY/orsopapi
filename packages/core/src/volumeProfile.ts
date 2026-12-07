import type { Candle } from "./types";

export interface VolumeProfileRow {
  low: number;
  high: number;
  volume: number;
  /** Volume traded on up bars vs down bars within this row. */
  buyVolume: number;
  sellVolume: number;
}

export interface VolumeProfile {
  rows: VolumeProfileRow[];
  /** Point of control: price level with the most volume. */
  poc: number;
  /** Value area high/low containing `valueAreaPct` of volume around the POC. */
  vah: number;
  val: number;
  totalVolume: number;
  /** High/low volume nodes (local maxima/minima), useful as reaction / fast-move levels. */
  hvn: number[];
  lvn: number[];
}

/**
 * Fixed-range volume profile. Each bar's volume is spread across the rows its
 * range covers, weighted toward the body (where most trading happens), which is
 * a standard approximation when tick data isn't available.
 */
export function volumeProfile(candles: readonly Candle[], rowCount = 48, valueAreaPct = 0.7): VolumeProfile | null {
  if (candles.length === 0) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of candles) {
    lo = Math.min(lo, c.low);
    hi = Math.max(hi, c.high);
  }
  if (!(hi > lo)) return null;
  const step = (hi - lo) / rowCount;
  const rows: VolumeProfileRow[] = Array.from({ length: rowCount }, (_, i) => ({
    low: lo + i * step,
    high: lo + (i + 1) * step,
    volume: 0,
    buyVolume: 0,
    sellVolume: 0,
  }));

  for (const c of candles) {
    const vol = c.volume > 0 ? c.volume : 1;
    const bodyLo = Math.min(c.open, c.close);
    const bodyHi = Math.max(c.open, c.close);
    const first = Math.max(0, Math.min(rowCount - 1, Math.floor((c.low - lo) / step)));
    const last = Math.max(0, Math.min(rowCount - 1, Math.floor((c.high - lo) / step)));
    let weightSum = 0;
    const weights: number[] = [];
    for (let i = first; i <= last; i++) {
      const r = rows[i]!;
      const overlap = Math.max(0, Math.min(r.high, c.high) - Math.max(r.low, c.low)) || step * 0.01;
      const inBody = r.high > bodyLo && r.low < bodyHi ? 2 : 1;
      const w = overlap * inBody;
      weights.push(w);
      weightSum += w;
    }
    const up = c.close >= c.open;
    for (let i = first; i <= last; i++) {
      const share = (vol * weights[i - first]!) / weightSum;
      const r = rows[i]!;
      r.volume += share;
      if (up) r.buyVolume += share;
      else r.sellVolume += share;
    }
  }

  const total = rows.reduce((s, r) => s + r.volume, 0);
  let pocIdx = 0;
  rows.forEach((r, i) => {
    if (r.volume > rows[pocIdx]!.volume) pocIdx = i;
  });

  // Expand the value area from the POC, adding the heavier neighbour each step.
  let a = pocIdx;
  let b = pocIdx;
  let acc = rows[pocIdx]!.volume;
  while (acc < total * valueAreaPct && (a > 0 || b < rowCount - 1)) {
    const below = a > 0 ? rows[a - 1]!.volume : -1;
    const above = b < rowCount - 1 ? rows[b + 1]!.volume : -1;
    if (above >= below) acc += rows[++b]!.volume;
    else acc += rows[--a]!.volume;
  }

  const mid = (r: VolumeProfileRow) => (r.low + r.high) / 2;
  const hvn: number[] = [];
  const lvn: number[] = [];
  const avg = total / rowCount;
  for (let i = 2; i < rowCount - 2; i++) {
    const v = rows[i]!.volume;
    const neighbours = [rows[i - 2]!, rows[i - 1]!, rows[i + 1]!, rows[i + 2]!].map((r) => r.volume);
    if (i !== pocIdx && v > avg * 1.3 && neighbours.every((n) => v >= n)) hvn.push(mid(rows[i]!));
    if (v < avg * 0.5 && neighbours.every((n) => v <= n)) lvn.push(mid(rows[i]!));
  }

  return {
    rows,
    poc: mid(rows[pocIdx]!),
    vah: rows[b]!.high,
    val: rows[a]!.low,
    totalVolume: total,
    hvn,
    lvn,
  };
}
