import { describe, expect, it } from "vitest";
import {
  ChartAnnotations,
  PaperBroker,
  ReplaySession,
  analyzeStructure,
  applyTick,
  atr,
  bucketStart,
  describeChartForModel,
  detectStructure,
  ema,
  findFairValueGaps,
  findLiquidity,
  findSwings,
  resample,
  riskReward,
  rsi,
  sessionLevels,
  simulateCandles,
  sma,
  validatePlan,
  type Candle,
} from "../src/index";

const bar = (time: number, o: number, h: number, l: number, c: number, v = 1): Candle => ({
  time, open: o, high: h, low: l, close: c, volume: v,
});

/** Build candles from close prices with ±0.5 wicks. */
function fromCloses(closes: number[], start = 1_700_000_000, step = 60): Candle[] {
  return closes.map((c, i) => {
    const o = i === 0 ? c : closes[i - 1]!;
    return bar(start + i * step, o, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, c);
  });
}

describe("indicators", () => {
  it("computes SMA and EMA with warm-up NaNs", () => {
    const v = [1, 2, 3, 4, 5];
    expect(sma(v, 3).slice(2)).toEqual([2, 3, 4]);
    expect(Number.isNaN(sma(v, 3)[1]!)).toBe(true);
    const e = ema(v, 3);
    expect(e[2]).toBe(2);
    expect(e[3]).toBeCloseTo(3);
    expect(e[4]).toBeCloseTo(4);
  });

  it("RSI is 100 for a monotonic rise and ~0 for a monotonic fall", () => {
    const up = Array.from({ length: 30 }, (_, i) => i);
    expect(rsi(up, 14).at(-1)).toBe(100);
    const down = up.map((x) => 100 - x);
    expect(rsi(down, 14).at(-1)!).toBeLessThan(1);
  });

  it("ATR of constant-range bars equals the range", () => {
    const c = Array.from({ length: 20 }, (_, i) => bar(i * 60, 10, 11, 9, 10));
    expect(atr(c, 14).at(-1)).toBeCloseTo(2);
  });
});

describe("timeframes", () => {
  it("resamples 1m into 5m buckets", () => {
    const c = Array.from({ length: 10 }, (_, i) => bar(i * 60, i, i + 1, i - 1, i + 0.5, 2));
    const r = resample(c, "5m");
    expect(r).toHaveLength(2);
    expect(r[0]).toEqual({ time: 0, open: 0, high: 5, low: -1, close: 4.5, volume: 10 });
  });

  it("applies ticks to the forming bar and opens new bars", () => {
    const series: Candle[] = [];
    applyTick(series, "1m", 120, 10);
    applyTick(series, "1m", 150, 12);
    applyTick(series, "1m", 170, 9);
    applyTick(series, "1m", 185, 11);
    expect(series).toHaveLength(2);
    expect(series[0]).toMatchObject({ time: 120, open: 10, high: 12, low: 9, close: 9 });
    expect(bucketStart(185, "1m")).toBe(180);
  });
});

describe("structure", () => {
  // Up, pullback, higher high, pullback, then a break of the higher low.
  const closes = [10, 11, 12, 13, 14, 13, 12, 11, 12, 13, 14, 15, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7];
  const candles = fromCloses(closes);

  it("finds fractal swing highs and lows", () => {
    const swings = findSwings(candles, 2, 2);
    const highs = swings.filter((s) => s.type === "high").map((s) => s.index);
    const lows = swings.filter((s) => s.type === "low").map((s) => s.index);
    expect(highs).toEqual([4, 12]);
    expect(lows).toContain(7);
  });

  it("labels a break against the trend as CHoCH", () => {
    const swings = findSwings(candles, 2, 2);
    const { breaks, trend } = detectStructure(candles, swings, 2);
    expect(breaks[0]).toMatchObject({ kind: "BOS", direction: "bullish" });
    const bearish = breaks.find((b) => b.direction === "bearish");
    expect(bearish?.kind).toBe("CHoCH");
    expect(trend).toBe("bearish");
  });

  it("detects fair value gaps and their fill", () => {
    const c = [
      bar(0, 10, 11, 9.5, 10.8),
      bar(60, 10.8, 14, 10.8, 13.8), // displacement
      bar(120, 13.8, 14.5, 12, 14.2), // low 12 > first high 11 -> bullish gap 11..12
      bar(180, 14.2, 14.4, 11.5, 12), // trades halfway into gap
    ];
    const gaps = findFairValueGaps(c);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ direction: "bullish", bottom: 11, top: 12, time: 60 });
    expect(gaps[0]!.filled).toBeCloseTo(0.5);
  });

  it("clusters equal highs into one buy-side pool and tracks sweeps", () => {
    const c = fromCloses([10, 12, 15, 12, 10, 12, 15.02, 12, 10, 9, 10]);
    const swings = findSwings(c, 2, 2);
    const pools = findLiquidity(c, swings, 0.1);
    const bsl = pools.find((p) => p.side === "buyside");
    expect(bsl?.touches).toBe(2);
    expect(bsl?.swept).toBe(false);
  });

  it("produces a grounded model description", () => {
    const sim = simulateCandles({ symbol: "XAUUSD", basePrice: 3600, annualVol: 0.15, barSeconds: 900 }, 1_764_000_000, 1_764_000_000 + 900 * 400);
    const s = analyzeStructure(sim, { barSeconds: 900 });
    const text = describeChartForModel("XAUUSD", "15m", sim, s, 2, 50);
    expect(text).toContain("SYMBOL XAUUSD | TIMEFRAME 15m");
    expect(text).toContain("OHLCV");
    expect(text.split("\n").filter((l) => /^\d+,/.test(l))).toHaveLength(50);
    expect(s.swings.length).toBeGreaterThan(10);
  });
});

