import WebSocket from "ws";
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
 * Twelve Data for forex and metals: REST history plus the WebSocket price stream
 * (real-time, needs a plan that includes WebSocket access). Falls back to polling
 * the REST price endpoint if the socket is refused.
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

  async range(entry: CatalogEntry, tf: Timeframe, from: number, to: number): Promise<Candle[]> {
    const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 19).replace("T", " ");
    const params = new URLSearchParams({
      symbol: entry.providerSymbol, interval: INTERVAL[tf], start_date: iso(from), end_date: iso(to),
      timezone: "UTC", order: "ASC", outputsize: "5000", apikey: this.apiKey,
    });
    const res = await this.fetchImpl(`${API}/time_series?${params}`, { signal: AbortSignal.timeout(15_000) });
    const body = (await res.json()) as SeriesResponse;
    if (!res.ok || body.status === "error" || !body.values) throw new Error(`twelvedata range: ${body.message ?? res.status}`);
    return body.values.map((v) => ({
      time: Math.floor(Date.parse(`${v.datetime.replace(" ", "T")}${v.datetime.length > 10 ? "" : "T00:00:00"}Z`) / 1000),
      open: Number(v.open), high: Number(v.high), low: Number(v.low), close: Number(v.close), volume: v.volume ? Number(v.volume) : 0,
    }));
  }

  subscribe(entry: CatalogEntry, onTick: (tick: Tick) => void): () => void {
    let stopped = false;
    let ws: WebSocket | undefined;
    let heartbeat: NodeJS.Timeout | undefined;
    let poll: (() => void) | undefined;
    let retry = 0;

    const connect = () => {
      ws = new WebSocket(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(this.apiKey)}`);
      ws.on("open", () => {
        ws!.send(JSON.stringify({ action: "subscribe", params: { symbols: entry.providerSymbol } }));
        heartbeat = setInterval(() => ws?.send(JSON.stringify({ action: "heartbeat" })), 10_000);
      });
      ws.on("message", (raw) => {
        try {
          const m = JSON.parse(raw.toString()) as {
            event: string; symbol?: string; price?: number; timestamp?: number; bid?: number; ask?: number; status?: string;
          };
          if (m.event === "subscribe-status" && m.status === "error") {
            // Plan without WebSocket access: degrade to polling so the app still updates.
            ws?.close();
            stopped = true;
            poll = this.pollPrices(entry, onTick);
            return;
          }
          if (m.event !== "price" || typeof m.price !== "number") return;
          retry = 0;
          const ms = m.timestamp ? m.timestamp * 1000 : Date.now();
          onTick({ symbol: entry.symbol, time: Math.floor(ms / 1000), price: m.price, ms, bid: m.bid, ask: m.ask });
        } catch {
          /* ignore malformed frame */
        }
      });
      ws.on("close", () => {
        clearInterval(heartbeat);
        if (stopped) return;
        setTimeout(connect, Math.min(15_000, 500 * 2 ** retry++)).unref?.();
      });
      ws.on("error", () => ws?.close());
    };
    connect();
    return () => {
      stopped = true;
      clearInterval(heartbeat);
      ws?.close();
      poll?.();
    };
  }

  private pollPrices(entry: CatalogEntry, onTick: (tick: Tick) => void): () => void {
    let stopped = false;
    const run = async () => {
      try {
        const params = new URLSearchParams({ symbol: entry.providerSymbol, apikey: this.apiKey });
        const res = await this.fetchImpl(`${API}/price?${params}`, { signal: AbortSignal.timeout(8000) });
        const body = (await res.json()) as { price?: string };
        if (!stopped && body.price) onTick({ symbol: entry.symbol, time: Math.floor(Date.now() / 1000), price: Number(body.price), ms: Date.now() });
      } catch {
        /* transient */
      }
    };
    void run();
    const timer = setInterval(run, this.pollMs);
    timer.unref?.();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }
}
