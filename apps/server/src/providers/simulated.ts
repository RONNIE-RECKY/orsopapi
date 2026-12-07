import {
  resample,
  simulateCandles,
  simulateFrom,
  timeframeSeconds,
  type Candle,
  type Tick,
  type Timeframe,
} from "@orso/core";
import type { CatalogEntry } from "../symbols";
import type { MarketDataProvider } from "./types";

const BASE_SECONDS = 60;
const INTRADAY_LOOKBACK_DAYS = 12;

interface SimState {
  base: Candle[]; // continuous 1m series, extended live
  timer?: NodeJS.Timeout;
  listeners: Set<(t: Tick) => void>;
}

/**
 * Synthetic market data with a continuous 1-minute base series per symbol, so all
 * intraday timeframes agree with each other and with the live feed. Higher
 * timeframes (4h, 1d) use their own longer deterministic series.
 */
export class SimulatedProvider implements MarketDataProvider {
  readonly id = "simulated";
  private readonly state = new Map<string, SimState>();

  constructor(private readonly now: () => number = () => Math.floor(Date.now() / 1000)) {}

  private ensure(entry: CatalogEntry): SimState {
    let s = this.state.get(entry.symbol);
    if (!s) {
      const end = Math.floor(this.now() / BASE_SECONDS) * BASE_SECONDS;
      const base = simulateCandles(
        { symbol: entry.symbol, ...entry.sim, barSeconds: BASE_SECONDS },
        end - INTRADAY_LOOKBACK_DAYS * 86400,
        end,
      );
      s = { base, listeners: new Set() };
      this.state.set(entry.symbol, s);
    }
    this.extend(entry, s);
    return s;
  }

  /** Fill in any whole minutes that elapsed since the series was last touched. */
  private extend(entry: CatalogEntry, s: SimState): void {
    const last = s.base[s.base.length - 1]!;
    const end = Math.floor(this.now() / BASE_SECONDS) * BASE_SECONDS;
    if (end > last.time) {
      const more = simulateFrom(
        { symbol: entry.symbol, ...entry.sim, barSeconds: BASE_SECONDS },
        last.time + BASE_SECONDS,
        end,
        last.close,
      );
      s.base.push(...more);
    }
  }

  async range(entry: CatalogEntry, tf: Timeframe, from: number, to: number): Promise<Candle[]> {
    const sec = timeframeSeconds(tf);
    return simulateCandles({ symbol: `${entry.symbol}:${tf}:range`, ...entry.sim, barSeconds: sec }, from, to);
  }

  async history(entry: CatalogEntry, tf: Timeframe, limit: number): Promise<Candle[]> {
    const sec = timeframeSeconds(tf);
    if (sec >= 14400) {
      const end = Math.floor(this.now() / sec) * sec;
      const series = simulateCandles({ symbol: `${entry.symbol}:${tf}`, ...entry.sim, barSeconds: sec }, end - sec * (limit - 1), end);
      // Stitch the last bar to the live price so the higher timeframe tracks the feed.
      const live = this.ensure(entry).base.at(-1)!;
      const lastBar = series.at(-1)!;
      const shift = live.close / lastBar.close;
      return series.map((c) => ({ ...c, open: c.open * shift, high: c.high * shift, low: c.low * shift, close: c.close * shift }));
    }
    const s = this.ensure(entry);
    const out = tf === "1m" ? s.base.map((c) => ({ ...c })) : resample(s.base, tf);
    return out.slice(-limit);
  }

  subscribe(entry: CatalogEntry, onTick: (tick: Tick) => void): () => void {
    const s = this.ensure(entry);
    s.listeners.add(onTick);
    if (!s.timer) {
      const tickVol = entry.sim.annualVol * Math.sqrt(0.25 / (365 * 86400));
      s.timer = setInterval(() => {
        this.extend(entry, s);
        const bar = s.base[s.base.length - 1]!;
        const t = this.now();
        // Random-walk within the forming minute, keeping the 1m bar consistent.
        const price = bar.close * (1 + (Math.random() - 0.5) * 2 * tickVol * 3);
        if (Math.floor(t / BASE_SECONDS) * BASE_SECONDS === bar.time) {
          bar.high = Math.max(bar.high, price);
          bar.low = Math.min(bar.low, price);
          bar.close = price;
        }
        const ms = Date.now();
        for (const l of s.listeners) l({ symbol: entry.symbol, time: t, price, ms });
      }, 250);
      s.timer.unref?.();
    }
    return () => {
      s.listeners.delete(onTick);
      if (s.listeners.size === 0 && s.timer) {
        clearInterval(s.timer);
        s.timer = undefined;
      }
    };
  }
}
