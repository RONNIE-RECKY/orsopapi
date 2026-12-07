import { atr } from "./indicators";
import { latestSessions, sessionLevels, type SessionLevels } from "./sessions";
import type { Candle, UnixSeconds } from "./types";

export interface SwingPoint {
  index: number;
  time: UnixSeconds;
  price: number;
  type: "high" | "low";
}

/**
 * Fractal pivots: a bar whose high (low) is strictly the highest (lowest) of the
 * `left` bars before and `right` bars after it. Pivots need `right` bars to confirm.
 */
export function findSwings(candles: readonly Candle[], left = 3, right = 3): SwingPoint[] {
  const swings: SwingPoint[] = [];
  for (let i = left; i < candles.length - right; i++) {
    const c = candles[i]!;
    let isHigh = true;
    let isLow = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      const o = candles[j]!;
      if (j < i ? o.high >= c.high : o.high > c.high) isHigh = false;
      if (j < i ? o.low <= c.low : o.low < c.low) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) swings.push({ index: i, time: c.time, price: c.high, type: "high" });
    if (isLow) swings.push({ index: i, time: c.time, price: c.low, type: "low" });
  }
  return swings;
}

export type Trend = "bullish" | "bearish" | "neutral";

export interface StructureBreak {
  kind: "BOS" | "CHoCH";
  direction: "bullish" | "bearish";
  /** Swing level that was broken. */
  level: number;
  swingTime: UnixSeconds;
  /** Bar that closed through the level. */
  time: UnixSeconds;
  index: number;
}

/**
 * Detect breaks of structure. A close beyond the most recent confirmed swing in the
 * trend direction is a BOS; a close beyond it against the trend is a CHoCH.
 */
export function detectStructure(
  candles: readonly Candle[],
  swings: readonly SwingPoint[],
  right = 3,
): { breaks: StructureBreak[]; trend: Trend } {
  const breaks: StructureBreak[] = [];
  let trend: Trend = "neutral";
  let lastHigh: SwingPoint | undefined;
  let lastLow: SwingPoint | undefined;
  let si = 0;
  const ordered = [...swings].sort((a, b) => a.index - b.index);

  for (let i = 0; i < candles.length; i++) {
    // A swing becomes known `right` bars after it forms.
    while (si < ordered.length && ordered[si]!.index + right <= i) {
      const s = ordered[si++]!;
      if (s.type === "high") lastHigh = s;
      else lastLow = s;
    }
    const c = candles[i]!;
    if (lastHigh && c.close > lastHigh.price) {
      breaks.push({
        kind: trend === "bearish" ? "CHoCH" : "BOS",
        direction: "bullish",
        level: lastHigh.price,
        swingTime: lastHigh.time,
        time: c.time,
        index: i,
      });
      trend = "bullish";
      lastHigh = undefined;
    } else if (lastLow && c.close < lastLow.price) {
      breaks.push({
        kind: trend === "bullish" ? "CHoCH" : "BOS",
        direction: "bearish",
        level: lastLow.price,
        swingTime: lastLow.time,
        time: c.time,
        index: i,
      });
      trend = "bearish";
      lastLow = undefined;
    }
  }
  return { breaks, trend };
}

export interface FairValueGap {
  direction: "bullish" | "bearish";
  top: number;
  bottom: number;
  /** Time of the middle (displacement) candle. */
  time: UnixSeconds;
  index: number;
  /** Fraction of the gap that later price traded into (0 = untouched, 1 = filled). */
  filled: number;
}

