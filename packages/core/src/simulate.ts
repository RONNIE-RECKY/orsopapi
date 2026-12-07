import type { Candle, UnixSeconds } from "./types";
import { nyClock } from "./sessions";

/** Small, fast, seedable PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Intraday volatility profile: quiet Asia, active London and New York opens. */
function sessionVolMultiplier(time: UnixSeconds): number {
  const m = nyClock(time).minuteOfDay;
  if (m >= 2 * 60 && m < 5 * 60) return 1.5;
  if (m >= 8 * 60 + 30 && m < 11 * 60 + 30) return 1.8;
  if (m >= 11 * 60 + 30 && m < 16 * 60) return 1.1;
  return 0.7;
}

export interface SimulationParams {
  symbol: string;
  basePrice: number;
  /** Annualized volatility, e.g. 0.6 for crypto, 0.15 for gold. */
  annualVol: number;
  barSeconds: number;
}

/**
 * Deterministic synthetic market for development, demos and tests: the same
 * (symbol, from, to, barSeconds) always yields the same candles. Uses
 * regime-switching drift and session-dependent volatility so the structure tools
 * have realistic swings, gaps and sweeps to find. Callers that need a continuous
 * live series should generate once and extend it (see the server's simulated feed).
 */
export function simulateCandles(params: SimulationParams, from: UnixSeconds, to: UnixSeconds): Candle[] {
  return simulateFrom(params, from, to, undefined);
}

/** Continue a simulated series from `startPrice` (used to extend a live series). */
export function simulateFrom(
  params: SimulationParams,
  from: UnixSeconds,
  to: UnixSeconds,
  startPrice: number | undefined,
): Candle[] {
  const { barSeconds } = params;
  const start = Math.floor(from / barSeconds) * barSeconds;
  const seedBase = hashString(params.symbol);
  const perBarVol = params.annualVol * Math.sqrt(barSeconds / (365 * 86400));

  // Anchor price follows a slow deterministic walk on daily steps so any window is consistent.
  const anchor = (t: UnixSeconds): number => {
    const day = Math.floor(t / 86400);
    const r = prng(seedBase ^ Math.imul(day, 2654435761));
    const drift = Math.sin(day / 9) * 0.04 + Math.sin(day / 37) * 0.08 + (r() - 0.5) * 0.01;
    return params.basePrice * (1 + drift);
  };

  const out: Candle[] = [];
  let price = startPrice ?? anchor(start);
  for (let t = start; t <= to; t += barSeconds) {
    const rand = prng(seedBase ^ Math.imul(Math.floor(t / barSeconds), 2246822519));
    const regime = Math.sin(t / (barSeconds * 47)) * 0.35; // trending vs ranging phases
    const vol = perBarVol * sessionVolMultiplier(t) * (0.6 + rand() * 0.8);
    // Mean-revert toward the anchor to keep prices in a sensible band.
    const pull = (anchor(t) - price) / price * 0.02;
    const ret = (regime * perBarVol) + pull + gaussian(rand) * vol;
    const open = price;
    const close = open * (1 + ret);
    const wickUp = Math.abs(gaussian(rand)) * vol * 0.6 * open;
    const wickDn = Math.abs(gaussian(rand)) * vol * 0.6 * open;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDn;
    const volume = Math.round((500 + rand() * 1500) * sessionVolMultiplier(t) * (1 + Math.abs(ret) / perBarVol));
    out.push({ time: t, open, high, low, close, volume });
    price = close;
  }
  return out;
}
