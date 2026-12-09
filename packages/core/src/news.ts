import type { Candle, UnixSeconds } from "./types";
import { atr } from "./indicators";

export type Impact = "high" | "medium" | "low";

export interface EconomicEvent {
  id: string;
  /** Release time (unix seconds, UTC). */
  time: UnixSeconds;
  currency: string;
  title: string;
  impact: Impact;
  /** Values as published, in the release's own units (e.g. "175K" -> 175, "2.9%" -> 2.9). */
  forecast: number | null;
  previous: number | null;
  actual: number | null;
  /** Raw strings for display. */
  forecastText?: string;
  previousText?: string;
  actualText?: string;
}

export interface EventSpec {
  key: string;
  name: string;
  /** Title patterns that identify the event across calendar providers. */
  match: RegExp;
  /** Whether a HIGHER than expected print is good for the USD. */
  usdPositiveWhen: "higher" | "lower";
  /** Typical size of a surprise in the event's units, used to normalize until history exists. */
  typicalSurprise: number;
  tier: 1 | 2;
}

/** Major USD releases that move gold, with the direction a beat pushes the dollar. */
export const USD_EVENTS: EventSpec[] = [
  // Order matters: more specific patterns first (ADP before NFP, core before headline).
  { key: "adp", name: "ADP Employment", match: /adp/i, usdPositiveWhen: "higher", typicalSurprise: 40, tier: 2 },
  { key: "nfp", name: "Non-Farm Payrolls", match: /non-?farm (employment change|payrolls)/i, usdPositiveWhen: "higher", typicalSurprise: 75, tier: 1 },
  { key: "unemployment", name: "Unemployment Rate", match: /^unemployment rate/i, usdPositiveWhen: "lower", typicalSurprise: 0.1, tier: 1 },
  { key: "ahe", name: "Average Hourly Earnings", match: /average hourly earnings/i, usdPositiveWhen: "higher", typicalSurprise: 0.1, tier: 1 },
  { key: "core_cpi", name: "Core CPI", match: /core cpi|cpi ex food/i, usdPositiveWhen: "higher", typicalSurprise: 0.1, tier: 1 },
  { key: "cpi", name: "CPI", match: /^cpi|consumer price index/i, usdPositiveWhen: "higher", typicalSurprise: 0.1, tier: 1 },
  { key: "core_pce", name: "Core PCE Price Index", match: /core pce/i, usdPositiveWhen: "higher", typicalSurprise: 0.1, tier: 1 },
  { key: "fed_rate", name: "Fed Funds Rate", match: /federal funds rate|fed interest rate|fomc.*rate/i, usdPositiveWhen: "higher", typicalSurprise: 0.25, tier: 1 },
  { key: "gdp", name: "GDP", match: /gdp/i, usdPositiveWhen: "higher", typicalSurprise: 0.4, tier: 1 },
  { key: "retail_sales", name: "Retail Sales", match: /retail sales/i, usdPositiveWhen: "higher", typicalSurprise: 0.4, tier: 1 },
  { key: "core_ppi", name: "Core PPI", match: /core ppi/i, usdPositiveWhen: "higher", typicalSurprise: 0.2, tier: 2 },
  { key: "ppi", name: "PPI", match: /^ppi|producer price/i, usdPositiveWhen: "higher", typicalSurprise: 0.2, tier: 2 },
  { key: "ism_mfg", name: "ISM Manufacturing PMI", match: /ism manufacturing pmi/i, usdPositiveWhen: "higher", typicalSurprise: 1.5, tier: 2 },
  { key: "ism_svc", name: "ISM Services PMI", match: /ism (services|non-manufacturing) pmi/i, usdPositiveWhen: "higher", typicalSurprise: 1.5, tier: 2 },
  { key: "claims", name: "Unemployment Claims", match: /unemployment claims|jobless claims/i, usdPositiveWhen: "lower", typicalSurprise: 12, tier: 2 },
  { key: "jolts", name: "JOLTS Job Openings", match: /jolts/i, usdPositiveWhen: "higher", typicalSurprise: 0.4, tier: 2 },
  { key: "durables", name: "Durable Goods Orders", match: /durable goods/i, usdPositiveWhen: "higher", typicalSurprise: 1.5, tier: 2 },
  { key: "philly", name: "Philly Fed Manufacturing", match: /philly fed/i, usdPositiveWhen: "higher", typicalSurprise: 8, tier: 2 },
  { key: "empire", name: "Empire State Manufacturing", match: /empire state/i, usdPositiveWhen: "higher", typicalSurprise: 6, tier: 2 },
  { key: "umich", name: "UoM Consumer Sentiment", match: /(uom|michigan).*sentiment/i, usdPositiveWhen: "higher", typicalSurprise: 2.5, tier: 2 },
  { key: "cb_conf", name: "CB Consumer Confidence", match: /consumer confidence/i, usdPositiveWhen: "higher", typicalSurprise: 4, tier: 2 },
];

