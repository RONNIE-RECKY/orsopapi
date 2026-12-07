import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { MarketDataHub } from "../src/providers/hub";
import { SimulatedProvider } from "../src/providers/simulated";
import { QuantService, type QuantClient, type QuantEvent } from "../src/quant/service";

const NOW = Date.UTC(2026, 11, 4, 15, 0) / 1000;

/** Scripted stand-in for client.beta.messages.stream: one entry per API call. */
function fakeClient(script: Array<{ content: any[]; stop_reason: string; stop_details?: any }>) {
  const calls: any[] = [];
  const client = {
    beta: {
      messages: {
        stream(params: any) {
          calls.push(structuredClone(params));
          const step = script[calls.length - 1];
          if (!step) throw new Error("unexpected extra call");
          const events = step.content.flatMap((block: any, index: number) => {
            const evs: any[] = [{ type: "content_block_start", index, content_block: block }];
            if (block.type === "text") evs.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } });
            return evs;
          });
          return {
            async *[Symbol.asyncIterator]() {
              yield* events;
            },
            finalMessage: async () => ({
              model: params.model,
              content: step.content,
              stop_reason: step.stop_reason,
              stop_details: step.stop_details ?? null,
              usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 80 },
            }),
          };
        },
      },
    },
  } as unknown as QuantClient;
  return { client, calls };
}

const goodDrawing = (lastTime: number) => ({
  title: "Short idea (15m)",
  bias: "bearish",
  levels: [{ price: 3650, label: "Buyside Liquidity", kind: "buyside_liquidity", from_time: null }],
  zones: [{ top: 3641, bottom: 3636, from_time: lastTime - 3600, to_time: null, label: "Lower-high supply", kind: "supply" }],
  markers: [{ time: lastTime - 900, price: 3630, label: "BOS", kind: "bos" }],
  paths: [{ points: [{ time: lastTime, price: 3638 }, { time: lastTime + 3600, price: 3625 }], label: "Scenario", kind: "bearish_scenario" }],
  trade_plan: {
    direction: "short", entry: 3637, stop: 3646.5,
    targets: [{ price: 3625.1, label: "T1 (SSL)" }], invalidation: "15m close above 3,646.25", steps: ["Wait for retest"],
  },
});

