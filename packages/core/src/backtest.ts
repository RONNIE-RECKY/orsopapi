import { aggregateBars, detectSetups, trendBias, type Setup, type SetupId } from "./strategies";
import type { Candle } from "./types";

export interface BacktestOptions {
  barSeconds: number;
  /** Only take setups scoring at least this. */
  minScore?: number;
  minRR?: number;
  /** Bars a pending limit entry stays valid. */
  entryValidBars?: number;
  /** Bars after which an open trade is closed at market. */
  maxHoldBars?: number;
  /** Round-trip cost in R (spread + commission), subtracted from every trade. */
  costR?: number;
  /** Higher-timeframe multiple used for the trend filter. */
  htfFactor?: number;
}

export interface Trade {
  setup: SetupId;
  direction: "long" | "short";
  score: number;
  signalTime: number;
  entryTime: number;
  exitTime: number;
  entry: number;
  stop: number;
  target: number;
  exit: number;
  r: number;
  outcome: "win" | "loss" | "timeout";
}

export interface SetupStats {
  trades: number;
  wins: number;
  winRate: number;
  avgR: number;
  /** Expected R per trade after costs. */
  expectancy: number;
  profitFactor: number;
  maxDrawdownR: number;
}

export interface BacktestResult {
  bars: number;
  from: number;
  to: number;
  trades: Trade[];
  overall: SetupStats;
  bySetup: Partial<Record<SetupId, SetupStats>>;
}

export function summarize(trades: readonly Trade[]): SetupStats {
  const wins = trades.filter((t) => t.r > 0).length;
  const gross = trades.filter((t) => t.r > 0).reduce((s, t) => s + t.r, 0);
  const loss = -trades.filter((t) => t.r <= 0).reduce((s, t) => s + t.r, 0);
  let peak = 0;
  let eq = 0;
  let dd = 0;
  for (const t of trades) {
    eq += t.r;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const total = trades.reduce((s, t) => s + t.r, 0);
  return {
    trades: trades.length,
    wins,
    winRate: trades.length ? wins / trades.length : 0,
    avgR: trades.length ? total / trades.length : 0,
    expectancy: trades.length ? total / trades.length : 0,
    profitFactor: loss > 0 ? gross / loss : gross > 0 ? Infinity : 0,
    maxDrawdownR: dd,
  };
}

/**
 * Walk-forward backtest of the setup engine: at each bar, setups are detected
 * from data up to that bar only; entries are limit orders filled on later bars;
 * if a bar touches both stop and target the stop is assumed first. One position
 * at a time. Results are in R (multiples of initial risk) so they compare across
 * symbols.
 */
export function backtest(candles: readonly Candle[], opts: BacktestOptions): BacktestResult {
  const minScore = opts.minScore ?? 60;
  const validBars = opts.entryValidBars ?? 8;
  const maxHold = opts.maxHoldBars ?? 120;
  const cost = opts.costR ?? 0.05;
  const htfSeconds = opts.barSeconds * (opts.htfFactor ?? 4);
  const trades: Trade[] = [];
  const warmup = 120;

  let pending: { setup: Setup; expires: number } | undefined;
  let open: { setup: Setup; entryIdx: number } | undefined;

  for (let i = warmup; i < candles.length; i++) {
    const bar = candles[i]!;

    if (open) {
      const s = open.setup;
      const long = s.direction === "long";
      const risk = Math.abs(s.entry - s.stop);
      const hitStop = long ? bar.low <= s.stop : bar.high >= s.stop;
      const hitTarget = long ? bar.high >= s.target : bar.low <= s.target;
      let exit: number | undefined;
      let outcome: Trade["outcome"] = "loss";
      if (hitStop) exit = s.stop;
      else if (hitTarget) {
        exit = s.target;
        outcome = "win";
      } else if (i - open.entryIdx >= maxHold) {
        exit = bar.close;
        outcome = "timeout";
      }
      if (exit !== undefined) {
        const r = ((long ? exit - s.entry : s.entry - exit) / risk) - cost;
        trades.push({
          setup: s.id, direction: s.direction, score: s.score, signalTime: s.time,
          entryTime: candles[open.entryIdx]!.time, exitTime: bar.time,
          entry: s.entry, stop: s.stop, target: s.target, exit, r,
          outcome: outcome === "timeout" ? "timeout" : r > 0 ? "win" : "loss",
        });
        open = undefined;
      }
      continue;
    }

    if (pending) {
      const s = pending.setup;
      const filled = s.direction === "long" ? bar.low <= s.entry : bar.high >= s.entry;
      const invalid = s.direction === "long" ? bar.low <= s.stop : bar.high >= s.stop;
      if (filled && !invalid) {
        open = { setup: s, entryIdx: i };
        pending = undefined;
        continue;
      }
      if (invalid || i >= pending.expires) pending = undefined;
      else continue;
    }

    const history = candles.slice(Math.max(0, i - 299), i + 1);
    const htf = trendBias(aggregateBars(candles.slice(Math.max(0, i - 1200), i + 1), htfSeconds));
    const best = detectSetups(history, { htfTrend: htf, minRR: opts.minRR }).find((s) => s.score >= minScore);
    if (!best) continue;
    // Confirmation entries at the signal close fill on the next bar's open region.
    pending = { setup: best, expires: i + validBars };
  }

  const bySetup: BacktestResult["bySetup"] = {};
  for (const id of new Set(trades.map((t) => t.setup))) bySetup[id] = summarize(trades.filter((t) => t.setup === id));
  return {
    bars: candles.length,
    from: candles[0]?.time ?? 0,
    to: candles[candles.length - 1]?.time ?? 0,
    trades,
    overall: summarize(trades),
    bySetup,
  };
}