export function specFor(title: string): EventSpec | undefined {
  return USD_EVENTS.find((s) => s.match.test(title.trim()));
}

/** Parse calendar values like "175K", "-0.2%", "4.25%", "1.2M", "<0.50%" into numbers in their own units. */
export function parseValue(text: string | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  const m = /-?\d+(?:\.\d+)?/.exec(String(text).replace(/,/g, ""));
  return m ? Number(m[0]) : null;
}

export interface ReactionSample {
  eventKey: string;
  time: UnixSeconds;
  /** Normalized surprise: (actual - forecast) / typical surprise. Positive = beat. */
  z: number;
  /** Gold move from the release-minute open, in price units. */
  move1m: number;
  move5m: number;
  move15m: number;
}

/** XAUUSD direction implied by a surprise: a USD-positive surprise is gold-negative. */
export function impliedGoldSign(spec: EventSpec, z: number): -1 | 0 | 1 {
  if (Math.abs(z) < 0.3) return 0;
  const usd = (z > 0 ? 1 : -1) * (spec.usdPositiveWhen === "higher" ? 1 : -1);
  return usd > 0 ? -1 : 1;
}

export function surpriseZ(spec: EventSpec, actual: number, forecast: number, scale?: number): number {
  return (actual - forecast) / (scale ?? spec.typicalSurprise);
}

/**
 * Measure how XAUUSD actually moved after a release, from 1-minute bars.
 * Returns null when the bars around the release are missing.
 */
export function measureReaction(spec: EventSpec, ev: EconomicEvent, minuteBars: readonly Candle[]): ReactionSample | null {
  if (ev.actual === null || ev.forecast === null) return null;
  const t = Math.floor(ev.time / 60) * 60;
  const idx = minuteBars.findIndex((c) => c.time === t);
  if (idx < 0 || idx + 15 > minuteBars.length) return null;
  const open = minuteBars[idx]!.open;
  return {
    eventKey: spec.key,
    time: ev.time,
    z: surpriseZ(spec, ev.actual, ev.forecast),
    move1m: minuteBars[idx]!.close - open,
    move5m: minuteBars[idx + 4]!.close - open,
    move15m: minuteBars[idx + 14]!.close - open,
  };
}

export interface ReactionStats {
  eventKey: string;
  samples: number;
  /** Share of releases with a meaningful surprise where gold's first minute moved the implied way. */
  hitRate1m: number | null;
  hitRate5m: number | null;
  /** Share of those where the 15-minute move reversed the first minute (fade risk). */
  reversalRate: number | null;
  avgAbsMove1m: number;
  avgAbsMove5m: number;
  /** Gold move per 1.0 of normalized surprise in the implied direction (first minute). */
  movePerZ: number | null;
  /** Empirical surprise scale (std of actual - forecast) once enough history exists. */
  surpriseStd: number | null;
}

export function reactionStats(spec: EventSpec, samples: readonly ReactionSample[], rawSurprises: readonly number[] = []): ReactionStats {
  const s = samples.filter((x) => x.eventKey === spec.key);
  const signal = s.filter((x) => impliedGoldSign(spec, x.z) !== 0);
  const hit = (pick: (x: ReactionSample) => number) =>
    signal.length ? signal.filter((x) => Math.sign(pick(x)) === impliedGoldSign(spec, x.z)).length / signal.length : null;
  const reversals = signal.filter((x) => Math.sign(x.move1m) !== 0 && Math.sign(x.move15m) === -Math.sign(x.move1m)).length;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  let movePerZ: number | null = null;
  if (signal.length >= 5) {
    // Least squares through the origin: signed move vs |z| in the implied direction.
    const xs = signal.map((x) => Math.abs(x.z));
    const ys = signal.map((x) => x.move1m * impliedGoldSign(spec, x.z));
    const sxx = xs.reduce((a, x) => a + x * x, 0);
    movePerZ = sxx > 0 ? xs.reduce((a, x, i) => a + x * ys[i]!, 0) / sxx : null;
  }
  let surpriseStd: number | null = null;
  if (rawSurprises.length >= 8) {
    const m = avg([...rawSurprises]);
    surpriseStd = Math.sqrt(avg(rawSurprises.map((x) => (x - m) ** 2))) || null;
  }
  return {
    eventKey: spec.key,
    samples: s.length,
    hitRate1m: hit((x) => x.move1m),
    hitRate5m: hit((x) => x.move5m),
    reversalRate: signal.length ? reversals / signal.length : null,
    avgAbsMove1m: avg(s.map((x) => Math.abs(x.move1m))),
    avgAbsMove5m: avg(s.map((x) => Math.abs(x.move5m))),
    movePerZ,
    surpriseStd,
  };
}

