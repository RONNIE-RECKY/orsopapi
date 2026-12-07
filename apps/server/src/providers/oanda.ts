import type { Candle, Tick, Timeframe } from "@orso/core";
import type { CatalogEntry } from "../symbols";
import type { MarketDataProvider } from "./types";

const GRANULARITY: Record<Timeframe, string> = { "1m": "M1", "5m": "M5", "15m": "M15", "30m": "M30", "1h": "H1", "4h": "H4", "1d": "D" };

interface OandaCandle {
  complete: boolean;
  volume: number;
  time: string;
  mid?: { o: string; h: string; l: string; c: string };
}

/** RFC3339 with up to nanosecond precision -> unix ms. */
export function parseOandaTime(t: string): number {
  return Date.parse(t.replace(/\.(\d{3})\d*Z$/, ".$1Z"));
}

/**
 * OANDA v20: tick-by-tick pricing stream (sub-second) and mid-price candles.
 * Symbols map as XAUUSD -> XAU_USD.
 */
export class OandaProvider implements MarketDataProvider {
  readonly id = "oanda";
  private readonly rest: string;
  private readonly stream: string;

  constructor(
    private readonly token: string,
    private readonly accountId: string,
    env: "practice" | "live",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.rest = env === "live" ? "https://api-fxtrade.oanda.com" : "https://api-fxpractice.oanda.com";
    this.stream = env === "live" ? "https://stream-fxtrade.oanda.com" : "https://stream-fxpractice.oanda.com";
  }

  static instrument(entry: CatalogEntry): string {
    return `${entry.symbol.slice(0, 3)}_${entry.symbol.slice(3)}`;
  }

  private headers() {
    return { authorization: `Bearer ${this.token}`, "accept-datetime-format": "RFC3339" };
  }

  private async candles(entry: CatalogEntry, tf: Timeframe, params: Record<string, string>): Promise<Candle[]> {
    const q = new URLSearchParams({
      granularity: GRANULARITY[tf],
      price: "M",
      dailyAlignment: "0",
      alignmentTimezone: "Etc/UTC",
      ...params,
    });
    const res = await this.fetchImpl(`${this.rest}/v3/instruments/${OandaProvider.instrument(entry)}/candles?${q}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json()) as { candles?: OandaCandle[]; errorMessage?: string };
    if (!res.ok || !body.candles) throw new Error(`oanda candles ${res.status}: ${body.errorMessage ?? ""}`);
    return body.candles
      .filter((c) => c.mid)
      .map((c) => ({
        time: Math.floor(parseOandaTime(c.time) / 1000),
        open: Number(c.mid!.o),
        high: Number(c.mid!.h),
        low: Number(c.mid!.l),
        close: Number(c.mid!.c),
        volume: c.volume,
      }));
  }

  history(entry: CatalogEntry, tf: Timeframe, limit: number): Promise<Candle[]> {
    return this.candles(entry, tf, { count: String(Math.min(limit, 5000)) });
  }

  async range(entry: CatalogEntry, tf: Timeframe, from: number, to: number): Promise<Candle[]> {
    return this.candles(entry, tf, { from: new Date(from * 1000).toISOString(), to: new Date(to * 1000).toISOString() });
  }

  subscribe(entry: CatalogEntry, onTick: (tick: Tick) => void): () => void {
    let stopped = false;
    let controller: AbortController | undefined;
    let retry = 0;
    const url = `${this.stream}/v3/accounts/${this.accountId}/pricing/stream?instruments=${OandaProvider.instrument(entry)}`;

    const run = async () => {
      while (!stopped) {
        controller = new AbortController();
        // OANDA sends a heartbeat every ~5s; treat 15s of silence as a dead stream.
        let watchdog = setTimeout(() => controller?.abort(), 15_000);
        try {
          const res = await this.fetchImpl(url, { headers: this.headers(), signal: controller.signal });
          if (!res.ok || !res.body) throw new Error(`oanda stream ${res.status}`);
          retry = 0;
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let buf = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            clearTimeout(watchdog);
            watchdog = setTimeout(() => controller?.abort(), 15_000);
            buf += value;
            let nl: number;
            while ((nl = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (!line) continue;
              const msg = JSON.parse(line) as {
                type: string;
                time: string;
                bids?: { price: string }[];
                asks?: { price: string }[];
                closeoutBid?: string;
                closeoutAsk?: string;
              };
              if (msg.type !== "PRICE") continue;
              const bid = Number(msg.bids?.[0]?.price ?? msg.closeoutBid);
              const ask = Number(msg.asks?.[0]?.price ?? msg.closeoutAsk);
              if (!Number.isFinite(bid) || !Number.isFinite(ask)) continue;
              const ms = parseOandaTime(msg.time);
              onTick({ symbol: entry.symbol, time: Math.floor(ms / 1000), price: (bid + ask) / 2, ms, bid, ask });
            }
          }
        } catch {
          /* reconnect below */
        } finally {
          clearTimeout(watchdog);
        }
        if (stopped) break;
        await new Promise((r) => setTimeout(r, Math.min(15_000, 500 * 2 ** retry++)));
      }
    };
    void run();
    return () => {
      stopped = true;
      controller?.abort();
    };
  }
}