describe("API", () => {
  let app: FastifyInstance;
  const sim = new SimulatedProvider(() => NOW);

  beforeAll(async () => {
    const config = loadConfig({ MARKET_DATA: "simulated", LOG_LEVEL: "silent", API_TOKEN: "secret" });
    app = await buildApp({ config, hub: new MarketDataHub(config, sim) });
  });
  afterAll(() => app.close());

  const auth = { authorization: "Bearer secret" };

  it("health is public, everything else needs the token", async () => {
    expect((await app.inject("/api/health")).statusCode).toBe(200);
    expect((await app.inject("/api/symbols")).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/symbols", headers: { authorization: "Bearer nope" } })).statusCode).toBe(401);
  });

  it("lists symbols", async () => {
    const res = await app.inject({ url: "/api/symbols", headers: auth });
    const syms = res.json().symbols as { symbol: string; provider: string }[];
    expect(syms.map((s) => s.symbol)).toContain("XAUUSD");
    expect(syms.every((s) => s.provider === "simulated")).toBe(true);
  });

  it("serves consistent candles across timeframes", async () => {
    const one = (await app.inject({ url: "/api/candles?symbol=xauusd&timeframe=1m&limit=1500", headers: auth })).json();
    const fifteen = (await app.inject({ url: "/api/candles?symbol=XAUUSD&timeframe=15m&limit=100", headers: auth })).json();
    expect(fifteen.candles).toHaveLength(100);
    const lastBar = fifteen.candles.at(-1);
    expect(lastBar.time % 900).toBe(0);
    expect(lastBar.close).toBe(one.candles.at(-1).close);
  });

  it("validates input", async () => {
    expect((await app.inject({ url: "/api/candles?symbol=XAUUSD&timeframe=2m", headers: auth })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/candles?symbol=NOPE&timeframe=1m", headers: auth })).statusCode).toBe(404);
    const bad = await app.inject({ method: "POST", url: "/api/quant/chat", headers: auth, payload: { symbol: "XAUUSD" } });
    expect(bad.statusCode).toBe(400);
  });
});

describe("QuantService", () => {
  const sim = new SimulatedProvider(() => NOW);
  const entry = { symbol: "XAUUSD", name: "Gold", assetClass: "commodity" as const, pricePrecision: 2, provider: "twelvedata", providerSymbol: "XAU/USD", sim: { basePrice: 3640, annualVol: 0.16 } };

  async function run(client: QuantClient) {
    const candles = await sim.history(entry, "15m", 300);
    const events: QuantEvent[] = [];
    await new QuantService(client).run(
      {
        symbol: "XAUUSD", timeframe: "15m", pricePrecision: 2, model: "claude-opus-5-5", effort: "high",
        messages: [{ role: "user", content: "Analyze my chart and draw a trade idea" }], candles,
      },
      (e) => events.push(e),
    );
    return { events, last: candles.at(-1)!.time };
  }

  it("streams text, validates drawings, and loops back the tool result", async () => {
    const candles = await sim.history(entry, "15m", 300);
    const last = candles.at(-1)!.time;
    const { client, calls } = fakeClient([
      { content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "t1", name: "draw_on_chart", input: goodDrawing(last) }], stop_reason: "tool_use" },
      { content: [{ type: "text", text: "Bearish below 3,646 supply." }], stop_reason: "end_turn" },
    ]);
    const { events } = await run(client);

    const drawings = events.filter((e) => e.type === "drawings");
    expect(drawings).toHaveLength(1);
    expect(events.filter((e) => e.type === "text").map((e: any) => e.delta).join("")).toBe("Bearish below 3,646 supply.");
    expect(events.at(-1)).toMatchObject({ type: "done", usage: { input: 200, output: 100, cacheRead: 160 } });

    // First call: grounded context, strict tool, cached system prompt, fallbacks.
    const first = calls[0];
    expect(first.messages[0].content[0].text).toContain("SYMBOL XAUUSD | TIMEFRAME 15m");
    expect(first.tools[0]).toMatchObject({ name: "draw_on_chart", strict: true, eager_input_streaming: true });
    expect(first.tools[0].input_schema.additionalProperties).toBe(false);
    expect(first.cache_control).toEqual({ type: "ephemeral" });
    expect(first.fallbacks).toBe("default");
    // Second call echoes the full assistant turn (thinking included) and the tool result.
    const second = calls[1];
    expect(second.messages[1].content[0].type).toBe("thinking");
    expect(second.messages[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
    expect(second.messages[2].content[0].is_error).toBeUndefined();
  });

  it("returns validation errors to the model instead of drawing bad plans", async () => {
    const candles = await sim.history(entry, "15m", 300);
    const last = candles.at(-1)!.time;
    const bad = goodDrawing(last);
    bad.trade_plan.stop = 3600; // wrong side for a short
    const { client, calls } = fakeClient([
      { content: [{ type: "tool_use", id: "t1", name: "draw_on_chart", input: bad }], stop_reason: "tool_use" },
      { content: [{ type: "tool_use", id: "t2", name: "draw_on_chart", input: goodDrawing(last) }], stop_reason: "tool_use" },
      { content: [{ type: "text", text: "Done." }], stop_reason: "end_turn" },
    ]);
    const { events } = await run(client);
    expect(calls[1].messages[2].content[0]).toMatchObject({ is_error: true });
    expect(calls[1].messages[2].content[0].content).toMatch(/wrong side/);
    expect(events.filter((e) => e.type === "drawings")).toHaveLength(1);
  });

  it("reports refusals", async () => {
    const { client } = fakeClient([
      { content: [], stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: "Declined." } },
    ]);
    const { events } = await run(client);
    expect(events.at(-1)).toEqual({ type: "error", code: "refusal", message: "Declined." });
  });
});
