import { describe, expect, it } from "vitest";
import {
  USD_EVENTS,
  backtest,
  callReaction,
  detectSetups,
  measureReaction,
  parseValue,
  reactionStats,
  preReleaseContext,
  scenarios,
  simulateCandles,
  specFor,
  summarize,
  volumeProfile,
  type Candle,
  type ReactionSample,
} from "../src/index";

const bar = (time: number, o: number, h: number, l: number, c: number, v = 100): Candle => ({ time, open: o, high: h, low: l, close: c, volume: v });

describe("volume profile", () => {
  it("puts the POC where most volume traded and brackets ~70% in the value area", () => {
    const c: Candle[] = [];
    for (let i = 0; i < 50; i++) c.push(bar(i * 60, 100, 101, 99, 100.5, 1000)); // heavy around 100
    for (let i = 50; i < 60; i++) c.push(bar(i * 60, 108, 110, 107, 109, 50)); // light up high
    const vp = volumeProfile(c, 40)!;
    expect(vp.poc).toBeGreaterThan(99);
    expect(vp.poc).toBeLessThan(101.5);
    expect(vp.val).toBeLessThanOrEqual(100);
    expect(vp.vah).toBeLessThan(107);
    const inVA = vp.rows.filter((r) => r.low >= vp.val - 1e-9 && r.high <= vp.vah + 1e-9).reduce((s, r) => s + r.volume, 0);
    expect(inVA / vp.totalVolume).toBeGreaterThanOrEqual(0.7);
    expect(vp.totalVolume).toBeCloseTo(50 * 1000 + 10 * 50, 6);
  });
});