/** Three-candle imbalances, with how much of each gap has been filled since. */
export function findFairValueGaps(candles: readonly Candle[], minSize = 0): FairValueGap[] {
  const gaps: FairValueGap[] = [];
  for (let i = 2; i < candles.length; i++) {
    const a = candles[i - 2]!;
    const c = candles[i]!;
    if (c.low > a.high && c.low - a.high > minSize) {
      gaps.push({ direction: "bullish", top: c.low, bottom: a.high, time: candles[i - 1]!.time, index: i - 1, filled: 0 });
    } else if (c.high < a.low && a.low - c.high > minSize) {
      gaps.push({ direction: "bearish", top: a.low, bottom: c.high, time: candles[i - 1]!.time, index: i - 1, filled: 0 });
    }
  }
  for (const g of gaps) {
    const size = g.top - g.bottom;
    let deepest = 0;
    for (let j = g.index + 2; j < candles.length; j++) {
      const c = candles[j]!;
      const depth = g.direction === "bullish" ? g.top - c.low : c.high - g.bottom;
      deepest = Math.max(deepest, depth);
      if (deepest >= size) break;
    }
    g.filled = Math.min(1, Math.max(0, deepest / size));
  }
  return gaps;
}

export interface LiquidityPool {
  side: "buyside" | "sellside";
  price: number;
  /** Number of swing points resting at this level (2+ means equal highs/lows). */
  touches: number;
  times: UnixSeconds[];
  swept: boolean;
}

/**
 * Resting liquidity: unswept swing highs (buy-side, above price) and swing lows
 * (sell-side, below price), clustering swings within `tolerance` as equal highs/lows.
 */
export function findLiquidity(
  candles: readonly Candle[],
  swings: readonly SwingPoint[],
  tolerance: number,
): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  for (const type of ["high", "low"] as const) {
    const side = type === "high" ? "buyside" : "sellside";
    const points = swings.filter((s) => s.type === type).sort((a, b) => a.index - b.index);
    const clusters: { price: number; members: SwingPoint[] }[] = [];
    for (const p of points) {
      const cluster = clusters.find((cl) => Math.abs(cl.price - p.price) <= tolerance);
      if (cluster) {
        cluster.members.push(p);
        cluster.price = type === "high"
          ? Math.max(cluster.price, p.price)
          : Math.min(cluster.price, p.price);
      } else {
        clusters.push({ price: p.price, members: [p] });
      }
    }
    for (const cl of clusters) {
      const lastIdx = Math.max(...cl.members.map((m) => m.index));
      let swept = false;
      for (let j = lastIdx + 1; j < candles.length; j++) {
        const c = candles[j]!;
        if (type === "high" ? c.high > cl.price : c.low < cl.price) {
          swept = true;
          break;
        }
      }
      pools.push({
        side,
        price: cl.price,
        touches: cl.members.length,
        times: cl.members.map((m) => m.time),
        swept,
      });
    }
  }
  return pools;
}

export interface MarketStructure {
  trend: Trend;
  atr: number;
  lastPrice: number;
  swings: SwingPoint[];
  breaks: StructureBreak[];
  fvgs: FairValueGap[];
  liquidity: LiquidityPool[];
  sessions: SessionLevels;
  /** Dealing range between the latest swing high and swing low. */
  range?: { high: number; low: number; equilibrium: number; zone: "premium" | "discount" };
}

export interface StructureOptions {
  swingLength?: number;
  barSeconds: number;
}

/** One-shot analysis used by the chart overlays and as grounding for the AI analyst. */
export function analyzeStructure(candles: readonly Candle[], opts: StructureOptions): MarketStructure {
  const len = opts.swingLength ?? 3;
  const last = candles[candles.length - 1];
  const atrSeries = atr(candles, 14);
  const atrValue = atrSeries[atrSeries.length - 1];
  const atrNow = atrValue !== undefined && Number.isFinite(atrValue)
    ? atrValue
    : last ? last.high - last.low : 0;
  const swings = findSwings(candles, len, len);
  const { breaks, trend } = detectStructure(candles, swings, len);
  const fvgs = findFairValueGaps(candles, atrNow * 0.1);
  const liquidity = findLiquidity(candles, swings, atrNow * 0.1);
  const sessions = sessionLevels(candles, opts.barSeconds);

  let range: MarketStructure["range"];
  const lastHigh = [...swings].reverse().find((s) => s.type === "high");
  const lastLow = [...swings].reverse().find((s) => s.type === "low");
  if (lastHigh && lastLow && last && lastHigh.price > lastLow.price) {
    const equilibrium = (lastHigh.price + lastLow.price) / 2;
    range = {
      high: lastHigh.price,
      low: lastLow.price,
      equilibrium,
      zone: last.close >= equilibrium ? "premium" : "discount",
    };
  }

  return {
    trend,
    atr: atrNow,
    lastPrice: last?.close ?? NaN,
    swings,
    breaks,
    fvgs,
    liquidity,
    sessions,
    range,
  };
}

