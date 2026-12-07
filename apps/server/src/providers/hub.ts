import type { Candle, Tick, Timeframe } from "@orso/core";
import type { Config } from "../config";
import { CATALOG, findSymbol, type CatalogEntry } from "../symbols";
import { BinanceProvider } from "./binance";
import { OandaProvider } from "./oanda";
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

  constructor(
    private readonly config: Pick<Config, "MARKET_DATA" | "TWELVEDATA_API_KEY" | "OANDA_API_TOKEN" | "OANDA_ACCOUNT_ID" | "OANDA_ENV">,
    simulated?: SimulatedProvider,
  ) {
    this.simulated = simulated ?? new SimulatedProvider();
    if (config.MARKET_DATA === "live") {
      this.providers.set("binance", new BinanceProvider());
      if (config.OANDA_API_TOKEN && config.OANDA_ACCOUNT_ID) {
        this.providers.set("oanda", new OandaProvider(config.OANDA_API_TOKEN, config.OANDA_ACCOUNT_ID, config.OANDA_ENV));
      }
      if (config.TWELVEDATA_API_KEY) {
        this.providers.set("twelvedata", new TwelveDataProvider(config.TWELVEDATA_API_KEY));
      }
    }
  }

  /**
   * The provider serving a symbol. Crypto goes to Binance; gold and forex prefer
   * OANDA's tick stream, then Twelve Data; anything unconfigured is simulated.
   */
  providerFor(entry: CatalogEntry): MarketDataProvider {
    if (entry.assetClass === "crypto") return this.providers.get("binance") ?? this.simulated;
    return this.providers.get("oanda") ?? this.providers.get("twelvedata") ?? this.simulated;
  }

  async range(symbol: string, tf: Timeframe, from: number, to: number): Promise<Candle[]> {
    const entry = findSymbol(symbol);
    if (!entry) throw new UnknownSymbolError(symbol);
    const p = this.providerFor(entry);
    if (!p.range) throw new Error(`${p.id} does not support historical ranges`);
    return p.range(entry, tf, from, to);
  }

  /** Latest tick seen for a symbol, if streaming. */
  lastTick(symbol: string): Tick | undefined {
    return this.upstreams.get(symbol.toUpperCase())?.last;
  }

  symbols() {
    return CATALOG.map(({ symbol, name, assetClass, pricePrecision, provider }) => ({
      symbol,
      name,
      assetClass,
      pricePrecision,
      provider: this.providerFor(CATALOG.find((c) => c.symbol === symbol)!).id,
      last: this.upstreams.get(symbol)?.last?.price,
    }));
  }

  async history(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
    const entry = findSymbol(symbol);
    if (!entry) throw new UnknownSymbolError(symbol);
    const key = `${entry.symbol}|${tf}|${limit}`;
    const hit = this.cache.get(key);
    // Short TTL: live ticks are applied on top by clients, so history only needs to be near-fresh.
    if (hit && Date.now() - hit.at < 1000) return hit.data.map((c) => ({ ...c }));
    const data = await this.providerFor(entry).history(entry, tf, limit);
    this.cache.set(key, { at: Date.now(), data });
    return data.map((c) => ({ ...c }));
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
