import type { Candle, ChartAnnotations, EconomicEvent, NewsCall, ReactionStats, Scenario, Setup, SetupStats, Tick, Timeframe } from "@orso/core";
import { createSseParser } from "./sse";

export interface ApiSettings {
  serverUrl: string; // "" = same origin
  token: string;
}

export interface SymbolRow {
  symbol: string;
  name: string;
  assetClass: string;
  pricePrecision: number;
  provider: string;
  last?: number;
}

export interface ModelRow {
  id: string;
  name: string;
  vendor: string;
  allowed?: boolean;
}

export type PlanId = "free" | "pro" | "elite";

export interface Plan {
  id: PlanId;
  name: string;
  priceUsdMonthly: number;
  tagline: string;
  quantPerDay: number;
  models: string[];
  newsCalls: boolean;
  newsScenarios: boolean;
  signals: boolean;
  multiTimeframe: boolean;
  features: string[];
}

export interface Account {
  user: { id: string; email: string; name: string; plan: PlanId };
  plan: Plan;
  usage: { quantToday: number; quantLimit: number };
}

export interface NewsItem extends EconomicEvent {
  eventKey: string | null;
  releasedAtMs: number | null;
  call: NewsCall | null;
  scenarios: Scenario[] | null;
  stats: ReactionStats | null;
}

export interface SignalReport {
  setups: (Setup & { name: string; stats: { trades: number; winRate: number; expectancy: number; profitFactor: number } | null })[];
  backtest: { bars: number; from: number; to: number; overall: SetupStats; bySetup: Record<string, SetupStats> };
  htfTrend: string;
}

export type QuantEvent =
  | { type: "status"; stage: "analyzing" | "thinking" | "drawing" | "writing" }
  | { type: "text"; delta: string }
  | { type: "drawings"; annotations: ChartAnnotations }
  | { type: "done"; model: string; stopReason: string | null; usage: { input: number; output: number; cacheRead: number } }
  | { type: "error"; code: string; message: string };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly upgrade = false) {
    super(message);
  }
}

async function fail(res: Response): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; upgrade?: boolean };
  throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status, Boolean(body.upgrade));
}

/** Server clock minus local clock (ms), estimated from responses; used for latency readouts. */
export let clockOffsetMs = 0;
export function noteServerTime(serverMs: number, sentAt: number, receivedAt: number) {
  clockOffsetMs = serverMs - (sentAt + receivedAt) / 2;
}

export class ApiClient {
  constructor(private readonly settings: ApiSettings) {}

  private url(path: string): string {
    return `${this.settings.serverUrl.replace(/\/$/, "")}${path}`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return this.settings.token ? { authorization: `Bearer ${this.settings.token}`, ...extra } : extra;
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(this.url(path), { headers: this.headers() });
    if (!res.ok) await fail(res);
    return (await res.json()) as T;
  }

  private async post<T>(path: string, body: unknown = {}): Promise<T> {
    const res = await fetch(this.url(path), {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    });
    if (!res.ok) await fail(res);
    return (await res.json()) as T;
  }

  register(email: string, password: string, name: string): Promise<{ token: string }> {
    return this.post("/api/auth/register", { email, password, name });
  }

  login(email: string, password: string): Promise<{ token: string }> {
    return this.post("/api/auth/login", { email, password });
  }

  logout(): Promise<unknown> {
    return this.post("/api/auth/logout");
  }

  me(): Promise<Account> {
    return this.get("/api/me");
  }

  plans(): Promise<{ plans: Plan[]; billingEnabled: boolean }> {
    return this.get("/api/plans");
  }

  checkout(plan: "pro" | "elite"): Promise<{ url: string }> {
    return this.post("/api/billing/checkout", { plan });
  }

  news(days = 7): Promise<{ items: NewsItem[]; serverTime: number; features: { calls: boolean; scenarios: boolean } }> {
    return this.get(`/api/news?days=${days}`);
  }

  signals(symbol: string, timeframe: Timeframe): Promise<SignalReport> {
    return this.get(`/api/signals?${new URLSearchParams({ symbol, timeframe })}`);
  }

  symbols(): Promise<{ symbols: SymbolRow[] }> {
    return this.get("/api/symbols");
  }

  models(): Promise<{ default: string; models: ModelRow[] }> {
    return this.get("/api/quant/models");
  }