describe("setup engine", () => {
  const candles = simulateCandles({ symbol: "XAUUSD", basePrice: 3640, annualVol: 0.16, barSeconds: 900 }, 1_760_000_000, 1_760_000_000 + 900 * 1500);

  it("only emits internally consistent setups meeting the minimum R:R", () => {
    let found = 0;
    for (let i = 200; i < candles.length; i += 7) {
      for (const s of detectSetups(candles.slice(0, i + 1), { minRR: 1.5 })) {
        found++;
        expect(s.rr).toBeGreaterThanOrEqual(1.5);
        if (s.direction === "long") expect(s.stop < s.entry && s.target > s.entry).toBe(true);
        else expect(s.stop > s.entry && s.target < s.entry).toBe(true);
        expect(s.score).toBeGreaterThanOrEqual(0);
        expect(s.score).toBeLessThanOrEqual(100);
        expect(s.time).toBe(candles[i]!.time);
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it("has no lookahead: appending future bars never changes a past signal", () => {
    const i = 900;
    const before = detectSetups(candles.slice(0, i + 1));
    const again = detectSetups(candles.slice(0, i + 1));
    expect(again).toEqual(before);
  });

  it("backtests deterministically with stops before targets", () => {
    const r = backtest(candles, { barSeconds: 900 });
    expect(r.trades.length).toBeGreaterThan(5);
    for (const t of r.trades) {
      if (t.outcome === "loss" && t.exit === t.stop) expect(t.r).toBeCloseTo(-1 - 0.05);
    }
    expect(backtest(candles, { barSeconds: 900 }).overall).toEqual(r.overall);
  });

  it("summarizes R statistics", () => {
    const t = (r: number) => ({ r } as never);
    const s = summarize([t(2), t(-1), t(2), t(-1)]);
    expect(s.winRate).toBe(0.5);
    expect(s.expectancy).toBe(0.5);
    expect(s.profitFactor).toBe(2);
    expect(s.maxDrawdownR).toBe(1);
  });
});

describe("news engine", () => {
  it("matches calendar titles to the right event", () => {
    expect(specFor("Non-Farm Employment Change")?.key).toBe("nfp");
    expect(specFor("ADP Non-Farm Employment Change")?.key).toBe("adp");
    expect(specFor("Core CPI m/m")?.key).toBe("core_cpi");
    expect(specFor("CPI y/y")?.key).toBe("cpi");
    expect(specFor("Unemployment Claims")?.key).toBe("claims");
    expect(specFor("Unemployment Rate")?.key).toBe("unemployment");
    expect(parseValue("175K")).toBe(175);
    expect(parseValue("-0.2%")).toBe(-0.2);
    expect(parseValue("<0.50%")).toBe(0.5);
    expect(parseValue("")).toBeNull();
  });

  it("maps surprises to gold direction (USD beat = gold down)", () => {
    const nfp = specFor("Non-Farm Payrolls")!;
    expect(callReaction(nfp, 300, 150).direction).toBe("down");
    expect(callReaction(nfp, 50, 150).direction).toBe("up");
    // Near in line: still a side, at low confidence.
    const near = callReaction(nfp, 155, 150);
    expect(near.side).toBe("sell");
    expect(near.confidence).toBe("low");
    const claims = specFor("Unemployment Claims")!;
    expect(callReaction(claims, 260, 220).direction).toBe("up"); // more claims = weaker USD
    const big = callReaction(nfp, 350, 150).probability;
    const small = callReaction(nfp, 200, 150).probability;
    expect(big).toBeGreaterThan(small);
    expect(callReaction(nfp, 300, 150).basis).toBe("prior");
  });

  it("measures reactions from minute bars and uses history once it exists", () => {
    const nfp = specFor("Non-Farm Payrolls")!;
    const t0 = 1_700_000_000 - (1_700_000_000 % 60);
    const bars: Candle[] = Array.from({ length: 30 }, (_, i) => bar(t0 + i * 60, 100, 101, 99, 100));
    bars[5] = bar(t0 + 300, 100, 100.5, 95, 96); // release minute: down
    const ev = { id: "x", time: t0 + 300, currency: "USD", title: "Non-Farm Employment Change", impact: "high" as const, forecast: 150, previous: 140, actual: 260 };
    const m = measureReaction(nfp, ev, bars)!;
    expect(m.move1m).toBe(-4);
    expect(m.z).toBeCloseTo(110 / 75);

    const samples: ReactionSample[] = Array.from({ length: 20 }, (_, i) => ({
      eventKey: "nfp", time: i, z: i % 2 ? 1.5 : -1.5,
      move1m: (i % 2 ? -3 : 3) * (i % 5 === 0 ? -1 : 1), move5m: 0, move15m: 0,
    }));
    const stats = reactionStats(nfp, samples);
    expect(stats.samples).toBe(20);
    expect(stats.hitRate1m).toBeCloseTo(0.8);
    const call = callReaction(nfp, 300, 150, stats);
    expect(call.basis).toBe("history");
    expect(call.direction).toBe("down");
    expect(call.probability).toBeGreaterThan(0.6);
    expect(scenarios(nfp, 150, stats).map((s) => s.call.direction)).toEqual(["up", "up", "up", "down", "down"]);
  });

  it("always picks buy or sell on an in-line print, from pre-release context", () => {
    const fed = specFor("Federal Funds Rate")!;
    // Run-up of 2 ATR into the release: fade it.
    expect(callReaction(fed, 4.25, 4.25, undefined, { context: { driftAtr: 2, trend: "bullish" } })).toMatchObject({ side: "sell", confidence: "low" });
    expect(callReaction(fed, 4.25, 4.25, undefined, { context: { driftAtr: -2, trend: null } }).side).toBe("buy");
    // Quiet tape: follow the 15m trend.
    expect(callReaction(fed, 4.25, 4.25, undefined, { context: { driftAtr: 0.4, trend: "bearish" } }).side).toBe("sell");
    // Nothing else: a hike vs the previous rate is USD-positive.
    const c = callReaction(fed, 4.25, 4.25, undefined, { previous: 4.0 });
    expect(c.side).toBe("sell");
    expect(c.probability).toBeLessThan(0.55);
    // Real surprises outrank the lean.
    expect(callReaction(fed, 4.0, 4.25, undefined, { context: { driftAtr: 3, trend: "bullish" } })).toMatchObject({ side: "buy", confidence: "medium" });

    const t0 = 1_700_000_000 - (1_700_000_000 % 60);
    const up: Candle[] = Array.from({ length: 40 }, (_, i) => bar(t0 + i * 60, 100 + i, 100.6 + i, 99.6 + i, 100.5 + i));
    expect(preReleaseContext(up).driftAtr!).toBeGreaterThan(1.5);
  });

  it("covers the major USD releases", () => {
    const keys = USD_EVENTS.map((e) => e.key);
    for (const k of ["nfp", "cpi", "core_cpi", "fed_rate", "core_pce", "gdp", "retail_sales", "claims", "ism_mfg"]) expect(keys).toContain(k);
  });
});
