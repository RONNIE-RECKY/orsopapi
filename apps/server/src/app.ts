import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { TIMEFRAMES, type Tick } from "@orso/core";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { timingSafeEqual } from "node:crypto";
import type { WebSocket } from "ws";
import { z } from "zod";
import { Billing } from "./auth/billing";
import { PLANS, planFor, type Plan, type PlanId } from "./auth/plans";
import { AuthError, UserStore, type User } from "./auth/users";
import { QUANT_MODELS, type Config } from "./config";
import { openDb, type Db } from "./db";
import { FmpCalendar, ForexFactoryCalendar, SimulatedCalendar, type CalendarProvider } from "./news/calendar";
import { NewsService, type NewsItem } from "./news/service";
import { MarketDataHub, UnknownSymbolError } from "./providers/hub";
import { ContextBuilder } from "./quant/context";
import { QuantService, type QuantEvent } from "./quant/service";
import { findSymbol } from "./symbols";

export interface AppDeps {
  config: Config;
  hub?: MarketDataHub;
  quant?: QuantService;
  db?: Db;
  calendar?: CalendarProvider;
  /** Start background news polling (default true; tests drive it manually). */
  startNews?: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    user?: User;
    plan?: Plan;
    rawBody?: string;
  }
}

const MODEL_NAMES: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-fable-5-2": "Claude Fable 5.2",
};

const CandleSchema = z.object({
  time: z.number().int().positive(),
  open: z.number().finite(),
  high: z.number().finite(),
  low: z.number().finite(),
  close: z.number().finite(),
  volume: z.number().finite().nonnegative(),
});

const QuantBody = z.object({
  symbol: z.string().min(1).max(20),
  timeframe: z.enum(TIMEFRAMES),
  model: z.enum(QUANT_MODELS).optional(),
  /** "replay" means the bars are historical: no live multi-timeframe or news context. */
  mode: z.enum(["live", "replay"]).default("live"),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8000) }))
    .min(1)
    .max(40),
  candles: z.array(CandleSchema).min(20).max(1000),
});

const Credentials = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8, "Password must be at least 8 characters.").max(200),
  name: z.string().max(60).optional(),
});

const SymbolTf = z.object({ symbol: z.string().min(1), timeframe: z.enum(TIMEFRAMES) });
const CandlesQuery = SymbolTf.extend({ limit: z.coerce.number().int().min(10).max(1500).default(500) });
const StreamMessage = z.object({ op: z.enum(["subscribe", "unsubscribe"]), symbols: z.array(z.string()).max(50) });

const PUBLIC = new Set(["/api/health", "/api/plans", "/api/auth/register", "/api/auth/login", "/api/billing/webhook"]);

function bearer(req: FastifyRequest): string | undefined {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) return h.slice(7);
  // WebSocket upgrades from browsers can't set headers.
  return new URL(req.url, "http://x").searchParams.get("token") ?? undefined;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function upgradeRequired(reply: FastifyReply, feature: string, requiredPlan: PlanId) {
  return reply.code(402).send({ error: `${feature} is available on the ${PLANS[requiredPlan].name} plan.`, upgrade: true, requiredPlan });
}