/** Gold's price action going into a release, used to pick a side when the print itself gives no edge. */
export interface PreReleaseContext {
  /** XAUUSD move over the 30 minutes before release, in 1-minute ATRs (positive = up). */
  driftAtr: number | null;
  /** Higher-timeframe (15m) trend going into the release. */
  trend: "bullish" | "bearish" | "neutral" | null;
}

/** Summarize the last minutes of 1m bars and a 15m trend into a PreReleaseContext. */
export function preReleaseContext(minuteBars: readonly Candle[], trend: PreReleaseContext["trend"] = null): PreReleaseContext {
  if (minuteBars.length < 31) return { driftAtr: null, trend };
  const last = minuteBars.length - 1;
  const a = atr(minuteBars, 14)[last];
  const drift = minuteBars[last]!.close - minuteBars[last - 30]!.close;
  return { driftAtr: a && Number.isFinite(a) && a > 0 ? drift / a : null, trend };
}

export interface NewsCall {
  eventKey: string;
  /** Always a side: the first 1-minute candle's expected direction. */
  direction: "up" | "down";
  side: "buy" | "sell";
  /** high: strong surprise; medium: clear surprise; low: a lean when the print is near forecast. */
  confidence: "high" | "medium" | "low";
  /** What decided the side. */
  reason: string;
  /** Probability the first 1-minute candle closes in `direction` (0.5 = coin flip). */
  probability: number;
  /** Expected first-minute move in price units (signed), when measurable. */
  expectedMove1m: number | null;
  z: number;
  basis: "history" | "prior";
  reversalRisk: number | null;
  summary: string;
}

const MIN_SAMPLES = 8;

/**
 * Direction call for the first XAUUSD 1-minute candle after a release. Uses the
 * measured hit rate for this event when there's enough history, otherwise a
 * conservative prior that grows with surprise size. Prints near forecast still get a
 * side (low confidence) from pre-release price action, a tiny surprise, or the change vs previous.
 */
/** Side for a print near forecast, where the surprise alone has no edge. Strongest evidence first. */
function lean(spec: EventSpec, z: number, actual: number, previous: number | null | undefined, ctx?: PreReleaseContext): { sign: 1 | -1; probability: number; reason: string } {
  const goldSign = (usdUp: boolean): 1 | -1 => (usdUp ? -1 : 1);
  if (ctx?.driftAtr != null && Math.abs(ctx.driftAtr) >= 1.5) {
    return { sign: ctx.driftAtr > 0 ? -1 : 1, probability: 0.55, reason: `fade the ${ctx.driftAtr > 0 ? "run-up" : "sell-off"} into the release (${ctx.driftAtr.toFixed(1)} ATR in 30m): no surprise to sustain it` };
  }
  if (z !== 0) {
    const usdUp = (z > 0) === (spec.usdPositiveWhen === "higher");
    return { sign: goldSign(usdUp), probability: 0.53, reason: `slight ${z > 0 ? "beat" : "miss"} vs forecast (${z > 0 ? "+" : ""}${z.toFixed(2)}σ)` };
  }
  if (ctx?.trend === "bullish" || ctx?.trend === "bearish") {
    return { sign: ctx.trend === "bullish" ? 1 : -1, probability: 0.53, reason: `in line, so price likely resumes the ${ctx.trend} 15m trend` };
  }
  if (previous != null && actual !== previous) {
    const usdUp = (actual > previous) === (spec.usdPositiveWhen === "higher");
    return { sign: goldSign(usdUp), probability: 0.51, reason: `in line, but ${actual > previous ? "up" : "down"} from previous ${previous} (USD-${usdUp ? "positive" : "negative"})` };
  }
  return { sign: 1, probability: 0.5, reason: "no surprise and no clear pre-release trend: coin flip, stand aside" };
}

