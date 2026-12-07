import { z } from "zod";

export const QUANT_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"] as const;
export type QuantModel = (typeof QUANT_MODELS)[number];

const Env = z.object({
  PORT: z.coerce.number().default(8787),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.string().default("info"),
  /** Comma-separated list of allowed browser origins; "*" allows any. */
  CORS_ORIGINS: z.string().default("*"),
  /** If set, every /api request must send `Authorization: Bearer <API_TOKEN>`. */
  API_TOKEN: z.string().optional(),
  /** "live" uses real exchanges where configured; "simulated" serves synthetic data for every symbol. */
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
