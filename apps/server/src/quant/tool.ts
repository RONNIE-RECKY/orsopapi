import type Anthropic from "@anthropic-ai/sdk";
import { ChartAnnotations, validatePlan, type ChartAnnotations as Annotations } from "@orso/core";
import { z } from "zod";

export const DRAW_TOOL_NAME = "draw_on_chart";

const inputSchema = z.toJSONSchema(ChartAnnotations, { target: "draft-2020-12" }) as Record<string, unknown>;
delete inputSchema.$schema;

export const drawTool: Anthropic.Beta.BetaTool = {
  name: DRAW_TOOL_NAME,
  description:
    "Draw an analysis on the trader's chart: horizontal levels (liquidity, session highs/lows, entries, stops, targets), " +
    "rectangular zones (fair value gaps, supply/demand, order blocks, target and risk boxes), point markers (BOS, CHoCH, sweeps), " +
    "paths (projected scenarios, trendlines) and an optional trade plan. Replaces any drawings from a previous call in this conversation turn. " +
    "Call it once per analysis with the complete set of objects.",
  input_schema: inputSchema as Anthropic.Beta.BetaTool.InputSchema,
  strict: true,
  eager_input_streaming: true,
};

export type DrawResult =
  | { ok: true; annotations: Annotations; warnings: string[] }
  | { ok: false; error: string };

/**
 * Validate a draw_on_chart input. Streaming tool inputs are not guaranteed to be
 * complete or schema-valid, so every call is checked before it reaches the client.
 */
export function validateDrawInput(input: unknown, lastBarTime: number): DrawResult {
  const parsed = ChartAnnotations.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: `Invalid drawing input: ${z.prettifyError(parsed.error)}` };
  }
  const a = parsed.data;
  const problems: string[] = [];
  for (const z of a.zones) {
    if (!(z.top > z.bottom)) problems.push(`zone "${z.label}" has top ${z.top} <= bottom ${z.bottom}`);
  }
  for (const m of a.markers) {
    if (m.time > lastBarTime) problems.push(`marker "${m.label}" is after the last bar (${m.time} > ${lastBarTime})`);
  }
  for (const p of a.paths) {
    if (p.points.length < 2) problems.push(`path "${p.label}" needs at least 2 points`);
  }
  if (a.trade_plan) problems.push(...validatePlan(a.trade_plan));
  if (problems.length) {
    return { ok: false, error: `Fix these problems and call ${DRAW_TOOL_NAME} again:\n- ${problems.join("\n- ")}` };
  }
  return { ok: true, annotations: a, warnings: [] };
}
