import type { Candle, Tick, Timeframe } from "@orso/core";
import type { CatalogEntry } from "../symbols";
import type { MarketDataProvider } from "./types";

const API = "https://api.twelvedata.com";
const INTERVAL: Record<Timeframe, string> = {
  "1m": "1min",
  "5m": "5min",
  "15m": "15min",
  "30m": "30min",
  "1h": "1h",
  "4h": "4h",
  "1d": "1day",
};

interface SeriesResponse {
  status?: string;
  message?: string;
  values?: { datetime: string; open: string; high: string; low: string; close: string; volume?: string }[];
}

/**
 * Twelve Data REST for forex and metals. Live prices are polled because the
 * streaming API requires a paid plan; swap in a broker or WebSocket feed for production.
 */
export class TwelveDataProvider implements MarketDataProvider {
  readonly id = "twelvedata";

  constructor(
    private readonly apiKey: string,
    private readonly pollMs = 5000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async history(entry: CatalogEntry, tf: Timeframe, limit: number): Promise<Candle[]> {
    const params = new URLSearchParams({
      symbol: entry.providerSymbol,
      interval: INTERVAL[tf],
      outputsize: String(Math.min(limit, 5000)),
      timezone: "UTC",
      order: "ASC",
      apikey: this.apiKey,
    });
    const res = await this.fetchImpl(`${API}/time_series?${params}`, { signal: AbortSignal.timeout(10_000) });
    const body = (await res.json()) as SeriesResponse;
    if (!res.ok || body.status === "error" || !body.values) {
      throw new Error(`twelvedata time_series: ${body.message ?? res.status}`);
    }
    return body.values.map((v) => ({
      time: Math.floor(Date.parse(`${v.datetime.replace(" ", "T")}${v.datetime.length > 10 ? "" : "T00:00:00"}Z`) / 1000),
      open: Number(v.open),
      high: Number(v.high),
      low: Number(v.low),
      close: Number(v.close),
      volume: v.volume ? Number(v.volume) : 0,
    }));
  }

  subscribe(entry: CatalogEntry, onTick: (tick: Tick) => void): () => void {
    let stopped = false;
    const poll = async () => {
      try {
        const params = new URLSearchParams({ symbol: entry.providerSymbol, apikey: this.apiKey });
        const res = await this.fetchImpl(`${API}/price?${params}`, { signal: AbortSignal.timeout(8000) });
        const body = (await res.json()) as { price?: string };
        if (!stopped && body.price) {
          onTick({ symbol: entry.symbol, time: Math.floor(Date.now() / 1000), price: Number(body.price) });
        }
      } catch {
        /* transient; next poll retries */
      }
    };
    void poll();
    const timer = setInterval(poll, this.pollMs);
    timer.unref?.();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }
}
