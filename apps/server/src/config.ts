import { z } from "zod";

export const QUANT_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"] as const;
export type QuantModel = (typeof QUANT_MODELS)[number];

const Env = z.object({
  PORT: z.coerce.number().default(8787),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.string().default("info"),
  /** Comma-separated list of allowed browser origins; "*" allows any. */
  CORS_ORIGINS: z.string().default("*"),
  /** SQLite file for users, sessions, usage and news history. ":memory:" for tests. */
  DATABASE_PATH: z.string().default("./data/orso.db"),
  /** Secret for admin endpoints (set plans manually, backfill news history). */
  ADMIN_TOKEN: z.string().optional(),
  /** Public URL of the app, used for billing redirects. */
  APP_URL: z.string().default("http://localhost:5173"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PRICE_PRO: z.string().optional(),
  STRIPE_PRICE_ELITE: z.string().optional(),
  /** OANDA v20 streaming for gold/forex (practice or live account). */
  OANDA_API_TOKEN: z.string().optional(),
  OANDA_ACCOUNT_ID: z.string().optional(),
  OANDA_ENV: z.enum(["practice", "live"]).default("practice"),
  /** Financial Modeling Prep key: economic calendar with actuals for the news engine. */
  FMP_API_KEY: z.string().optional(),
  /** "live" uses FMP/Forex Factory; "simulated" generates a demo calendar. Defaults to MARKET_DATA. */
  NEWS_DATA: z.enum(["live", "simulated"]).optional(),
  /** "live" uses real feeds where configured; "simulated" serves synthetic data for every symbol. */
  MARKET_DATA: z.enum(["live", "simulated"]).default("live"),
  TWELVEDATA_API_KEY: z.string().optional(),
  QUANT_DEFAULT_MODEL: z.enum(QUANT_MODELS).default("claude-opus-5-5"),
  QUANT_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
  QUANT_RATE_LIMIT_PER_MIN: z.coerce.number().default(10),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return Env.parse(env);
}
