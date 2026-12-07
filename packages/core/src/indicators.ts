import type { Candle } from "./types";

/** Each indicator returns an array aligned with the input; warm-up values are NaN. */
export type Series = number[];

export function sma(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(NaN);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += values[i]!;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's RSI. */
export function rsi(values: readonly number[], period = 14): Series {
  const out: Series = new Array(values.length).fill(NaN);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i]! - values[i - 1]!;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function trueRange(candles: readonly Candle[]): Series {
  return candles.map((c, i) => {
    const prev = candles[i - 1];
    if (!prev) return c.high - c.low;
    return Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
  });
}

/** Wilder's ATR. */
export function atr(candles: readonly Candle[], period = 14): Series {
  const tr = trueRange(candles);
  const out: Series = new Array(candles.length).fill(NaN);
  if (candles.length < period) return out;
  let prev = 0;
  for (let i = 0; i < period; i++) prev += tr[i]!;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr[i]!) / period;
    out[i] = prev;
  }
  return out;
}

export interface BollingerBands {
  middle: Series;
  upper: Series;
  lower: Series;
}

export function bollinger(values: readonly number[], period = 20, mult = 2): BollingerBands {
  const middle = sma(values, period);
  const upper: Series = new Array(values.length).fill(NaN);
  const lower: Series = new Array(values.length).fill(NaN);
  for (let i = period - 1; i < values.length; i++) {
    const m = middle[i]!;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (values[j]! - m) ** 2;
    const sd = Math.sqrt(v / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { middle, upper, lower };
}

export interface Macd {
  macd: Series;
  signal: Series;
  histogram: Series;
}

export function macd(values: readonly number[], fast = 12, slow = 26, signalPeriod = 9): Macd {
  const f = ema(values, fast);
  const s = ema(values, slow);
  const line = values.map((_, i) => f[i]! - s[i]!);
  const firstValid = line.findIndex((v) => !Number.isNaN(v));
  const signal: Series = new Array(values.length).fill(NaN);
  if (firstValid >= 0) {
    const tail = ema(line.slice(firstValid), signalPeriod);
    tail.forEach((v, i) => (signal[firstValid + i] = v));
  }
  const histogram = line.map((v, i) => v - signal[i]!);
  return { macd: line, signal, histogram };
}

/** VWAP anchored to each UTC day. */
export function vwap(candles: readonly Candle[]): Series {
  const out: Series = [];
  let day = -1;
  let pv = 0;
  let vol = 0;
  for (const c of candles) {
    const d = Math.floor(c.time / 86400);
    if (d !== day) {
      day = d;
      pv = 0;
      vol = 0;
    }
    const typical = (c.high + c.low + c.close) / 3;
    const v = c.volume > 0 ? c.volume : 1;
    pv += typical * v;
    vol += v;
    out.push(pv / vol);
  }
  return out;
}