  async candles(symbol: string, timeframe: Timeframe, limit = 500): Promise<Candle[]> {
    const q = new URLSearchParams({ symbol, timeframe, limit: String(limit) });
    const sentAt = Date.now();
    const body = await this.get<{ candles: Candle[]; serverTime?: number }>(`/api/candles?${q}`);
    if (body.serverTime) noteServerTime(body.serverTime, sentAt, Date.now());
    return body.candles;
  }

  /** Stream a Quant turn. Resolves when the stream ends. */
  async quant(
    body: {
      symbol: string;
      timeframe: Timeframe;
      model: string;
      mode: "live" | "replay";
      messages: { role: "user" | "assistant"; content: string }[];
      candles: Candle[];
    },
    onEvent: (e: QuantEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch(this.url("/api/quant/chat"), {
      method: "POST",
      headers: this.headers({ "content-type": "application/json", accept: "text/event-stream" }),
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok || !res.body) {
      const err = (await res.json().catch(() => ({}))) as { error?: string; upgrade?: boolean };
      throw new ApiError(err.error ?? (res.status === 429 ? "You're sending requests too quickly. Wait a moment." : `HTTP ${res.status}`), res.status, Boolean(err.upgrade));
    }
    const parse = createSseParser((_event, data) => {
      try {
        onEvent(JSON.parse(data) as QuantEvent);
      } catch {
        /* ignore malformed event */
      }
    });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parse(value);
    }
  }

  streamUrl(): string {
    const base = this.settings.serverUrl || window.location.origin;
    const u = new URL("/api/stream", base);
    u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
    if (this.settings.token) u.searchParams.set("token", this.settings.token);
    return u.toString();
  }
}

type TickListener = (t: Tick) => void;
type NewsListener = (item: NewsItem) => void;

export interface StreamHealth {
  connected: boolean;
  /** Exchange/provider time to arrival on this device, ms (clock-corrected). */
  latencyMs: number | null;
  lastTickAt: number;
}

/**
 * One shared WebSocket for all live prices. Reconnects with backoff and
 * re-subscribes everything that still has listeners.
 */
export class PriceStream {
  private ws?: WebSocket;
  private readonly listeners = new Map<string, Set<TickListener>>();
  private retry = 0;
  private closed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly newsListeners = new Set<NewsListener>();
  onStatus?: (connected: boolean) => void;
  /** Fires after a reconnect (not the first connect) so charts can backfill the gap. */
  onReconnect?: () => void;
  private everConnected = false;
  readonly health: StreamHealth = { connected: false, latencyMs: null, lastTickAt: 0 };

  constructor(private readonly url: string) {
    this.connect();
  }

  private connect() {
    if (this.closed) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.health.connected = true;
      this.onStatus?.(true);
      if (this.everConnected) this.onReconnect?.();
      this.everConnected = true;
      const symbols = [...this.listeners.keys()];
      if (symbols.length) ws.send(JSON.stringify({ op: "subscribe", symbols }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { type: string; item?: NewsItem } & Tick;
        if (msg.type === "news" && msg.item) {
          for (const l of this.newsListeners) l(msg.item);
          return;
        }
        if (msg.type !== "tick") return;
        const now = Date.now();
        this.health.lastTickAt = now;
        if (msg.ms) {
          const lat = now + clockOffsetMs - msg.ms;
          // Smooth so the badge doesn't flicker; clamp clock-skew noise at 0.
          this.health.latencyMs = Math.max(0, this.health.latencyMs === null ? lat : this.health.latencyMs * 0.8 + lat * 0.2);
        }
        for (const l of this.listeners.get(msg.symbol) ?? []) l(msg);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
      this.health.connected = false;
      this.onStatus?.(false);
      if (this.closed) return;
      const delay = Math.min(15_000, 500 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), delay);
    };
    ws.onerror = () => ws.close();
  }

  subscribe(symbol: string, listener: TickListener): () => void {
    let set = this.listeners.get(symbol);
    if (!set) {
      set = new Set();
      this.listeners.set(symbol, set);
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ op: "subscribe", symbols: [symbol] }));
    }
    set.add(listener);
    return () => {
      const s = this.listeners.get(symbol);
      if (!s) return;
      s.delete(listener);
      if (s.size === 0) {
        this.listeners.delete(symbol);
        if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ op: "unsubscribe", symbols: [symbol] }));
      }
    };
  }

  onNews(listener: NewsListener): () => void {
    this.newsListeners.add(listener);
    return () => void this.newsListeners.delete(listener);
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }
}
