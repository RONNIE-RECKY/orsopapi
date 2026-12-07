import type { Candle, UnixSeconds } from "./types";

export const TIMEFRAMES = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

const SECONDS: Record<Timeframe, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "30m": 1800,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

export function timeframeSeconds(tf: Timeframe): number {
  return SECONDS[tf];
}

export function isTimeframe(value: string): value is Timeframe {
  return (TIMEFRAMES as readonly string[]).includes(value);
}

/** Start of the bucket that `time` falls into for the given timeframe (UTC-aligned). */
export function bucketStart(time: UnixSeconds, tf: Timeframe): UnixSeconds {
  const s = SECONDS[tf];
  return Math.floor(time / s) * s;
}

/**
 * Resample candles into a higher timeframe. Input must be sorted ascending.
 * The last output candle may be partial (still forming).
 */
export function resample(candles: readonly Candle[], tf: Timeframe): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | undefined;
  for (const c of candles) {
    const t = bucketStart(c.time, tf);
    if (!cur || cur.time !== t) {
      cur = { time: t, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume };
      out.push(cur);
    } else {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume += c.volume;
    }
  }
  return out;
}

/**
 * Merge a price update into a candle series in place, opening a new bar when the
 * update crosses into a new bucket. Returns the bar that was updated or created.
 */
export function applyTick(
  candles: Candle[],
  tf: Timeframe,
  time: UnixSeconds,
  price: number,
  volume = 0,
): Candle {
  const t = bucketStart(time, tf);
  const last = candles[candles.length - 1];
  if (last && last.time === t) {
    last.high = Math.max(last.high, price);
    last.low = Math.min(last.low, price);
    last.close = price;
    last.volume += volume;
    return last;
  }
  if (last && t < last.time) return last; // stale update, ignore
  const bar: Candle = { time: t, open: price, high: price, low: price, close: price, volume };
  candles.push(bar);
  return bar;
}
