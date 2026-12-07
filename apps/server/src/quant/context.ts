import {
  aggregateBars,
  analyzeStructure,
  backtest,
  detectSetups,
  SETUP_NAMES,
  timeframeSeconds,
  TIMEFRAMES,
  trendBias,
  volumeProfile,
  type BacktestResult,
  type Candle,
  type Setup,
  type Timeframe,
} from "@orso/core";
import type { NewsService } from "../news/service";
import type { MarketDataHub } from "../providers/hub";

const MTF: Timeframe[] = ["1d", "4h", "1h", "15m", "5m", "1m"];
const BACKTEST_TTL = 15 * 60_000;

export interface SignalReport {
  setups: (Setup & { name: string; stats: { trades: number; winRate: number; expectancy: number; profitFactor: number } | null })[];
  backtest: Pick<BacktestResult, "bars" | "from" | "to" | "overall" | "bySetup">;
  htfTrend: string;
}

/** Builds the extra grounding Quant gets beyond the visible chart. */
export class ContextBuilder {
  private readonly btCache = new Map<string, { at: number; result: BacktestResult }>();

  constructor(private readonly hub: MarketDataHub, private readonly news?: NewsService) {}

  private fmt(n: number, p: number) {
    return n.toFixed(p);
  }

  /** One line per timeframe: bias, structure, nearest liquidity, value area. */
  async multiTimeframe(symbol: string, precision: number): Promise<string> {
    const lines: string[] = [];
    await Promise.all(
      MTF.map(async (tf) => {
        try {
          const c = await this.hub.history(symbol, tf, 300);
          if (c.length < 60) return;
          const s = analyzeStructure(c, { barSeconds: timeframeSeconds(tf) });
          const last = c[c.length - 1]!.close;
          const vp = volumeProfile(c.slice(-120), 40);
          const above = s.liquidity.filter((l) => !l.swept && l.price > last).sort((a, b) => a.price - b.price)[0];
          const below = s.liquidity.filter((l) => !l.swept && l.price < last).sort((a, b) => b.price - a.price)[0];
          const lastBreak = s.breaks[s.breaks.length - 1];
          const p = (n: number) => this.fmt(n, precision);
          lines[MTF.indexOf(tf)] =
            `${tf.padEnd(3)} bias ${trendBias(c)} | structure ${s.trend}` +
            (lastBreak ? ` (last ${lastBreak.kind} ${lastBreak.direction} @ ${p(lastBreak.level)})` : "") +
            (s.range ? ` | ${s.range.zone} of range ${p(s.range.low)}-${p(s.range.high)}` : "") +
            (above ? ` | BSL ${p(above.price)}` : "") +
            (below ? ` | SSL ${p(below.price)}` : "") +
            (vp ? ` | POC ${p(vp.poc)} VA ${p(vp.val)}-${p(vp.vah)}` : "");
        } catch {
          /* a missing timeframe shouldn't block analysis */
        }
      }),
    );
    const body = lines.filter(Boolean);
    return body.length ? `MULTI-TIMEFRAME (top-down):\n${body.join("\n")}` : "";
  }

  /** Walk-forward backtest of the setup engine on recent history, cached. */
  async backtestFor(symbol: string, tf: Timeframe): Promise<BacktestResult> {
    const key = `${symbol}|${tf}`;
    const hit = this.btCache.get(key);
    if (hit && Date.now() - hit.at < BACKTEST_TTL) return hit.result;
    const candles = await this.hub.history(symbol, tf, 1500);
    const result = backtest(candles, { barSeconds: timeframeSeconds(tf) });
    this.btCache.set(key, { at: Date.now(), result });
    return result;
  }

