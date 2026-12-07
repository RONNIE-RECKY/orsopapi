import { USD_EVENTS, parseValue, prng, specFor, type EconomicEvent, type Impact } from "@orso/core";

export interface CalendarProvider {
  readonly id: string;
  /** True if the provider publishes actual values (needed for live calls). */
  readonly hasActuals: boolean;
  events(from: number, to: number): Promise<EconomicEvent[]>;
}

export function eventId(title: string, time: number): string {
  const key = specFor(title)?.key ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return `${key}:${time}`;
}

const impactOf = (s: string | undefined): Impact =>
  /high/i.test(s ?? "") ? "high" : /medium|moderate/i.test(s ?? "") ? "medium" : "low";

const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

/** Financial Modeling Prep economic calendar (has actuals). Times are UTC. */
export class FmpCalendar implements CalendarProvider {
  readonly id = "fmp";
  readonly hasActuals = true;
  constructor(private readonly apiKey: string, private readonly fetchImpl: typeof fetch = fetch) {}

  async events(from: number, to: number): Promise<EconomicEvent[]> {
    const q = new URLSearchParams({ from: day(from), to: day(to), apikey: this.apiKey });
    const res = await this.fetchImpl(`https://financialmodelingprep.com/stable/economic-calendar?${q}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`fmp calendar ${res.status}`);
    const rows = (await res.json()) as {
      date: string; country?: string; currency?: string; event: string; impact?: string;
      previous?: number | string | null; estimate?: number | string | null; actual?: number | string | null; unit?: string | null;
    }[];
    if (!Array.isArray(rows)) throw new Error("fmp calendar: unexpected response");
    return rows
      .filter((r) => r.currency === "USD" || r.country === "US")
      .map((r) => {
        const time = Math.floor(Date.parse(`${r.date.replace(" ", "T")}Z`) / 1000);
        const txt = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : `${v}${r.unit ?? ""}`);
        return {
          id: eventId(r.event, time),
          time,
          currency: "USD",
          title: r.event,
          impact: impactOf(r.impact),
          forecast: parseValue(r.estimate as string),
          previous: parseValue(r.previous as string),
          actual: parseValue(r.actual as string),
          forecastText: txt(r.estimate),
          previousText: txt(r.previous),
          actualText: txt(r.actual),
        };
      })
      .filter((e) => Number.isFinite(e.time) && e.time >= from && e.time <= to);
  }
}

/** Forex Factory weekly feed: schedule, forecast and previous only (no actuals). */
export class ForexFactoryCalendar implements CalendarProvider {
  readonly id = "forexfactory";
  readonly hasActuals = false;
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async events(from: number, to: number): Promise<EconomicEvent[]> {
    const res = await this.fetchImpl("https://nfs.faireconomy.media/ff_calendar_thisweek.json", { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`forexfactory ${res.status}`);
    const rows = (await res.json()) as { title: string; country: string; date: string; impact: string; forecast?: string; previous?: string }[];
    return rows
      .filter((r) => r.country === "USD")
      .map((r) => {
        const time = Math.floor(Date.parse(r.date) / 1000);
        return {
          id: eventId(r.title, time), time, currency: "USD", title: r.title, impact: impactOf(r.impact),
          forecast: parseValue(r.forecast), previous: parseValue(r.previous), actual: null,
          forecastText: r.forecast || undefined, previousText: r.previous || undefined,
        };
      })
      .filter((e) => Number.isFinite(e.time) && e.time >= from && e.time <= to);
  }
}

const BASELINE: Record<string, number> = {
  nfp: 150, unemployment: 4.2, ahe: 0.3, core_cpi: 0.3, cpi: 0.3, core_pce: 0.2, fed_rate: 4.5, gdp: 2.0,
  retail_sales: 0.4, core_ppi: 0.2, ppi: 0.2, ism_mfg: 49, ism_svc: 52, claims: 225, adp: 120, jolts: 7.5,
  durables: 0.5, philly: 5, empire: 2, umich: 70, cb_conf: 100,
};

/**
 * Deterministic demo calendar: a major USD release most weekdays at 13:30 UTC,
 * past events with actuals, plus one release shortly after start so the live
 * call flow can be seen end to end.
 */
export class SimulatedCalendar implements CalendarProvider {
  readonly id = "simulated";
  readonly hasActuals = true;
  private readonly demoTime: number;

  constructor(private readonly now: () => number = () => Math.floor(Date.now() / 1000)) {
    this.demoTime = Math.floor(now() / 60) * 60 + 120;
  }

  async events(from: number, to: number): Promise<EconomicEvent[]> {
    const out: EconomicEvent[] = [];
    const now = this.now();
    const specs = USD_EVENTS;
    const startDay = Math.floor(from / 86400);
    const endDay = Math.floor(to / 86400);
    for (let d = startDay; d <= endDay; d++) {
      const dow = new Date(d * 86400_000).getUTCDay();
      if (dow === 0 || dow === 6) continue;
      for (const [slot, minute] of [[0, 13 * 60 + 30], [1, 15 * 60]] as const) {
        const rand = prng(d * 31 + slot);
        const spec = specs[Math.floor(rand() * specs.length)]!;
        const time = d * 86400 + minute * 60;
        out.push(this.make(spec.key, spec.name, spec.tier === 1 ? "high" : "medium", time, rand, now));
      }
    }
    const nfp = specs.find((s) => s.key === "nfp")!;
    if (this.demoTime >= from && this.demoTime <= to) out.push(this.make("nfp", `${nfp.name} (demo)`, "high", this.demoTime, prng(7), now));
    return out.filter((e) => e.time >= from && e.time <= to).sort((a, b) => a.time - b.time);
  }

  private make(key: string, title: string, impact: Impact, time: number, rand: () => number, now: number): EconomicEvent {
    const spec = USD_EVENTS.find((s) => s.key === key)!;
    const base = BASELINE[key] ?? 1;
    const round = (x: number) => Math.round(x * 100) / 100;
    const forecast = round(base + (rand() - 0.5) * spec.typicalSurprise);
    const previous = round(base + (rand() - 0.5) * spec.typicalSurprise * 2);
    const actual = time <= now ? round(forecast + (rand() - 0.5) * 3 * spec.typicalSurprise) : null;
    return {
      id: eventId(title, time), time, currency: "USD", title, impact, forecast, previous, actual,
      forecastText: String(forecast), previousText: String(previous), actualText: actual === null ? undefined : String(actual),
    };
  }
}
