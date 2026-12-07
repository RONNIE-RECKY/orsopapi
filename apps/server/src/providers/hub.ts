import type { Candle, Tick, Timeframe } from "@orso/core";
import type { Config } from "../config";
import { CATALOG, findSymbol, type CatalogEntry } from "../symbols";
import { BinanceProvider } from "./binance";
import { SimulatedProvider } from "./simulated";
import { TwelveDataProvider } from "./twelvedata";
import type { MarketDataProvider } from "./types";

interface Upstream {
  unsubscribe: () => void;
  listeners: Set<(t: Tick) => void>;
  last?: Tick;
}

/**
 * Routes symbols to providers, caches history briefly, and fans one upstream
 * subscription per symbol out to any number of connected clients.
 */
export class MarketDataHub {
  private readonly providers = new Map<string, MarketDataProvider>();
  private readonly upstreams = new Map<string, Upstream>();
  private readonly cache = new Map<string, { at: number; data: Candle[] }>();
  readonly simulated: SimulatedProvider;

  constructor(private readonly config: Pick<Config, "MARKET_DATA" | "TWELVEDATA_API_KEY">, simulated?: SimulatedProvider) {
    this.simulated = simulated ?? new SimulatedProvider();
    if (config.MARKET_DATA === "live") {
      this.providers.set("binance", new BinanceProvider());
      if (config.TWELVEDATA_API_KEY) {
        this.providers.set("twelvedata", new TwelveDataProvider(config.TWELVEDATA_API_KEY));
      }
    }
  }

  /** The provider serving a symbol; falls back to simulated data when not configured. */
  providerFor(entry: CatalogEntry): MarketDataProvider {
    return this.providers.get(entry.provider) ?? this.simulated;
  }

  symbols() {
    return CATALOG.map(({ symbol, name, assetClass, pricePrecision, provider }) => ({
      symbol,
      name,
      assetClass,
      pricePrecision,
      provider: this.providers.has(provider) ? provider : "simulated",
      last: this.upstreams.get(symbol)?.last?.price,
    }));
  }

  async history(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
    const entry = findSymbol(symbol);
    if (!entry) throw new UnknownSymbolError(symbol);
    const key = `${entry.symbol}|${tf}|${limit}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 5000) return hit.data;
    const data = await this.providerFor(entry).history(entry, tf, limit);
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  subscribe(symbol: string, listener: (t: Tick) => void): () => void {
    const entry = findSymbol(symbol);
    if (!entry) throw new UnknownSymbolError(symbol);
    let up = this.upstreams.get(entry.symbol);
    if (!up) {
      const listeners = new Set<(t: Tick) => void>();
      const created: Upstream = { listeners, unsubscribe: () => {} };
      created.unsubscribe = this.providerFor(entry).subscribe(entry, (t) => {
        created.last = t;
        for (const l of listeners) l(t);
      });
      up = created;
      this.upstreams.set(entry.symbol, up);
    }
    up.listeners.add(listener);
    if (up.last) listener(up.last);
    const current = up;
    return () => {
      current.listeners.delete(listener);
      if (current.listeners.size === 0) {
        current.unsubscribe();
        this.upstreams.delete(entry.symbol);
      }
    };
  }

  close(): void {
    for (const up of this.upstreams.values()) up.unsubscribe();
    this.upstreams.clear();
  }
}

export class UnknownSymbolError extends Error {
  constructor(symbol: string) {
    super(`unknown symbol ${symbol}`);
  }
}
