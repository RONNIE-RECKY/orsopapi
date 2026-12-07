import WebSocket from "ws";
import type { Candle, Tick, Timeframe } from "@orso/core";
import type { CatalogEntry } from "../symbols";
import type { MarketDataProvider } from "./types";

const REST = "https://api.binance.com/api/v3/klines";
const WS = "wss://stream.binance.com:9443/ws";

type Kline = [number, string, string, string, string, string, ...unknown[]];

/** Binance spot klines and aggregated trades. Public endpoints, no API key. */
export class BinanceProvider implements MarketDataProvider {
  readonly id = "binance";

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async history(entry: CatalogEntry, tf: Timeframe, limit: number): Promise<Candle[]> {
    const url = `${REST}?symbol=${entry.providerSymbol}&interval=${tf}&limit=${Math.min(limit, 1000)}`;
    const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`binance klines ${res.status}: ${await res.text()}`);
    const rows = (await res.json()) as Kline[];
    return rows.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }));
  }

  async range(entry: CatalogEntry, tf: Timeframe, from: number, to: number): Promise<Candle[]> {
    const out: Candle[] = [];
    let start = from * 1000;
    while (start <= to * 1000) {
      const url = `${REST}?symbol=${entry.providerSymbol}&interval=${tf}&startTime=${start}&endTime=${to * 1000}&limit=1000`;
      const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`binance klines ${res.status}`);
      const rows = (await res.json()) as Kline[];
      if (rows.length === 0) break;
      for (const k of rows) out.push({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] });
      start = rows[rows.length - 1]![0] + 1;
      if (rows.length < 1000) break;
    }
    return out;
  }

  subscribe(entry: CatalogEntry, onTick: (tick: Tick) => void): () => void {
    let closed = false;
    let ws: WebSocket | undefined;
    let retry = 0;
    let lastEmit = 0;

    const connect = () => {
      ws = new WebSocket(`${WS}/${entry.providerSymbol.toLowerCase()}@aggTrade`);
      ws.on("open", () => (retry = 0));
      ws.on("message", (raw) => {
        try {
          const m = JSON.parse(raw.toString()) as { p: string; q: string; T: number };
          const now = Date.now();
          // Up to 10 updates/sec per symbol: well under a second behind, without flooding phones.
          if (now - lastEmit < 100) return;
          lastEmit = now;
          onTick({ symbol: entry.symbol, time: Math.floor(m.T / 1000), price: Number(m.p), ms: m.T });
        } catch {
          /* ignore malformed frames */
        }
      });
      ws.on("close", () => {
        if (closed) return;
        const delay = Math.min(30_000, 1000 * 2 ** retry++);
        setTimeout(connect, delay).unref?.();
      });
      ws.on("error", () => ws?.close());
    };
    connect();

    return () => {
      closed = true;
      ws?.close();
    };
  }
}
