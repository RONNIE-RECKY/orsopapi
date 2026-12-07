import type { Candle, Tick, Timeframe } from "@orso/core";
import type { CatalogEntry } from "../symbols";

export interface MarketDataProvider {
  readonly id: string;
  /** Most recent `limit` candles, ascending; the last one may still be forming. */
  history(entry: CatalogEntry, tf: Timeframe, limit: number): Promise<Candle[]>;
  /** Candles between two times (inclusive), ascending. Optional: used for news-reaction backfills. */
  range?(entry: CatalogEntry, tf: Timeframe, from: number, to: number): Promise<Candle[]>;
  /** Start streaming price updates; returns an unsubscribe function. */
  subscribe(entry: CatalogEntry, onTick: (tick: Tick) => void): () => void;
}
