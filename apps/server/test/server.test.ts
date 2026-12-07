import { createHmac } from "node:crypto";
import type { EconomicEvent } from "@orso/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { Billing } from "../src/auth/billing";
import { UserStore } from "../src/auth/users";
import { openDb, type Db } from "../src/db";
import type { CalendarProvider } from "../src/news/calendar";
import { NewsService, type NewsItem } from "../src/news/service";
import { MarketDataHub } from "../src/providers/hub";
import { SimulatedProvider } from "../src/providers/simulated";
import { QuantService, type QuantClient, type QuantEvent } from "../src/quant/service";

const NOW = Date.UTC(2026, 11, 4, 15, 0) / 1000;
const XAU = { symbol: "XAUUSD", name: "Gold", assetClass: "commodity" as const, pricePrecision: 2, provider: "twelvedata", providerSymbol: "XAU/USD", sim: { basePrice: 3640, annualVol: 0.16 } };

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
  let db: Db;
  const sim = new SimulatedProvider(() => NOW);
  const calendar: CalendarProvider = { id: "test", hasActuals: true, events: async () => [] };

  beforeAll(async () => {
    const config = loadConfig({ MARKET_DATA: "simulated", LOG_LEVEL: "silent", DATABASE_PATH: ":memory:", ADMIN_TOKEN: "admin-secret" });
    db = openDb(":memory:");
    app = await buildApp({ config, hub: new MarketDataHub(config, sim), db, calendar, startNews: false });
  });
  afterAll(() => app.close());

  async function signUp(email: string) {
    const res = await app.inject({ method: "POST", url: "/api/auth/register", payload: { email, password: "correct horse", name: "T" } });
    expect(res.statusCode).toBe(200);
    return { authorization: `Bearer ${res.json().token}` };
  }

  it("health and plans are public, everything else needs a session", async () => {
    expect((await app.inject("/api/health")).statusCode).toBe(200);
    const plans = (await app.inject("/api/plans")).json();
    expect(plans.plans.map((p: any) => p.id)).toEqual(["free", "pro", "elite"]);
    expect((await app.inject("/api/symbols")).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/symbols", headers: { authorization: "Bearer nope" } })).statusCode).toBe(401);
  });

  it("registers, logs in, rejects bad passwords and duplicates, logs out", async () => {
    const auth = await signUp("Trader@Example.com");
    const me = (await app.inject({ url: "/api/me", headers: auth })).json();
    expect(me.user).toMatchObject({ email: "trader@example.com", plan: "free" });
    expect(me.usage).toEqual({ quantToday: 0, quantLimit: 5 });

    const dup = await app.inject({ method: "POST", url: "/api/auth/register", payload: { email: "trader@example.com", password: "another pass" } });
    expect(dup.statusCode).toBe(409);
    const wrong = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "trader@example.com", password: "wrong password" } });
    expect(wrong.statusCode).toBe(401);
    const ok = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "TRADER@example.com", password: "correct horse" } });
    expect(ok.statusCode).toBe(200);

    await app.inject({ method: "POST", url: "/api/auth/logout", headers: auth });
    expect((await app.inject({ url: "/api/me", headers: auth })).statusCode).toBe(401);
  });

  it("lists symbols and serves consistent candles across timeframes", async () => {
    const auth = await signUp("data@example.com");
    const syms = (await app.inject({ url: "/api/symbols", headers: auth })).json().symbols as { symbol: string; provider: string }[];
    expect(syms.map((s) => s.symbol)).toContain("XAUUSD");
    const one = (await app.inject({ url: "/api/candles?symbol=xauusd&timeframe=1m&limit=1500", headers: auth })).json();
    const fifteen = (await app.inject({ url: "/api/candles?symbol=XAUUSD&timeframe=15m&limit=100", headers: auth })).json();
    expect(fifteen.candles).toHaveLength(100);
    expect(fifteen.candles.at(-1).time % 900).toBe(0);
    expect(fifteen.candles.at(-1).close).toBe(one.candles.at(-1).close);
    expect((await app.inject({ url: "/api/candles?symbol=XAUUSD&timeframe=2m", headers: auth })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/candles?symbol=NOPE&timeframe=1m", headers: auth })).statusCode).toBe(404);
  });

  it("gates packages: signals and premium models need an upgrade", async () => {
    const auth = await signUp("free@example.com");
    const sig = await app.inject({ url: "/api/signals?symbol=XAUUSD&timeframe=15m", headers: auth });
    expect(sig.statusCode).toBe(402);
    expect(sig.json()).toMatchObject({ upgrade: true, requiredPlan: "pro" });
    const models = (await app.inject({ url: "/api/quant/models", headers: auth })).json();
    expect(models.models.find((m: any) => m.id === "claude-opus-5-5").allowed).toBe(false);
    const quant = await app.inject({
      method: "POST", url: "/api/quant/chat", headers: auth,
      payload: { symbol: "XAUUSD", timeframe: "15m", model: "claude-opus-5-5", messages: [{ role: "user", content: "hi" }], candles: await sim.history(XAU, "15m", 50) },
    });
    expect(quant.statusCode).toBe(402);

    // Admin upgrade unlocks signals with measured stats.
    expect((await app.inject({ method: "POST", url: "/api/admin/users/plan", headers: auth, payload: { email: "free@example.com", plan: "pro" } })).statusCode).toBe(401);
    const up = await app.inject({ method: "POST", url: "/api/admin/users/plan", headers: { authorization: "Bearer admin-secret" }, payload: { email: "free@example.com", plan: "pro" } });
    expect(up.statusCode).toBe(200);
    const pro = await app.inject({ url: "/api/signals?symbol=XAUUSD&timeframe=15m", headers: auth });
    expect(pro.statusCode).toBe(200);
    expect(pro.json().backtest.overall).toHaveProperty("winRate");
    expect((await app.inject({ url: "/api/backtest?symbol=XAUUSD&timeframe=15m", headers: auth })).statusCode).toBe(402);
  }, 30_000);

  it("enforces the daily Quant quota", async () => {
    const auth = await signUp("quota@example.com");
    const row = db.prepare("SELECT id FROM users WHERE email = ?").get("quota@example.com") as { id: string };
    db.prepare("INSERT INTO usage (user_id, day, quant_requests) VALUES (?, ?, 5)").run(row.id, new Date().toISOString().slice(0, 10));
    const res = await app.inject({
      method: "POST", url: "/api/quant/chat", headers: auth,
      payload: { symbol: "XAUUSD", timeframe: "15m", model: "claude-haiku-5-5", messages: [{ role: "user", content: "hi" }], candles: await sim.history(XAU, "15m", 50) },
    });
    expect(res.statusCode).toBe(429);
  });

  it("verifies Stripe webhook signatures", async () => {
    const res = await app.inject({ method: "POST", url: "/api/billing/webhook", headers: { "stripe-signature": "t=1,v1=00" }, payload: { type: "x" } });
    expect(res.statusCode).toBe(400);
    const config = loadConfig({ STRIPE_SECRET_KEY: "sk", STRIPE_WEBHOOK_SECRET: "whsec_test" });
    const billing = new Billing(config, new UserStore(openDb(":memory:")));
    const payload = JSON.stringify({ type: "checkout.session.completed" });
    const t = 1_800_000_000;
    const sig = createHmac("sha256", "whsec_test").update(`${t}.${payload}`).digest("hex");
    expect(billing.verify(payload, `t=${t},v1=${sig}`, t + 10)).toBe(true);
    expect(billing.verify(payload, `t=${t},v1=${sig}`, t + 1000)).toBe(false);
    expect(billing.verify(payload + " ", `t=${t},v1=${sig}`, t + 10)).toBe(false);
  });
});

