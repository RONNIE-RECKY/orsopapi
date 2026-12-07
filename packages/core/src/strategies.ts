import { atr, ema } from "./indicators";
import { nyClock } from "./sessions";
import { detectStructure, findFairValueGaps, findSwings, type Trend } from "./structure";
import type { Candle, UnixSeconds } from "./types";
import { volumeProfile } from "./volumeProfile";

export type SetupId = "sweep_reversal" | "trend_pullback" | "value_area_reversion" | "breakout_retest";

export const SETUP_NAMES: Record<SetupId, string> = {
  sweep_reversal: "Liquidity sweep + structure shift",
  trend_pullback: "Trend pullback",
  value_area_reversion: "Value area re-entry",
  breakout_retest: "Breakout & retest",
};

export interface Setup {
  id: SetupId;
  direction: "long" | "short";
  /** Limit price to enter at (may equal the signal close for confirmation entries). */
  entry: number;
  stop: number;
  target: number;
  rr: number;
  /** 0-100 confluence score. */
  score: number;
  time: UnixSeconds;
  reasons: string[];
}

export interface SetupContext {
  /** Trend of a higher timeframe; aligned setups score higher. */
  htfTrend?: Trend;
  /** Minimum reward:risk to emit a setup. */
  minRR?: number;
}

const WINDOW = 300;

function rrOf(entry: number, stop: number, target: number): number {
  const risk = Math.abs(entry - stop);
  return risk > 0 ? Math.abs(target - entry) / risk : 0;
}

/** Aggregate bars into buckets of `factor` bars (for a quick higher-timeframe view). */
export function aggregateBars(candles: readonly Candle[], seconds: number): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const t = Math.floor(c.time / seconds) * seconds;
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else {
      out.push({ ...c, time: t });
    }
  }
  return out;
}

/** Simple higher-timeframe bias: EMA(50) slope agreeing with price location. */
export function trendBias(candles: readonly Candle[]): Trend {
  if (candles.length < 60) return "neutral";
  const e = ema(candles.map((c) => c.close), 50);
  const now = e[e.length - 1]!;
  const before = e[e.length - 11]!;
  const close = candles[candles.length - 1]!.close;
  if (now > before && close > now) return "bullish";
  if (now < before && close < now) return "bearish";
  return "neutral";
}

/**
 * Detect setups that are valid on the LAST bar of `candles`, using only data up
 * to and including that bar (no lookahead), so the same function drives live
 * signals and the backtester.
 */
