import { applyTick, timeframeSeconds, type Candle, type Timeframe } from "@orso/core";
import { useEffect, useRef, useState } from "react";
import { onStreamReconnect, useServices } from "./services";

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
    // After a dropped connection, refetch recent bars so ticks missed while offline don't leave a gap.
    const offReconnect = onStreamReconnect(() => {
      api
        .candles(symbol, timeframe, 50)
        .then((fresh) => {
          if (!alive || !fresh.length) return;
          const bars = candlesRef.current;
          const firstFresh = fresh[0]!.time;
          let i = bars.length;
          while (i > 0 && bars[i - 1]!.time >= firstFresh) i--;
          bars.splice(i, bars.length - i, ...fresh);
          setVersion((v) => v + 1);
        })
        .catch(() => {});
    });
    return () => {
      alive = false;
      offReconnect();
      unsub?.();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [api, stream, symbol, timeframe, enabled]);

  return { candles: candlesRef.current, version, loading, error, barSeconds: timeframeSeconds(timeframe) };
}