describe("sessions", () => {
  it("computes London session range in New York time", () => {
    // 2025-01-15 is EST (UTC-5): London 02:00-05:00 NY = 07:00-10:00 UTC.
    const base = Date.UTC(2025, 0, 15, 6, 0) / 1000;
    const c = Array.from({ length: 5 * 4 }, (_, i) => {
      const t = base + i * 900;
      const inLondon = t >= base + 3600 && t < base + 4 * 3600;
      return bar(t, 100, inLondon ? 105 + i * 0.01 : 101, inLondon ? 95 : 99, 100);
    });
    const lv = sessionLevels(c, 900);
    const london = lv.sessions.find((s) => s.name === "London");
    expect(london).toBeDefined();
    expect(london!.start).toBe(base + 3600);
    expect(london!.low).toBe(95);
    expect(london!.complete).toBe(true);
  });
});

describe("paper broker", () => {
  it("fills market orders and realizes P&L with fees", () => {
    const b = new PaperBroker({ startingBalance: 1000, feeBps: 10 });
    b.onPrice("BTCUSD", 100, 1);
    b.placeOrder({ symbol: "BTCUSD", side: "buy", type: "market", quantity: 2 });
    b.onPrice("BTCUSD", 110, 2);
    expect(b.snapshot().unrealizedPnl).toBeCloseTo(20);
    b.closePosition("BTCUSD");
    const snap = b.snapshot();
    expect(snap.positions).toHaveLength(0);
    expect(snap.realizedPnl).toBeCloseTo(20);
    // fees: 2*100*0.001 + 2*110*0.001 = 0.42
    expect(snap.balance).toBeCloseTo(1000 + 20 - 0.42);
  });

  it("fills limit orders and exits on stop first when both bracket legs hit", () => {
    const b = new PaperBroker();
    b.onBar("X", bar(0, 100, 101, 99, 100));
    b.placeOrder({ symbol: "X", side: "buy", type: "limit", quantity: 1, price: 98, stopLoss: 95, takeProfit: 105 });
    const f1 = b.onBar("X", bar(60, 100, 100, 97, 99));
    expect(f1).toHaveLength(1);
    expect(f1[0]).toMatchObject({ price: 98, reason: "limit" });
    const f2 = b.onBar("X", bar(120, 99, 106, 94, 100));
    expect(f2[0]).toMatchObject({ reason: "stop_loss", price: 95 });
    expect(b.snapshot().realizedPnl).toBeCloseTo(-3);
  });

  it("handles shorts, take profit and position flips", () => {
    const b = new PaperBroker();
    b.onPrice("X", 50, 0);
    b.placeOrder({ symbol: "X", side: "sell", type: "market", quantity: 1, takeProfit: 45 });
    const f = b.onBar("X", bar(60, 49, 49.5, 44, 46));
    expect(f[0]).toMatchObject({ reason: "take_profit", price: 45, realizedPnl: 5 });
    b.placeOrder({ symbol: "X", side: "buy", type: "market", quantity: 1 });
    b.placeOrder({ symbol: "X", side: "sell", type: "market", quantity: 3 });
    expect(b.position("X")?.quantity).toBe(-2);
  });

  it("rejects invalid orders", () => {
    const b = new PaperBroker();
    expect(() => b.placeOrder({ symbol: "X", side: "buy", type: "market", quantity: 1 })).toThrow(/no price/);
    expect(() => b.placeOrder({ symbol: "X", side: "buy", type: "limit", quantity: 1 })).toThrow(/requires a price/);
  });
});

describe("replay", () => {
  it("reveals bars step by step", () => {
    const c = fromCloses([1, 2, 3, 4, 5]);
    const r = ReplaySession.fromTime(c, c[2]!.time);
    expect(r.visible()).toHaveLength(3);
    expect(r.step(5)).toHaveLength(2);
    expect(r.state()).toMatchObject({ barsLeft: 0, finished: true });
  });
});

describe("annotations schema", () => {
  const plan = {
    direction: "short" as const,
    entry: 3637,
    stop: 3646.5,
    targets: [{ price: 3625.1, label: "T1" }, { price: 3609, label: "T2" }],
    invalidation: "15m close above 3,646.25",
    steps: ["Wait for retest"],
  };

  it("validates a full payload and computes R:R", () => {
    const parsed = ChartAnnotations.parse({
      title: "Short idea (15m)", bias: "bearish", levels: [], zones: [], markers: [], paths: [], trade_plan: plan,
    });
    expect(riskReward(parsed.trade_plan!)).toBeCloseTo(11.9 / 9.5);
    expect(validatePlan(plan)).toEqual([]);
  });

  it("flags inconsistent plans and rejects unknown fields", () => {
    expect(validatePlan({ ...plan, stop: 3600 })).toHaveLength(1);
    expect(() => ChartAnnotations.parse({ title: "x", bias: "bearish", levels: [], zones: [], markers: [], paths: [], trade_plan: null, extra: 1 })).toThrow();
  });
});