/** Strip plan-gated fields from a news item. */
function newsForPlan(item: NewsItem, plan: Plan): NewsItem {
  return {
    ...item,
    call: plan.newsCalls ? item.call : null,
    scenarios: plan.newsScenarios ? item.scenarios : null,
    stats: plan.newsScenarios ? item.stats : null,
  };
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const db = deps.db ?? openDb(config.DATABASE_PATH);
  const users = new UserStore(db);
  const billing = new Billing(config, users);
  const hub = deps.hub ?? new MarketDataHub(config);
  const quant = deps.quant ?? new QuantService();
  const newsMode = config.NEWS_DATA ?? config.MARKET_DATA;
  const calendar =
    deps.calendar ??
    (newsMode === "simulated" ? new SimulatedCalendar() : config.FMP_API_KEY ? new FmpCalendar(config.FMP_API_KEY) : new ForexFactoryCalendar());
  const news = new NewsService(db, calendar, hub);
  const context = new ContextBuilder(hub, news);

  const app = Fastify({ logger: { level: config.LOG_LEVEL }, bodyLimit: 2 * 1024 * 1024, trustProxy: true });

  // Keep the raw JSON body: Stripe signatures are computed over the exact bytes.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    req.rawBody = body as string;
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch (err) {
      (err as { statusCode?: number }).statusCode = 400;
      done(err as Error, undefined);
    }
  });

  await app.register(cors, {
    origin: config.CORS_ORIGINS === "*" ? true : config.CORS_ORIGINS.split(",").map((s) => s.trim()),
  });
  await app.register(rateLimit, { global: true, max: 600, timeWindow: "1 minute" });
  await app.register(websocket);

  app.addHook("onRequest", async (req, reply) => {
    const path = req.url.split("?")[0]!;
    if (!path.startsWith("/api/") || PUBLIC.has(path)) return;
    if (path.startsWith("/api/admin/")) {
      if (!config.ADMIN_TOKEN || !safeEqual(config.ADMIN_TOKEN, bearer(req) ?? "")) return reply.code(401).send({ error: "unauthorized" });
      return;
    }
    const user = users.userForToken(bearer(req));
    if (!user) return reply.code(401).send({ error: "Please sign in." });
    req.user = user;
    req.plan = planFor(user.plan);
  });

  // ---- live fan-out: ticks per subscription, news releases to everyone ----
  const sockets = new Map<WebSocket, Plan>();
  news.onRelease((item) => {
    for (const [socket, plan] of sockets) {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "news", item: newsForPlan(item, plan) }));
    }
  });
  if (deps.startNews !== false) news.start();

  app.addHook("onClose", async () => {
    news.stop();
    hub.close();
    if (!deps.db) db.close();
  });

  app.get("/api/health", async () => ({ ok: true, marketData: config.MARKET_DATA, news: calendar.id }));

  // ---- accounts ----
  const session = (user: User) => ({
    token: users.createSession(user.id),
    user: { id: user.id, email: user.email, name: user.name, plan: user.plan },
  });

  app.post("/api/auth/register", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = Credentials.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.issues[0]?.message ?? "invalid input" });
    try {
      const user = await users.register(body.data.email, body.data.password, body.data.name ?? "");
      return session(user);
    } catch (e) {
      if (e instanceof AuthError) return reply.code(e.status).send({ error: e.message });
      throw e;
    }
  });

  app.post("/api/auth/login", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = Credentials.omit({ name: true }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Enter your email and password." });
    try {
      return session(await users.login(body.data.email, body.data.password));
    } catch (e) {
      if (e instanceof AuthError) return reply.code(e.status).send({ error: e.message });
      throw e;
    }
  });

  app.post("/api/auth/logout", async (req) => {
    const t = bearer(req);
    if (t) users.revokeSession(t);
    return { ok: true };
  });

  app.get("/api/me", async (req) => ({
    user: { id: req.user!.id, email: req.user!.email, name: req.user!.name, plan: req.user!.plan },
    plan: req.plan,
    usage: { quantToday: users.quantUsedToday(req.user!.id), quantLimit: req.plan!.quantPerDay },
  }));

  app.patch("/api/me", async (req, reply) => {
    const body = z.object({ name: z.string().max(60) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "invalid name" });
    users.updateName(req.user!.id, body.data.name);
    return { ok: true };
  });

  // ---- packages & billing ----
  app.get("/api/plans", async () => ({ plans: Object.values(PLANS), billingEnabled: billing.enabled }));

  app.post("/api/billing/checkout", async (req, reply) => {
    const body = z.object({ plan: z.enum(["pro", "elite"]) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "choose pro or elite" });
    if (!billing.enabled) return reply.code(503).send({ error: "Payments aren't set up on this server yet." });
    try {
      return { url: await billing.checkoutUrl(req.user!, body.data.plan) };
    } catch (err) {
      req.log.error({ err }, "checkout failed");
      return reply.code(502).send({ error: "Couldn't start checkout. Try again." });
    }
  });

  app.post("/api/billing/webhook", async (req, reply) => {
    if (!billing.verify(req.rawBody ?? "", req.headers["stripe-signature"] as string | undefined)) {
      return reply.code(400).send({ error: "bad signature" });
    }
    const result = billing.handle(req.body as Parameters<Billing["handle"]>[0]);
    req.log.info({ result }, "stripe webhook");
    return { received: true };
  });

  app.post("/api/admin/users/plan", async (req, reply) => {
    const body = z.object({ email: z.string().email(), plan: z.enum(["free", "pro", "elite"]) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "email and plan required" });
    const row = db.prepare("SELECT id FROM users WHERE email = ?").get(body.data.email.toLowerCase()) as { id: string } | undefined;
    if (!row) return reply.code(404).send({ error: "no such user" });
    users.setPlan(row.id, body.data.plan);
    return { ok: true };
  });

  app.post("/api/admin/news/backfill", async (req, reply) => {
    const body = z.object({ from: z.number().int(), to: z.number().int() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "from/to (unix seconds) required" });
    return news.backfill(body.data.from, body.data.to);
  });

  // ---- market data ----
  app.get("/api/symbols", async () => ({ symbols: hub.symbols() }));

  app.get("/api/candles", async (req, reply) => {
    const q = CandlesQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: z.prettifyError(q.error) });
    try {
      const candles = await hub.history(q.data.symbol, q.data.timeframe, q.data.limit);
      return { symbol: q.data.symbol.toUpperCase(), timeframe: q.data.timeframe, candles, serverTime: Date.now() };
    } catch (err) {
      if (err instanceof UnknownSymbolError) return reply.code(404).send({ error: err.message });
      req.log.error({ err }, "history failed");
      return reply.code(502).send({ error: "market data provider unavailable" });
    }
  });

  app.get("/api/stream", { websocket: true }, (socket, req) => {
    sockets.set(socket, req.plan!);
    const subs = new Map<string, () => void>();
    const send = (t: Tick) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "tick", ...t, sent: Date.now() }));
    };
    socket.on("message", (raw: Buffer) => {
      let msg: z.infer<typeof StreamMessage>;
      try {
        msg = StreamMessage.parse(JSON.parse(raw.toString()));
      } catch {
        socket.send(JSON.stringify({ type: "error", message: "bad message" }));
        return;
      }
      for (const s of msg.symbols) {
        const sym = s.toUpperCase();
        if (msg.op === "subscribe" && !subs.has(sym) && findSymbol(sym)) subs.set(sym, hub.subscribe(sym, send));
        else if (msg.op === "unsubscribe") {
          subs.get(sym)?.();
          subs.delete(sym);
        }
      }
    });
    socket.on("close", () => {
      sockets.delete(socket);
      for (const off of subs.values()) off();
    });
  });

  // ---- news ----
  app.get("/api/news", async (req) => {
    const q = z.object({ days: z.coerce.number().min(1).max(14).default(7), impact: z.enum(["high", "medium", "low"]).default("medium") }).parse(req.query);
    const now = Math.floor(Date.now() / 1000);
    const items = news.list(now - q.days * 86400, now + 7 * 86400, q.impact).map((i) => newsForPlan(i, req.plan!));
    return { items, serverTime: Date.now(), features: { calls: req.plan!.newsCalls, scenarios: req.plan!.newsScenarios } };
  });

  // ---- strategy signals & backtests ----
  app.get("/api/signals", async (req, reply) => {
    if (!req.plan!.signals) return upgradeRequired(reply, "Strategy signals", "pro");
    const q = SymbolTf.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: z.prettifyError(q.error) });
    try {
      const candles = await hub.history(q.data.symbol, q.data.timeframe, 400);
      return await context.signals(q.data.symbol.toUpperCase(), q.data.timeframe, candles);
    } catch (err) {
      if (err instanceof UnknownSymbolError) return reply.code(404).send({ error: err.message });
      throw err;
    }
  });

  app.get("/api/backtest", async (req, reply) => {
    if (req.plan!.id !== "elite") return upgradeRequired(reply, "On-demand backtests", "elite");
    const q = SymbolTf.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: z.prettifyError(q.error) });
    const r = await context.backtestFor(q.data.symbol.toUpperCase(), q.data.timeframe);
    return { ...r, trades: r.trades.slice(-200) };
  });

  // ---- Quant ----
  app.get("/api/quant/models", async (req) => ({
    default: req.plan!.models.includes(config.QUANT_DEFAULT_MODEL) ? config.QUANT_DEFAULT_MODEL : req.plan!.models[req.plan!.models.length - 1],
    models: QUANT_MODELS.map((id) => ({ id, name: MODEL_NAMES[id], vendor: "Anthropic", allowed: req.plan!.models.includes(id) })),
  }));

  app.post(
    "/api/quant/chat",
    { config: { rateLimit: { max: config.QUANT_RATE_LIMIT_PER_MIN, timeWindow: "1 minute", keyGenerator: (r: FastifyRequest) => bearer(r) ?? r.ip } } },
    async (req, reply) => {
      const body = QuantBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: z.prettifyError(body.error) });
      const entry = findSymbol(body.data.symbol);
      if (!entry) return reply.code(404).send({ error: `unknown symbol ${body.data.symbol}` });
      const plan = req.plan!;
      const model = body.data.model ?? (plan.models.includes(config.QUANT_DEFAULT_MODEL) ? config.QUANT_DEFAULT_MODEL : plan.models[plan.models.length - 1]!);
      if (!plan.models.includes(model)) {
        const required: PlanId = PLANS.pro.models.includes(model) ? "pro" : "elite";
        return upgradeRequired(reply, MODEL_NAMES[model] ?? model, required);
      }
      const quota = users.consumeQuant(req.user!, plan);
      if (!quota.ok) {
        return reply.code(429).send({ error: `You've used all ${quota.limit} Quant analyses for today on ${plan.name}.`, upgrade: plan.id !== "elite" });
      }
      const candles = [...body.data.candles].sort((a, b) => a.time - b.time);
      const live = body.data.mode === "live";

      // Build grounding before streaming starts so failures don't half-open the SSE stream.
      const extra: string[] = [context.volumeProfileText(candles, entry.pricePrecision)];
      try {
        if (live && plan.multiTimeframe) extra.push(await context.multiTimeframe(entry.symbol, entry.pricePrecision));
        if (plan.signals) extra.push(context.signalsText(await context.signals(entry.symbol, body.data.timeframe, candles), entry.pricePrecision));
        if (live) extra.push(context.newsText(plan.newsCalls));
      } catch (err) {
        req.log.warn({ err }, "context build partially failed");
      }

      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
        "access-control-allow-origin": (req.headers.origin as string | undefined) ?? "*",
      });
      const abort = new AbortController();
      res.on("close", () => abort.abort());
      const emit = (e: QuantEvent) => {
        if (!res.writableEnded) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      };
      const heartbeat = setInterval(() => res.write(": ping\n\n"), 15_000);
      try {
        await quant.run(
          {
            symbol: entry.symbol,
            timeframe: body.data.timeframe,
            pricePrecision: entry.pricePrecision,
            model,
            effort: config.QUANT_EFFORT,
            messages: body.data.messages,
            candles,
            extraContext: extra,
          },
          emit,
          abort.signal,
        );
      } finally {
        clearInterval(heartbeat);
        res.end();
      }
    },
  );

  return app;
}