describe("NewsService", () => {
  it("issues the XAUUSD first-minute call the moment an actual is released", async () => {
    const release = Math.floor(NOW / 60) * 60;
    let now = (release - 30) * 1000;
    const event: EconomicEvent = {
      id: "cpi:" + release, time: release, currency: "USD", title: "CPI m/m", impact: "high",
      forecast: 0.3, previous: 0.2, actual: null,
    };
    const calendar: CalendarProvider = { id: "test", hasActuals: true, events: async () => [{ ...event }] };
    const config = loadConfig({ MARKET_DATA: "simulated", LOG_LEVEL: "silent" });
    const svc = new NewsService(openDb(":memory:"), calendar, new MarketDataHub(config, new SimulatedProvider(() => NOW)), () => now);
    const released: NewsItem[] = [];
    svc.onRelease((i) => released.push(i));

    await svc.refresh();
    expect(released).toHaveLength(0);
    const before = svc.list(release - 3600, release + 3600)[0]!;
    expect(before.scenarios?.map((s) => s.label)).toHaveLength(5);

    // Hot print: USD-positive, so gold should be called down.
    event.actual = 0.6;
    now = (release + 1) * 1000;
    await svc.tick();
    expect(released).toHaveLength(1);
    expect(released[0]!.call).toMatchObject({ direction: "down", basis: "prior" });
    expect(released[0]!.releasedAtMs).toBe(now);
    await svc.tick();
    expect(released).toHaveLength(1); // only broadcast once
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
