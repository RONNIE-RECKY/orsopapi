import type { ChartAnnotations, Timeframe } from "@orso/core";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AnnotationGroup } from "../chart/annotationLayer";
import type { OverlayToggles } from "../chart/autoOverlay";

export type Tab = "watchlist" | "chart" | "quant" | "news" | "alerts" | "plans" | "menu";

export interface IndicatorToggles {
  ema20: boolean;
  ema50: boolean;
  vwap: boolean;
  bollinger: boolean;
  volume: boolean;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  price: number;
  direction: "above" | "below";
  note: string;
  createdAt: number;
  triggeredAt?: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Id of the annotation group this answer drew, if any. */
  groupId?: string;
  error?: string;
  /** The error was a plan limit; offer an upgrade. */
  upgrade?: boolean;
  status?: string;
  pending?: boolean;
}

export interface Settings {
  serverUrl: string;
  /** Session token from sign-in ("" = signed out). */
  token: string;
  /** Notify when a high-impact USD release prints. */
  newsAlerts: boolean;
  model: string;
  displayName: string;
  paperNotional: number;
}

interface State {
  tab: Tab;
  symbol: string;
  timeframe: Timeframe;
  watchlist: string[];
  settings: Settings;
  overlays: OverlayToggles;
  indicators: IndicatorToggles;
  alerts: PriceAlert[];
  /** AI drawings per symbol, newest last (Undo pops). */
  drawings: Record<string, AnnotationGroup[]>;
  chat: Record<string, ChatMessage[]>;

  setTab(tab: Tab): void;
  openChart(symbol: string): void;
  setTimeframe(tf: Timeframe): void;
  toggleWatch(symbol: string): void;
  updateSettings(patch: Partial<Settings>): void;
  toggleOverlay(key: keyof OverlayToggles): void;
  toggleIndicator(key: keyof IndicatorToggles): void;
  addAlert(a: Omit<PriceAlert, "id" | "createdAt">): void;
  removeAlert(id: string): void;
  markAlertTriggered(id: string, at: number): void;
  addDrawing(symbol: string, annotations: ChartAnnotations): string;
  undoDrawing(symbol: string): void;
  clearDrawings(symbol: string): void;
  pushChat(symbol: string, msg: ChatMessage): void;
  patchChat(symbol: string, id: string, patch: Partial<ChatMessage> | ((m: ChatMessage) => Partial<ChatMessage>)): void;
  resetChat(symbol: string): void;
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const useStore = create<State>()(
  persist(
    (set) => ({
      tab: "chart",
      symbol: "XAUUSD",
      timeframe: "15m",
      watchlist: ["XAUUSD", "BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "EURUSD"],
      settings: { serverUrl: "", token: "", newsAlerts: true, model: "claude-opus-5-5", displayName: "", paperNotional: 1000 },
      overlays: { sessions: true, liquidity: true, fvg: false, structure: false, volumeProfile: true },
      indicators: { ema20: false, ema50: false, vwap: false, bollinger: false, volume: true },
      alerts: [],
      drawings: {},
      chat: {},

      setTab: (tab) => set({ tab }),
      openChart: (symbol) => set({ symbol, tab: "chart" }),
      setTimeframe: (timeframe) => set({ timeframe }),
      toggleWatch: (symbol) =>
        set((s) => ({
          watchlist: s.watchlist.includes(symbol) ? s.watchlist.filter((x) => x !== symbol) : [...s.watchlist, symbol],
        })),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      toggleOverlay: (key) => set((s) => ({ overlays: { ...s.overlays, [key]: !s.overlays[key] } })),
      toggleIndicator: (key) => set((s) => ({ indicators: { ...s.indicators, [key]: !s.indicators[key] } })),
      addAlert: (a) => set((s) => ({ alerts: [...s.alerts, { ...a, id: uid(), createdAt: Date.now() }] })),
      removeAlert: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),
      markAlertTriggered: (id, at) =>
        set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, triggeredAt: at } : a)) })),
      addDrawing: (symbol, annotations) => {
        const id = uid();
        set((s) => ({
          drawings: { ...s.drawings, [symbol]: [...(s.drawings[symbol] ?? []), { id, source: "quant", annotations }] },
        }));
        return id;
      },
      undoDrawing: (symbol) =>
        set((s) => ({ drawings: { ...s.drawings, [symbol]: (s.drawings[symbol] ?? []).slice(0, -1) } })),
      clearDrawings: (symbol) => set((s) => ({ drawings: { ...s.drawings, [symbol]: [] } })),
      pushChat: (symbol, msg) => set((s) => ({ chat: { ...s.chat, [symbol]: [...(s.chat[symbol] ?? []), msg] } })),
      patchChat: (symbol, id, patch) =>
        set((s) => ({
          chat: {
            ...s.chat,
            [symbol]: (s.chat[symbol] ?? []).map((m) =>
              m.id === id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m,
            ),
          },
        })),
      resetChat: (symbol) => set((s) => ({ chat: { ...s.chat, [symbol]: [] } })),
    }),
    {
      name: "orso-state-v1",
      version: 2,
      // v1 stored a shared API token; accounts replace it, and new toggles need defaults.
      migrate: (old: unknown): Partial<State> => {
        const o = (old ?? {}) as { settings?: Settings; overlays?: OverlayToggles };
        return {
          ...o,
          settings: { ...o.settings, token: "", newsAlerts: true },
          overlays: { ...o.overlays, volumeProfile: true },
        } as Partial<State>;
      },
      // Never restore a half-finished stream as still pending.
      partialize: ({ tab: _tab, chat, ...rest }) => ({
        ...rest,
        chat: Object.fromEntries(
          Object.entries(chat).map(([k, msgs]) => [k, msgs.map((m) => ({ ...m, pending: false, status: undefined }))]),
        ),
      }),
    },
  ),
);

export { uid };