export function callReaction(
  spec: EventSpec,
  actual: number,
  forecast: number,
  stats?: ReactionStats,
  extra: { previous?: number | null; context?: PreReleaseContext } = {},
): NewsCall {
  const z = surpriseZ(spec, actual, forecast, stats?.surpriseStd ?? undefined);
  const sign = impliedGoldSign(spec, z);
  const useHistory = stats !== undefined && stats.samples >= MIN_SAMPLES && stats.hitRate1m !== null;
  if (sign === 0) {
    const l = lean(spec, z, actual, extra.previous, extra.context);
    const direction = l.sign > 0 ? "up" : "down";
    return {
      eventKey: spec.key, direction, side: l.sign > 0 ? "buy" : "sell", confidence: "low", reason: l.reason,
      probability: l.probability, expectedMove1m: null, z, basis: useHistory ? "history" : "prior",
      reversalRisk: stats?.reversalRate ?? null,
      summary: `${spec.name} ${actual} vs ${forecast} forecast (near in line) → ${l.sign > 0 ? "BUY" : "SELL"} lean, ${Math.round(l.probability * 100)}%: ${l.reason}. Low confidence; size down.`,
    };
  }
  const size = Math.min(Math.abs(z), 3);
  const prior = 0.5 + Math.min(0.22, (spec.tier === 1 ? 0.09 : 0.06) * size);
  let probability = prior;
  if (useHistory) {
    // Blend the measured hit rate with the prior by sample size, then scale by surprise size.
    const w = Math.min(1, stats!.samples / 40);
    const measured = stats!.hitRate1m!;
    probability = 0.5 + (w * (measured - 0.5) + (1 - w) * (prior - 0.5)) * Math.min(1.3, 0.6 + size * 0.35);
  }
  probability = Math.max(0.5, Math.min(0.9, probability));
  const expected = stats?.movePerZ != null ? stats.movePerZ * size * sign : null;
  const direction = sign > 0 ? "up" : "down";
  const usd = sign > 0 ? "USD-negative" : "USD-positive";
  return {
    eventKey: spec.key,
    direction,
    side: sign > 0 ? "buy" : "sell",
    confidence: probability >= 0.65 ? "high" : probability >= 0.57 ? "medium" : "low",
    reason: `${z > 0 ? "beat" : "miss"} of ${Math.abs(z).toFixed(1)}σ is ${usd}`,
    probability,
    expectedMove1m: expected,
    z,
    basis: useHistory ? "history" : "prior",
    reversalRisk: stats?.reversalRate ?? null,
    summary:
      `${spec.name} ${actual} vs ${forecast} forecast (${z > 0 ? "+" : ""}${z.toFixed(1)}σ, ${usd}) → ${sign > 0 ? "BUY" : "SELL"} XAUUSD, first minute ${direction.toUpperCase()} ` +
      `${Math.round(probability * 100)}%${useHistory ? ` (from ${stats!.samples} past releases)` : " (prior; not enough history yet)"}` +
      (stats?.reversalRate != null ? `; ${Math.round(stats.reversalRate * 100)}% of past moves reversed within 15m` : ""),
  };
}

export interface Scenario {
  label: string;
  actual: number;
  call: NewsCall;
}

/** Pre-release playbook: what the call would be for a range of prints. */
export function scenarios(
  spec: EventSpec,
  forecast: number,
  stats?: ReactionStats,
  extra: { previous?: number | null; context?: PreReleaseContext } = {},
): Scenario[] {
  const unit = stats?.surpriseStd ?? spec.typicalSurprise;
  const round = (x: number) => Number(x.toPrecision(4));
  return [
    { label: "Big miss", actual: round(forecast - 2 * unit) },
    { label: "Miss", actual: round(forecast - unit) },
    { label: "In line", actual: forecast },
    { label: "Beat", actual: round(forecast + unit) },
    { label: "Big beat", actual: round(forecast + 2 * unit) },
  ].map((s) => ({ ...s, call: callReaction(spec, s.actual, forecast, stats, extra) }));
}
