/** Unix time in seconds (UTC), matching the convention used by lightweight-charts. */
export type UnixSeconds = number;

export interface Candle {
  time: UnixSeconds;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type AssetClass = "crypto" | "forex" | "commodity" | "index" | "stock";

export interface SymbolInfo {
  /** Canonical app symbol, e.g. "BTCUSD", "XAUUSD". */
  symbol: string;
  name: string;
  assetClass: AssetClass;
  /** Number of decimals used to display prices. */
  pricePrecision: number;
  /** Data provider that serves this symbol. */
  provider: string;
}

export interface Tick {
  symbol: string;
  time: UnixSeconds;
  price: number;
  /** Exchange/provider timestamp in milliseconds, when known (used for latency display). */
  ms?: number;
  bid?: number;
  ask?: number;
}
