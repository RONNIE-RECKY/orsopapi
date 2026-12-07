import type { QuantModel } from "../config";

export type PlanId = "free" | "pro" | "elite";

export interface Plan {
  id: PlanId;
  name: string;
  priceUsdMonthly: number;
  tagline: string;
  quantPerDay: number;
  models: QuantModel[];
  /** Live first-minute calls on USD releases (free sees the calendar only). */
  newsCalls: boolean;
  /** Pre-release scenario playbooks and per-event reaction stats. */
  newsScenarios: boolean;
  /** Strategy signals with measured win rates, and on-demand backtests. */
  signals: boolean;
  /** Multi-timeframe context (1D → 1m) in Quant. */
  multiTimeframe: boolean;
  features: string[];
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    priceUsdMonthly: 0,
    tagline: "Charts, replay and a taste of Quant",
    quantPerDay: 5,
    models: ["claude-haiku-5-5", "claude-sonnet-5-5"],
    newsCalls: false,
    newsScenarios: false,
    signals: false,
    multiTimeframe: false,
    features: ["Real-time charts, all timeframes", "Volume profile & structure overlays", "Bar replay + paper trading", "USD economic calendar", "5 Quant analyses / day"],
  },
  pro: {
    id: "pro",
    name: "Pro",
    priceUsdMonthly: 29,
    tagline: "For active traders",
    quantPerDay: 100,
    models: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
    newsCalls: true,
    newsScenarios: false,
    signals: true,
    multiTimeframe: true,
    features: ["Everything in Free", "100 Quant analyses / day with Claude Opus 5.5", "Multi-timeframe analysis (1D → 1m)", "Strategy signals with measured win rates", "Live XAUUSD first-minute news calls"],
  },
  elite: {
    id: "elite",
    name: "Elite",
    priceUsdMonthly: 79,
    tagline: "Every tool, highest limits",
    quantPerDay: 500,
    models: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-2"],
    newsCalls: true,
    newsScenarios: true,
    signals: true,
    multiTimeframe: true,
    features: ["Everything in Pro", "500 Quant analyses / day incl. Claude Fable 5.2", "News scenario playbooks + reaction statistics", "On-demand strategy backtests", "Priority support"],
  },
};

export function planFor(id: string): Plan {
  return PLANS[id as PlanId] ?? PLANS.free;
}
