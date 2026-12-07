import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { TIMEFRAMES, type Tick } from "@orso/core";
import Fastify, { type FastifyInstance } from "fastify";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { QUANT_MODELS, type Config } from "./config";
import { MarketDataHub, UnknownSymbolError } from "./providers/hub";
import { QuantService, type QuantEvent } from "./quant/service";
import { findSymbol } from "./symbols";

export interface AppDeps {
  config: Config;
  hub?: MarketDataHub;
  quant?: QuantService;
}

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
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(8000) }))
    .min(1)
    .max(40),
  candles: z.array(CandleSchema).min(20).max(1000),
});

const CandlesQuery = z.object({
  symbol: z.string().min(1),
  timeframe: z.enum(TIMEFRAMES),
  limit: z.coerce.number().int().min(10).max(1500).default(500),
});

const StreamMessage = z.object({
  op: z.enum(["subscribe", "unsubscribe"]),
  symbols: z.array(z.string()).max(50),
});

function tokenMatches(expected: string, header: string | undefined): boolean {
  const got = header?.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const hub = deps.hub ?? new MarketDataHub(config);
  const quant = deps.quant ?? new QuantService();

  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: true,
  });

  await app.register(cors, {
    origin: config.CORS_ORIGINS === "*" ? true : config.CORS_ORIGINS.split(",").map((s) => s.trim()),
  });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: "1 minute" });
  await app.register(websocket);

  app.addHook("onRequest", async (req, reply) => {
    if (!config.API_TOKEN || !req.url.startsWith("/api/") || req.url === "/api/health") return;
    // Browsers can't set headers on WebSocket upgrades, so the stream also accepts ?token=.
    const queryToken = new URL(req.url, "http://x").searchParams.get("token");
    const header = req.headers.authorization ?? (queryToken ? `Bearer ${queryToken}` : undefined);
    if (!tokenMatches(config.API_TOKEN, header)) {
      return reply.code(401).send({ error: "unauthorized" });
    }
  });

  app.addHook("onClose", async () => hub.close());

  app.get("/api/health", async () => ({ ok: true, marketData: config.MARKET_DATA }));

  app.get("/api/symbols", async () => ({ symbols: hub.symbols() }));

  app.get("/api/candles", async (req, reply) => {
    const q = CandlesQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: z.prettifyError(q.error) });
    try {
      const candles = await hub.history(q.data.symbol, q.data.timeframe, q.data.limit);
      return { symbol: q.data.symbol.toUpperCase(), timeframe: q.data.timeframe, candles };
    } catch (err) {
      if (err instanceof UnknownSymbolError) return reply.code(404).send({ error: err.message });
      req.log.error({ err }, "history failed");
      return reply.code(502).send({ error: "market data provider unavailable" });
    }
  });

  app.get("/api/stream", { websocket: true }, (socket, req) => {
    const subs = new Map<string, () => void>();
    const send = (t: Tick) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "tick", ...t }));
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
        if (msg.op === "subscribe" && !subs.has(sym) && findSymbol(sym)) {
          subs.set(sym, hub.subscribe(sym, send));
        } else if (msg.op === "unsubscribe") {
          subs.get(sym)?.();
          subs.delete(sym);
        }
      }
    });
    socket.on("close", () => {
      for (const off of subs.values()) off();
      subs.clear();
      req.log.debug("stream closed");
    });
  });

  app.post(
    "/api/quant/chat",
    { config: { rateLimit: { max: config.QUANT_RATE_LIMIT_PER_MIN, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const body = QuantBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: z.prettifyError(body.error) });
      const entry = findSymbol(body.data.symbol);
      if (!entry) return reply.code(404).send({ error: `unknown symbol ${body.data.symbol}` });
      const candles = [...body.data.candles].sort((a, b) => a.time - b.time);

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
            model: body.data.model ?? config.QUANT_DEFAULT_MODEL,
            effort: config.QUANT_EFFORT,
            messages: body.data.messages,
            candles,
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

  app.get("/api/quant/models", async () => ({
    default: config.QUANT_DEFAULT_MODEL,
    models: [
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", vendor: "Anthropic" },
      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", vendor: "Anthropic" },
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", vendor: "Anthropic" },
      { id: "claude-fable-5-2", name: "Claude Fable 5.2", vendor: "Anthropic" },
    ],
  }));

  return app;
}
