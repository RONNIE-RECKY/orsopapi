import { applyTick, timeframeSeconds, type Candle, type Timeframe } from "@orso/core";
import { useEffect, useRef, useState } from "react";
import { useServices } from "./services";

export interface MarketData {
  candles: Candle[];
  /** Increments on every in-place update so consumers can react. */
  version: number;
  loading: boolean;
  error?: string;
  barSeconds: number;
}

/**
 * History for a symbol/timeframe, kept current by live ticks. Candles are
 * mutated in place for speed; `version` changes on each update.
 */
export function useMarketData(symbol: string, timeframe: Timeframe, enabled = true): MarketData {
  const { api, stream } = useServices();
  const candlesRef = useRef<Candle[]>([]);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let unsub: (() => void) | undefined;
    let frame = 0;
    setLoading(true);
    setError(undefined);
    candlesRef.current = [];
    setVersion((v) => v + 1);

    const load = async (attempt = 0): Promise<void> => {
      try {
        const data = await api.candles(symbol, timeframe, 600);
        if (!alive) return;
        candlesRef.current = data;
        setLoading(false);
        setVersion((v) => v + 1);
        unsub = stream.subscribe(symbol, (t) => {
          applyTick(candlesRef.current, timeframe, t.time, t.price);
          if (!frame) {
            frame = requestAnimationFrame(() => {
              frame = 0;
              setVersion((v) => v + 1);
            });
          }
        });
      } catch (e) {
        if (!alive) return;
        setError((e as Error).message);
        setLoading(false);
        if (attempt < 5) setTimeout(() => alive && void load(attempt + 1), 2000 * (attempt + 1));
      }
    };
    void load();
    return () => {
      alive = false;
      unsub?.();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [api, stream, symbol, timeframe, enabled]);

  return { candles: candlesRef.current, version, loading, error, barSeconds: timeframeSeconds(timeframe) };
}
