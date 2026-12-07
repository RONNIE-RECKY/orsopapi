import { z } from "zod";

/**
 * Schema for chart annotations produced by the AI analyst. Every field is required
 * (nullable where optional) so it can be used as a strict tool schema, and the
 * same schema validates the tool input on the server and the payload on the client.
 */
export const LevelKind = z.enum([
  "buyside_liquidity",
  "sellside_liquidity",
  "session_high",
  "session_low",
  "support",
  "resistance",
  "open",
  "entry",
  "stop",
  "target",
  "poc",
  "value_area_high",
  "value_area_low",
  "other",
]);

export const ZoneKind = z.enum([
  "bullish_fvg",
  "bearish_fvg",
  "supply",
  "demand",
  "bullish_order_block",
  "bearish_order_block",
  "target",
  "risk",
  "other",
]);

export const MarkerKind = z.enum(["bos", "choch", "sweep", "swing_high", "swing_low", "note"]);
export const PathKind = z.enum(["bullish_scenario", "bearish_scenario", "trendline"]);

export const DrawingLevel = z.strictObject({
  price: z.number().describe("Price of the horizontal level."),
  label: z.string().describe("Short label shown on the chart, e.g. 'London High (3,647.00)'."),
  kind: LevelKind,
  from_time: z.number().nullable().describe("Unix seconds where the line starts; null = full width."),
});

export const DrawingZone = z.strictObject({
  top: z.number(),
  bottom: z.number(),
  from_time: z.number().describe("Unix seconds of the left edge (a bar time from the data)."),
  to_time: z.number().nullable().describe("Unix seconds of the right edge; null = extend to the right."),
  label: z.string(),
  kind: ZoneKind,
});

export const DrawingMarker = z.strictObject({
  time: z.number().describe("Unix seconds of the bar the marker belongs to."),
  price: z.number(),
  label: z.string(),
  kind: MarkerKind,
});

export const DrawingPath = z.strictObject({
  points: z
    .array(z.strictObject({ time: z.number(), price: z.number() }))
    .describe("2+ points. Times after the last bar are allowed for projected scenarios."),
  label: z.string(),
  kind: PathKind,
});

export const TradePlan = z.strictObject({
  direction: z.enum(["long", "short"]),
  entry: z.number(),
  stop: z.number(),
  targets: z.array(z.strictObject({ price: z.number(), label: z.string() })),
  invalidation: z.string().describe("Plain condition that invalidates the idea."),
  steps: z.array(z.string()).describe("Ordered, concise execution steps."),
});

export const ChartAnnotations = z.strictObject({
  title: z.string().describe("Headline for this analysis, e.g. 'Short idea (15m)'."),
  bias: z.enum(["bullish", "bearish", "neutral"]),
  levels: z.array(DrawingLevel),
  zones: z.array(DrawingZone),
  markers: z.array(DrawingMarker),
  paths: z.array(DrawingPath),
  trade_plan: TradePlan.nullable(),
});

export type LevelKind = z.infer<typeof LevelKind>;
export type ZoneKind = z.infer<typeof ZoneKind>;
export type MarkerKind = z.infer<typeof MarkerKind>;
export type PathKind = z.infer<typeof PathKind>;
export type DrawingLevel = z.infer<typeof DrawingLevel>;
export type DrawingZone = z.infer<typeof DrawingZone>;
export type DrawingMarker = z.infer<typeof DrawingMarker>;
export type DrawingPath = z.infer<typeof DrawingPath>;
export type TradePlan = z.infer<typeof TradePlan>;
export type ChartAnnotations = z.infer<typeof ChartAnnotations>;

/** Risk/reward of a plan to its first target. */
export function riskReward(plan: TradePlan): number | null {
  const risk = Math.abs(plan.entry - plan.stop);
  const t = plan.targets[0];
  if (!t || risk === 0) return null;
  return Math.abs(t.price - plan.entry) / risk;
}

/**
 * Sanity-check a plan: stop and targets must sit on the correct sides of entry.
 * Returns a list of human-readable problems (empty when consistent).
 */
export function validatePlan(plan: TradePlan): string[] {
  const issues: string[] = [];
  const long = plan.direction === "long";
  if (long ? plan.stop >= plan.entry : plan.stop <= plan.entry) {
    issues.push(`stop ${plan.stop} is on the wrong side of entry ${plan.entry} for a ${plan.direction}`);
  }
  for (const t of plan.targets) {
    if (long ? t.price <= plan.entry : t.price >= plan.entry) {
      issues.push(`target ${t.price} is on the wrong side of entry ${plan.entry} for a ${plan.direction}`);
    }
  }
  if (plan.targets.length === 0) issues.push("plan has no targets");
  return issues;
}