function fmt(n: number, precision: number): string {
  return n.toFixed(precision);
}

function iso(t: UnixSeconds): string {
  return new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
}

/**
 * Compact, token-efficient description of the chart for the AI analyst: recent
 * OHLCV plus pre-computed structure so the model reasons from facts, not guesses.
 */
export function describeChartForModel(
  symbol: string,
  timeframe: string,
  candles: readonly Candle[],
  structure: MarketStructure,
  precision: number,
  maxBars = 150,
): string {
  const p = (n: number) => fmt(n, precision);
  const recent = candles.slice(-maxBars);
  const lines: string[] = [];
  const last = candles[candles.length - 1];
  lines.push(`SYMBOL ${symbol} | TIMEFRAME ${timeframe} | BARS ${candles.length} (showing last ${recent.length})`);
  if (last) lines.push(`LAST ${p(last.close)} at ${iso(last.time)} UTC (unix ${last.time})`);
  lines.push(`TREND ${structure.trend} | ATR(14) ${p(structure.atr)}`);
  if (structure.range) {
    const r = structure.range;
    lines.push(`DEALING RANGE high ${p(r.high)} low ${p(r.low)} equilibrium ${p(r.equilibrium)} -> price in ${r.zone}`);
  }

  const s = structure.sessions;
  const sess = latestSessions(s).map(
    (x) => `${x.name}(${x.day}${x.complete ? "" : ", forming"}) H ${p(x.high)} L ${p(x.low)}`,
  );
  if (sess.length) lines.push(`SESSIONS ${sess.join(" | ")}`);
  if (s.midnightOpen) lines.push(`MIDNIGHT OPEN (NY) ${p(s.midnightOpen.price)} at unix ${s.midnightOpen.time}`);
  if (s.previousDay) lines.push(`PREVIOUS DAY ${s.previousDay.day} H ${p(s.previousDay.high)} L ${p(s.previousDay.low)}`);
  if (s.currentDay) lines.push(`CURRENT DAY ${s.currentDay.day} H ${p(s.currentDay.high)} L ${p(s.currentDay.low)}`);

  const pools = structure.liquidity
    .filter((l) => !l.swept)
    .sort((a, b) => Math.abs(a.price - structure.lastPrice) - Math.abs(b.price - structure.lastPrice))
    .slice(0, 10)
    .map((l) => `${l.side} ${p(l.price)}${l.touches > 1 ? ` (equal x${l.touches})` : ""} first unix ${l.times[0]}`);
  if (pools.length) lines.push(`UNSWEPT LIQUIDITY ${pools.join(" | ")}`);

  const breaks = structure.breaks.slice(-6).map(
    (b) => `${b.kind} ${b.direction} level ${p(b.level)} swing unix ${b.swingTime} broken unix ${b.time}`,
  );
  if (breaks.length) lines.push(`STRUCTURE BREAKS ${breaks.join(" | ")}`);

  const gaps = structure.fvgs
    .filter((g) => g.filled < 1)
    .slice(-8)
    .map((g) => `${g.direction} ${p(g.bottom)}-${p(g.top)} unix ${g.time} filled ${Math.round(g.filled * 100)}%`);
  if (gaps.length) lines.push(`OPEN FVGs ${gaps.join(" | ")}`);

  lines.push("OHLCV (unix,open,high,low,close,volume):");
  for (const c of recent) {
    lines.push(`${c.time},${p(c.open)},${p(c.high)},${p(c.low)},${p(c.close)},${Math.round(c.volume)}`);
  }
  return lines.join("\n");
}
