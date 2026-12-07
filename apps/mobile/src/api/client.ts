import type { Candle, ChartAnnotations, Tick, Timeframe } from "@orso/core";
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
}

export type QuantEvent =
  | { type: "status"; stage: "analyzing" | "thinking" | "drawing" | "writing" }
  | { type: "text"; delta: string }
  | { type: "drawings"; annotations: ChartAnnotations }
  | { type: "done"; model: string; stopReason: string | null; usage: { input: number; output: number; cacheRead: number } }
  | { type: "error"; code: string; message: string };

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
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
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status);
    }
    return (await res.json()) as T;
  }

  symbols(): Promise<{ symbols: SymbolRow[] }> {
    return this.get("/api/symbols");
  }

  models(): Promise<{ default: string; models: ModelRow[] }> {
    return this.get("/api/quant/models");
  }

  async candles(symbol: string, timeframe: Timeframe, limit = 500): Promise<Candle[]> {
    const q = new URLSearchParams({ symbol, timeframe, limit: String(limit) });
    const body = await this.get<{ candles: Candle[] }>(`/api/candles?${q}`);
    return body.candles;
  }

  /** Stream a Quant turn. Resolves when the stream ends. */
  async quant(
    body: {
      symbol: string;
      timeframe: Timeframe;
      model: string;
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
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      const msg = res.status === 429 ? "You're sending requests too quickly. Wait a moment." : err.error ?? `HTTP ${res.status}`;
      throw new ApiError(msg, res.status);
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
  onStatus?: (connected: boolean) => void;

  constructor(private readonly url: string) {
    this.connect();
  }

  private connect() {
    if (this.closed) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onStatus?.(true);
      const symbols = [...this.listeners.keys()];
      if (symbols.length) ws.send(JSON.stringify({ op: "subscribe", symbols }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { type: string } & Tick;
        if (msg.type !== "tick") return;
        for (const l of this.listeners.get(msg.symbol) ?? []) l(msg);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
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

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }
}
