import Anthropic from "@anthropic-ai/sdk";
import {
  analyzeStructure,
  describeChartForModel,
  type Candle,
  type ChartAnnotations,
  type Timeframe,
  timeframeSeconds,
} from "@orso/core";
import type { QuantModel } from "../config";
import { QUANT_SYSTEM_PROMPT } from "./prompt";
import { DRAW_TOOL_NAME, drawTool, validateDrawInput } from "./tool";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface QuantRequest {
  symbol: string;
  timeframe: Timeframe;
  pricePrecision: number;
  model: QuantModel;
  effort: Effort;
  /** Prior conversation as plain text; the last entry must be the user's new message. */
  messages: { role: "user" | "assistant"; content: string }[];
  /** The bars the trader is looking at (live or replay), ascending. */
  candles: Candle[];
  /** Extra grounding sections (multi-timeframe, volume profile, strategy engine, news). */
  extraContext?: string[];
}

export type QuantEvent =
  | { type: "status"; stage: "analyzing" | "thinking" | "drawing" | "writing" }
  | { type: "text"; delta: string }
  | { type: "drawings"; annotations: ChartAnnotations }
  | { type: "done"; model: string; stopReason: string | null; usage: { input: number; output: number; cacheRead: number } }
  | { type: "error"; code: "refusal" | "max_tokens" | "api" | "invalid"; message: string };

/** The slice of the SDK client the service needs (lets tests inject a fake). */
export interface QuantClient {
  beta: { messages: { stream: Anthropic["beta"]["messages"]["stream"] } };
}

const MAX_TURNS = 4;

export class QuantService {
  constructor(private readonly client: QuantClient = new Anthropic()) {}

  /** Run one analyst turn, emitting events as they happen. Never throws for API errors. */
  async run(req: QuantRequest, emit: (e: QuantEvent) => void, signal?: AbortSignal): Promise<void> {
    const last = req.candles[req.candles.length - 1];
    const question = req.messages[req.messages.length - 1];
    if (!last || !question || question.role !== "user") {
      emit({ type: "error", code: "invalid", message: "Need chart data and a user message." });
      return;
    }

    emit({ type: "status", stage: "analyzing" });
    const structure = analyzeStructure(req.candles, { barSeconds: timeframeSeconds(req.timeframe) });
    const context = [
      describeChartForModel(req.symbol, req.timeframe, req.candles, structure, req.pricePrecision),
      ...(req.extraContext ?? []).filter(Boolean),
    ].join("\n\n");

    const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.slice(0, -1).map((m) => ({
      role: m.role,
      content: m.content,
    }));
    messages.push({
      role: "user",
      content: [
        { type: "text", text: `<chart_context>\n${context}\n</chart_context>` },
        { type: "text", text: question.content },
      ],
    });

    const usage = { input: 0, output: 0, cacheRead: 0 };
    let model: string = req.model;
    let stopReason: string | null = null;

    try {
      for (let turn = 0; turn < MAX_TURNS; turn++) {
        const stream = this.client.beta.messages.stream(
          {
            model: req.model,
            max_tokens: 32000,
            system: QUANT_SYSTEM_PROMPT,
            cache_control: { type: "ephemeral" },
            thinking: { type: "adaptive" },
            output_config: { effort: req.effort },
            tools: [drawTool],
            messages,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { signal },
        );

        for await (const event of stream) {
          if (event.type === "content_block_start") {
            const kind = event.content_block.type;
            if (kind === "thinking") emit({ type: "status", stage: "thinking" });
            else if (kind === "tool_use") emit({ type: "status", stage: "drawing" });
            else if (kind === "text") emit({ type: "status", stage: "writing" });
          } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            emit({ type: "text", delta: event.delta.text });
          }
        }

        const message = await stream.finalMessage();
        model = message.model;
        stopReason = message.stop_reason;
        usage.input += message.usage.input_tokens;
        usage.output += message.usage.output_tokens;
        usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;

        if (message.stop_reason === "refusal") {
          emit({
            type: "error",
            code: "refusal",
            message: message.stop_details?.explanation ?? "The model declined this request.",
          });
          return;
        }
        if (message.stop_reason === "max_tokens") {
          emit({ type: "error", code: "max_tokens", message: "The response was cut off. Try a narrower question." });
          return;
        }
        if (message.stop_reason !== "tool_use") break;

        // Keep the full assistant content (including thinking blocks) so the next turn continues cleanly.
        messages.push({ role: "assistant", content: message.content });
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const block of message.content) {
          if (block.type !== "tool_use") continue;
          if (block.name !== DRAW_TOOL_NAME) {
            results.push({ type: "tool_result", tool_use_id: block.id, is_error: true, content: `Unknown tool ${block.name}` });
            continue;
          }
          const result = validateDrawInput(block.input, last.time);
          if (result.ok) {
            emit({ type: "drawings", annotations: result.annotations });
            const a = result.annotations;
            const count = a.levels.length + a.zones.length + a.markers.length + a.paths.length;
            results.push({
              type: "tool_result",
              tool_use_id: block.id,
              content: `Drawn ${count} objects${a.trade_plan ? " and the trade plan" : ""}. Now give the trader your brief read.`,
            });
          } else {
            results.push({ type: "tool_result", tool_use_id: block.id, is_error: true, content: result.error });
          }
        }
        messages.push({ role: "user", content: results });
      }
      emit({ type: "done", model, stopReason, usage });
    } catch (err) {
      if (signal?.aborted) return;
      emit({ type: "error", code: "api", message: describeApiError(err) });
    }
  }
}

function describeApiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "The server's Anthropic credentials are invalid.";
  if (err instanceof Anthropic.RateLimitError) return "Quant is busy right now. Try again in a moment.";
  if (err instanceof Anthropic.BadRequestError) return `Request rejected: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Analysis service error (${err.status ?? "network"}).`;
  return "Unexpected error while analyzing the chart.";
}