  /** Current setups on the given bars, each with the measured stats of its setup type. */
  async signals(symbol: string, tf: Timeframe, candles: readonly Candle[]): Promise<SignalReport> {
    const higher = TIMEFRAMES[Math.min(TIMEFRAMES.indexOf(tf) + 2, TIMEFRAMES.length - 1)]!;
    const htfTrend = trendBias(aggregateBars(candles, timeframeSeconds(higher)));
    const bt = await this.backtestFor(symbol, tf);
    const setups = detectSetups(candles, { htfTrend }).map((s) => {
      const st = bt.bySetup[s.id];
      return {
        ...s,
        name: SETUP_NAMES[s.id],
        stats: st ? { trades: st.trades, winRate: st.winRate, expectancy: st.expectancy, profitFactor: st.profitFactor } : null,
      };
    });
    return { setups, backtest: { bars: bt.bars, from: bt.from, to: bt.to, overall: bt.overall, bySetup: bt.bySetup }, htfTrend };
  }

  signalsText(r: SignalReport, precision: number): string {
    const p = (n: number) => n.toFixed(precision);
    const lines = [`STRATEGY ENGINE (higher-timeframe bias ${r.htfTrend}; backtest of the last ${r.backtest.bars} bars, costs included):`];
    for (const [id, st] of Object.entries(r.backtest.bySetup)) {
      lines.push(
        `- ${SETUP_NAMES[id as keyof typeof SETUP_NAMES]}: ${st!.trades} trades, win rate ${(st!.winRate * 100).toFixed(0)}%, ` +
          `expectancy ${st!.expectancy.toFixed(2)}R, profit factor ${Number.isFinite(st!.profitFactor) ? st!.profitFactor.toFixed(2) : "∞"}`,
      );
    }
    if (r.setups.length === 0) lines.push("CURRENT SIGNALS: none. The engine sees no qualifying setup on this bar.");
    for (const s of r.setups.slice(0, 3)) {
      lines.push(
        `CURRENT SIGNAL ${s.name} ${s.direction.toUpperCase()} score ${s.score}/100 entry ${p(s.entry)} stop ${p(s.stop)} target ${p(s.target)} ` +
          `R:R ${s.rr.toFixed(2)} | ${s.reasons.join("; ")}` +
          (s.stats ? ` | this setup historically: ${(s.stats.winRate * 100).toFixed(0)}% win, ${s.stats.expectancy.toFixed(2)}R expectancy over ${s.stats.trades} trades` : " | no history for this setup yet"),
      );
    }
    return lines.join("\n");
  }

  newsText(includeCalls: boolean): string {
    if (!this.news) return "";
    const now = Math.floor(Date.now() / 1000);
    const items = this.news.list(now - 3 * 3600, now + 24 * 3600, "high");
    if (!items.length) return "USD NEWS: no high-impact USD releases in the last 3h or next 24h.";
    const lines = ["USD NEWS (high impact, UTC):"];
    for (const i of items) {
      const when = new Date(i.time * 1000).toISOString().slice(5, 16).replace("T", " ");
      const mins = Math.round((i.time - now) / 60);
      const rel = mins >= 0 ? `in ${mins} min` : `${-mins} min ago`;
      let line = `- ${when} (${rel}) ${i.title} forecast ${i.forecastText ?? "n/a"} previous ${i.previousText ?? "n/a"}`;
      if (i.actual !== null) line += ` ACTUAL ${i.actualText ?? i.actual}`;
      if (includeCalls && i.call) line += ` | engine call: ${i.call.summary}`;
      lines.push(line);
    }
    return lines.join("\n");
  }

  volumeProfileText(candles: readonly Candle[], precision: number): string {
    const vp = volumeProfile(candles, 48);
    if (!vp) return "";
    const p = (n: number) => n.toFixed(precision);
    return `VOLUME PROFILE (visible range): POC ${p(vp.poc)} | value area ${p(vp.val)}-${p(vp.vah)}` +
      (vp.hvn.length ? ` | HVN ${vp.hvn.slice(0, 4).map(p).join(", ")}` : "") +
      (vp.lvn.length ? ` | LVN ${vp.lvn.slice(0, 4).map(p).join(", ")}` : "");
  }
}
