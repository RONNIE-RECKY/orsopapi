import type { SymbolInfo } from "@orso/core";

export interface CatalogEntry extends SymbolInfo {
  /** Provider-specific identifier, e.g. "BTCUSDT" (Binance) or "XAU/USD" (Twelve Data). */
  providerSymbol: string;
  /** Parameters for the simulated feed. */
  sim: { basePrice: number; annualVol: number };
}

export const CATALOG: CatalogEntry[] = [
  { symbol: "BTCUSD", name: "Bitcoin", assetClass: "crypto", pricePrecision: 2, provider: "binance", providerSymbol: "BTCUSDT", sim: { basePrice: 92000, annualVol: 0.55 } },
  { symbol: "ETHUSD", name: "Ethereum", assetClass: "crypto", pricePrecision: 2, provider: "binance", providerSymbol: "ETHUSDT", sim: { basePrice: 3200, annualVol: 0.7 } },
  { symbol: "SOLUSD", name: "Solana", assetClass: "crypto", pricePrecision: 2, provider: "binance", providerSymbol: "SOLUSDT", sim: { basePrice: 140, annualVol: 0.9 } },
  { symbol: "XRPUSD", name: "XRP", assetClass: "crypto", pricePrecision: 4, provider: "binance", providerSymbol: "XRPUSDT", sim: { basePrice: 2.1, annualVol: 0.9 } },
  { symbol: "BNBUSD", name: "BNB", assetClass: "crypto", pricePrecision: 2, provider: "binance", providerSymbol: "BNBUSDT", sim: { basePrice: 880, annualVol: 0.6 } },
  { symbol: "XAUUSD", name: "Gold Spot", assetClass: "commodity", pricePrecision: 2, provider: "twelvedata", providerSymbol: "XAU/USD", sim: { basePrice: 3640, annualVol: 0.16 } },
  { symbol: "XAGUSD", name: "Silver Spot", assetClass: "commodity", pricePrecision: 3, provider: "twelvedata", providerSymbol: "XAG/USD", sim: { basePrice: 46, annualVol: 0.3 } },
  { symbol: "EURUSD", name: "Euro / US Dollar", assetClass: "forex", pricePrecision: 5, provider: "twelvedata", providerSymbol: "EUR/USD", sim: { basePrice: 1.16, annualVol: 0.07 } },
  { symbol: "GBPUSD", name: "British Pound / US Dollar", assetClass: "forex", pricePrecision: 5, provider: "twelvedata", providerSymbol: "GBP/USD", sim: { basePrice: 1.33, annualVol: 0.08 } },
  { symbol: "USDJPY", name: "US Dollar / Japanese Yen", assetClass: "forex", pricePrecision: 3, provider: "twelvedata", providerSymbol: "USD/JPY", sim: { basePrice: 155, annualVol: 0.09 } },
];

export function findSymbol(symbol: string): CatalogEntry | undefined {
  return CATALOG.find((s) => s.symbol === symbol.toUpperCase());
}