export function detectSetups(all: readonly Candle[], ctx: SetupContext = {}): Setup[] {
  const candles = all.length > WINDOW ? all.slice(-WINDOW) : all;
  const n = candles.length;
  if (n < 80) return [];
  const last = candles[n - 1]!;
  const atrSeries = atr(candles, 14);
  const A = atrSeries[n - 1]!;
  if (!(A > 0)) return [];
  const minRR = ctx.minRR ?? 1.5;
  const swings = findSwings(candles, 3, 3);
  const { trend } = detectStructure(candles, swings, 3);
  const closes = candles.map((c) => c.close);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const avgVol = candles.slice(-21, -1).reduce((s, c) => s + c.volume, 0) / 20;
  const vp = volumeProfile(candles.slice(-120, -1), 40);
  const out: Setup[] = [];

  const push = (s: Omit<Setup, "rr" | "score" | "time">, signalBar: Candle) => {
    const rr = rrOf(s.entry, s.stop, s.target);
    if (rr < minRR) return;
    if (s.direction === "long" ? !(s.stop < s.entry && s.target > s.entry) : !(s.stop > s.entry && s.target < s.entry)) return;
    let score = 50;
    const reasons = [...s.reasons];
    const aligned = ctx.htfTrend === (s.direction === "long" ? "bullish" : "bearish");
    if (aligned) {
      score += 15;
      reasons.push("higher timeframe aligned");
    } else if (ctx.htfTrend && ctx.htfTrend !== "neutral") {
      score -= 15;
      reasons.push("against higher timeframe");
    }
    if (signalBar.volume > avgVol * 1.3) {
      score += 10;
      reasons.push("volume expansion on signal");
    }
    const m = nyClock(last.time).minuteOfDay;
    if ((m >= 120 && m < 300) || (m >= 420 && m < 660)) {
      score += 10;
      reasons.push("London/NY session");
    }
    if (vp) {
      const levels = [vp.poc, vp.vah, vp.val, ...vp.hvn];
      if (levels.some((l) => Math.abs(l - s.entry) < A * 0.3)) {
        score += 10;
        reasons.push("entry at volume profile level");
      }
    }
    if (rr >= 2.5) score += 5;
    out.push({ ...s, rr, score: Math.max(0, Math.min(100, score)), time: last.time, reasons });
  };

  // 1. Liquidity sweep + change of character.
  for (const dir of ["short", "long"] as const) {
    const pool = [...swings].reverse().find((s) => s.type === (dir === "short" ? "high" : "low") && s.index < n - 4 && s.index > n - 60);
    if (!pool) continue;
    for (let j = Math.max(pool.index + 1, n - 12); j < n - 1; j++) {
      const b = candles[j]!;
      const swept = dir === "short" ? b.high > pool.price && b.close < pool.price : b.low < pool.price && b.close > pool.price;
      if (!swept) continue;
      // Internal extreme between the pool and the sweep; a close beyond it is the shift.
      const between = candles.slice(pool.index + 1, j);
      if (between.length < 2) break;
      const internal = dir === "short" ? Math.min(...between.map((c) => c.low)) : Math.max(...between.map((c) => c.high));
      const after = candles.slice(j + 1);
      const shiftIdx = after.findIndex((c) => (dir === "short" ? c.close < internal : c.close > internal));
      if (shiftIdx < 0) break;
      const legBars = candles.slice(j, n);
      const extreme = dir === "short" ? Math.max(...legBars.map((c) => c.high)) : Math.min(...legBars.map((c) => c.low));
      const far = dir === "short" ? Math.min(...legBars.map((c) => c.low)) : Math.max(...legBars.map((c) => c.high));
      const gap = findFairValueGaps(legBars).filter((g) => g.direction === (dir === "short" ? "bearish" : "bullish") && g.filled < 1).pop();
      const entry = gap ? (gap.top + gap.bottom) / 2 : (extreme + far) / 2;
      if (dir === "short" ? last.close >= entry : last.close <= entry) break; // price already back at entry
      const stop = dir === "short" ? extreme + A * 0.1 : extreme - A * 0.1;
      const risk = Math.abs(entry - stop);
      const opp = swings
        .filter((s) => s.type === (dir === "short" ? "low" : "high") && (dir === "short" ? s.price < entry - 1.5 * risk : s.price > entry + 1.5 * risk))
        .sort((a, b2) => Math.abs(a.price - entry) - Math.abs(b2.price - entry))[0];
      const target = opp ? opp.price : dir === "short" ? entry - 2 * risk : entry + 2 * risk;
      push(
        {
          id: "sweep_reversal",
          direction: dir,
          entry,
          stop,
          target,
          reasons: [
            `swept ${dir === "short" ? "buy-side" : "sell-side"} liquidity at ${pool.price.toFixed(2)}`,
            "change of character after the sweep",
            gap ? "entry in displacement FVG" : "entry at 50% of displacement leg",
          ],
        },
        candles[j + 1 + shiftIdx]!,
      );
      break;
    }
  }

  // 2. Trend pullback into EMA20 / value with a confirmation close.
  const e20 = ema20[n - 1]!;
  const e50 = ema50[n - 1]!;
  const e50prev = ema50[n - 11]!;
  const recent = candles.slice(-5);
  const prev = candles[n - 2]!;
  if (trend === "bullish" && e50 > e50prev && last.close > e50) {
    const touched = recent.some((c) => c.low <= e20 + A * 0.3 && c.low >= e50 - A * 0.5);
    if (touched && last.close > last.open && last.close > prev.high) {
      const stop = Math.min(...recent.map((c) => c.low)) - A * 0.2;
      const risk = last.close - stop;
      const hiSwing = swings.filter((s) => s.type === "high" && s.price > last.close + 1.5 * risk).sort((a, b) => a.price - b.price)[0];
      push({ id: "trend_pullback", direction: "long", entry: last.close, stop, target: hiSwing?.price ?? last.close + 2 * risk,
        reasons: ["bullish structure", "rising EMA50", "pullback to EMA20 with bullish confirmation close"] }, last);
    }
  }
  if (trend === "bearish" && e50 < e50prev && last.close < e50) {
    const touched = recent.some((c) => c.high >= e20 - A * 0.3 && c.high <= e50 + A * 0.5);
    if (touched && last.close < last.open && last.close < prev.low) {
      const stop = Math.max(...recent.map((c) => c.high)) + A * 0.2;
      const risk = stop - last.close;
      const loSwing = swings.filter((s) => s.type === "low" && s.price < last.close - 1.5 * risk).sort((a, b) => b.price - a.price)[0];
      push({ id: "trend_pullback", direction: "short", entry: last.close, stop, target: loSwing?.price ?? last.close - 2 * risk,
        reasons: ["bearish structure", "falling EMA50", "pullback to EMA20 with bearish confirmation close"] }, last);
    }
  }

  // 3. Value area re-entry (price rejected outside value and closed back inside).
  if (vp) {
    const excursion = candles.slice(-7, -1);
    if (excursion.some((c) => c.close < vp.val) && last.close > vp.val && last.close < vp.poc) {
      const stop = Math.min(...excursion.map((c) => c.low), last.low) - A * 0.1;
      push({ id: "value_area_reversion", direction: "long", entry: last.close, stop, target: vp.vah,
        reasons: [`closed back inside value above VAL ${vp.val.toFixed(2)}`, `targets VAH ${vp.vah.toFixed(2)}`] }, last);
    }
    if (excursion.some((c) => c.close > vp.vah) && last.close < vp.vah && last.close > vp.poc) {
      const stop = Math.max(...excursion.map((c) => c.high), last.high) + A * 0.1;
      push({ id: "value_area_reversion", direction: "short", entry: last.close, stop, target: vp.val,
        reasons: [`closed back inside value below VAH ${vp.vah.toFixed(2)}`, `targets VAL ${vp.val.toFixed(2)}`] }, last);
    }
  }

  // 4. Breakout with volume, then a held retest of the broken level.
  const base = candles.slice(-36, -6);
  const rangeHigh = Math.max(...base.map((c) => c.high));
  const rangeLow = Math.min(...base.map((c) => c.low));
  const brk = candles.slice(-6, -1);
  const upBreak = brk.find((c) => c.close > rangeHigh && c.volume > avgVol * 1.5);
  if (upBreak && last.low <= rangeHigh + A * 0.3 && last.close > rangeHigh && last.close > last.open) {
    const stop = Math.min(last.low, rangeHigh) - A * 0.3;
    push({ id: "breakout_retest", direction: "long", entry: last.close, stop, target: last.close + 2 * (last.close - stop),
      reasons: [`volume breakout above ${rangeHigh.toFixed(2)}`, "retest held"] }, upBreak);
  }
  const dnBreak = brk.find((c) => c.close < rangeLow && c.volume > avgVol * 1.5);
  if (dnBreak && last.high >= rangeLow - A * 0.3 && last.close < rangeLow && last.close < last.open) {
    const stop = Math.max(last.high, rangeLow) + A * 0.3;
    push({ id: "breakout_retest", direction: "short", entry: last.close, stop, target: last.close - 2 * (stop - last.close),
      reasons: [`volume breakdown below ${rangeLow.toFixed(2)}`, "retest held"] }, dnBreak);
  }

  return out.sort((a, b) => b.score - a.score);
}
