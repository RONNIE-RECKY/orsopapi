import {
  USD_EVENTS,
  callReaction,
  measureReaction,
  preReleaseContext,
  trendBias,
  type PreReleaseContext,
  reactionStats,
  scenarios,
  specFor,
  type EconomicEvent,
  type NewsCall,
  type ReactionSample,
  type ReactionStats,
  type Scenario,
} from "@orso/core";
import type { Db } from "../db";
import type { MarketDataHub } from "../providers/hub";
import type { CalendarProvider } from "./calendar";

export interface NewsItem extends EconomicEvent {
  eventKey: string | null;
  /** Server time (ms) the actual was first seen; null until released. */
  releasedAtMs: number | null;
  call: NewsCall | null;
  scenarios: Scenario[] | null;
  stats: ReactionStats | null;
}

export type NewsBroadcast = (item: NewsItem) => void;

interface EventRow {
  id: string; time: number; currency: string; title: string; impact: string;
  forecast: number | null; previous: number | null; actual: number | null;
  forecast_text: string | null; previous_text: string | null; actual_text: string | null; released_at_ms: number | null;
  release_context?: string | null;
}

type StoredEvent = EconomicEvent & { releasedAtMs?: number | null; releaseContext?: PreReleaseContext | null };

const fromRow = (r: EventRow): StoredEvent => ({
  id: r.id, time: r.time, currency: r.currency, title: r.title, impact: r.impact as EconomicEvent["impact"],
  forecast: r.forecast, previous: r.previous, actual: r.actual,
  forecastText: r.forecast_text ?? undefined, previousText: r.previous_text ?? undefined, actualText: r.actual_text ?? undefined,
  releasedAtMs: r.released_at_ms,
  releaseContext: r.release_context ? (JSON.parse(r.release_context) as PreReleaseContext) : null,
});

/**
 * Keeps the USD calendar in the database, polls every second around scheduled
 * releases, issues the XAUUSD first-minute call the moment an actual appears, and
 * afterwards records how gold really moved so the next call is better calibrated.
 */
export class NewsService {
  private timers: NodeJS.Timeout[] = [];
  private broadcast: NewsBroadcast = () => {};
  private polling = false;
  private readonly measured = new Set<string>();
  /** Gold's tape right now; drives the side for near-forecast prints. */
  private goldCtx: PreReleaseContext | undefined;
  private goldCtxAt = 0;

  constructor(
    private readonly db: Db,
    private readonly calendar: CalendarProvider,
    private readonly hub: MarketDataHub,
    private readonly nowMs: () => number = Date.now,
    private readonly goldSymbol = "XAUUSD",
  ) {}

  onRelease(fn: NewsBroadcast): void {
    this.broadcast = fn;
  }

  start(): void {
    void this.refresh().catch(() => {});
    this.timers.push(setInterval(() => void this.refresh().catch(() => {}), 5 * 60_000));
    this.timers.push(setInterval(() => void this.tick().catch(() => {}), 1000));
    for (const t of this.timers) t.unref?.();
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  upsert(events: EconomicEvent[], seenAtMs = this.nowMs()): EconomicEvent[] {
    const released: EconomicEvent[] = [];
    const get = this.db.prepare("SELECT actual FROM news_events WHERE id = ?");
    const put = this.db.prepare(`INSERT INTO news_events (id, time, currency, title, impact, forecast, previous, actual, forecast_text, previous_text, actual_text, released_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET forecast = excluded.forecast, previous = excluded.previous,
        actual = COALESCE(excluded.actual, news_events.actual), forecast_text = excluded.forecast_text,
        previous_text = excluded.previous_text, actual_text = COALESCE(excluded.actual_text, news_events.actual_text),
        released_at_ms = COALESCE(news_events.released_at_ms, excluded.released_at_ms), impact = excluded.impact`);
    for (const e of events) {
      const before = get.get(e.id) as { actual: number | null } | undefined;
      const newlyReleased = e.actual !== null && (before === undefined || before.actual === null);
      // Only stamp a release time for events that went live while we were watching.
      const liveRelease = newlyReleased && seenAtMs / 1000 - e.time < 600 && before !== undefined;
      put.run(e.id, e.time, e.currency, e.title, e.impact, e.forecast, e.previous, e.actual,
        e.forecastText ?? null, e.previousText ?? null, e.actualText ?? null, liveRelease ? seenAtMs : null);
      if (liveRelease) released.push(e);
    }
    return released;
  }

  /** Recompute gold's pre-release context (30m drift in ATRs, 15m trend). */
  async refreshContext(): Promise<PreReleaseContext | undefined> {
    try {
      const [m1, m15] = await Promise.all([this.hub.history(this.goldSymbol, "1m", 60), this.hub.history(this.goldSymbol, "15m", 120)]);
      const t = trendBias(m15);
      this.goldCtx = preReleaseContext(m1, t);
      this.goldCtxAt = this.nowMs();
    } catch {
      /* keep the last context */
    }
    return this.goldCtx;
  }

  /** Stamp the context on newly released events so their call never changes afterwards, then broadcast. */
  private async publish(released: EconomicEvent[]): Promise<void> {
    if (!released.length) return;
    const ctx = await this.refreshContext();
    const put = this.db.prepare("UPDATE news_events SET release_context = ? WHERE id = ? AND release_context IS NULL");
    for (const e of released) {
      if (ctx) put.run(JSON.stringify(ctx), e.id);
      this.broadcast(this.item({ ...e, releaseContext: ctx ?? null }));
    }
  }

  async refresh(): Promise<void> {
    const now = Math.floor(this.nowMs() / 1000);
    const events = await this.calendar.events(now - 14 * 86400, now + 7 * 86400);
    await this.publish(this.upsert(events));
  }

  /** Once a second: poll the calendar tightly around releases, and measure past reactions. */
  async tick(): Promise<void> {
    const now = Math.floor(this.nowMs() / 1000);
    const due = this.db
      .prepare("SELECT * FROM news_events WHERE actual IS NULL AND forecast IS NOT NULL AND impact IN ('high','medium') AND time BETWEEN ? AND ?")
      .all(now - 600, now + 2) as unknown as EventRow[];
    if (due.length && this.calendar.hasActuals && !this.polling) {
      this.polling = true;
      try {
        const events = await this.calendar.events(Math.min(...due.map((d) => d.time)) - 60, now + 60);
        await this.publish(this.upsert(events));
      } finally {
        this.polling = false;
      }
    }
    // Keep the context fresh (every 5s while a release is due, else every 30s) for scenario playbooks.
    if (this.nowMs() - this.goldCtxAt > (due.length ? 5_000 : 30_000)) await this.refreshContext();
    // Measure gold's reaction ~16 minutes after each release that has no sample yet.
    const toMeasure = this.db
      .prepare(`SELECT e.* FROM news_events e LEFT JOIN news_reactions r ON r.event_id = e.id
        WHERE e.actual IS NOT NULL AND e.forecast IS NOT NULL AND r.event_id IS NULL AND e.time BETWEEN ? AND ?`)
      .all(now - 6 * 3600, now - 16 * 60) as unknown as EventRow[];
    for (const row of toMeasure) {
      if (this.measured.has(row.id)) continue;
      this.measured.add(row.id);
      await this.measure(fromRow(row)).catch(() => {});
    }
  }

  /** Record how XAUUSD moved in the minutes after a release. */
  async measure(e: EconomicEvent): Promise<ReactionSample | null> {
    const spec = specFor(e.title);
    if (!spec || e.actual === null || e.forecast === null) return null;
    const bars = await this.hub.range(this.goldSymbol, "1m", e.time - 120, e.time + 20 * 60);
    const sample = measureReaction(spec, e, bars);
    if (!sample) return null;
    this.db
      .prepare("INSERT OR REPLACE INTO news_reactions (event_id, event_key, time, z, surprise, move1m, move5m, move15m) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(e.id, spec.key, e.time, sample.z, e.actual - e.forecast, sample.move1m, sample.move5m, sample.move15m);
    return sample;
  }

  /** Build reaction history for a date range (admin): store events, then measure each. */
  async backfill(from: number, to: number): Promise<{ events: number; measured: number }> {
    const events = (await this.calendar.events(from, to)).filter((e) => e.actual !== null && specFor(e.title));
    this.upsert(events, 0);
    let measured = 0;
    for (const e of events) if (await this.measure(e).catch(() => null)) measured++;
    return { events: events.length, measured };
  }

  stats(eventKey: string): ReactionStats | null {
    return this.statsByKey(eventKey);
  }

  item(e: StoredEvent): NewsItem {
    const spec = specFor(e.title);
    const stats = spec ? this.statsByKey(spec.key) : null;
    // Released: the context frozen at release. Upcoming: gold's tape right now.
    const extra = { previous: e.previous, context: (e.actual !== null ? e.releaseContext : this.goldCtx) ?? undefined };
    const call = spec && e.actual !== null && e.forecast !== null ? callReaction(spec, e.actual, e.forecast, stats ?? undefined, extra) : null;
    const scen = spec && e.forecast !== null ? scenarios(spec, e.forecast, stats ?? undefined, extra) : null;
    const row = this.db.prepare("SELECT released_at_ms FROM news_events WHERE id = ?").get(e.id) as { released_at_ms: number | null } | undefined;
    const { releaseContext: _ctx, ...event } = e;
    return { ...event, eventKey: spec?.key ?? null, releasedAtMs: row?.released_at_ms ?? e.releasedAtMs ?? null, call, scenarios: scen, stats };
  }

  private statsByKey(key: string): ReactionStats | null {
    const rows = this.db.prepare("SELECT * FROM news_reactions WHERE event_key = ?").all(key) as unknown as {
      event_key: string; time: number; z: number; surprise: number; move1m: number; move5m: number; move15m: number;
    }[];
    const s = USD_EVENTS.find((x) => x.key === key);
    if (!s) return null;
    return reactionStats(
      s,
      rows.map((r) => ({ eventKey: r.event_key, time: r.time, z: r.z, move1m: r.move1m, move5m: r.move5m, move15m: r.move15m })),
      rows.map((r) => r.surprise),
    );
  }

  list(fromSec: number, toSec: number, minImpact: "high" | "medium" | "low" = "medium"): NewsItem[] {
    const impacts = minImpact === "high" ? ["high"] : minImpact === "medium" ? ["high", "medium"] : ["high", "medium", "low"];
    const rows = this.db
      .prepare(`SELECT * FROM news_events WHERE time BETWEEN ? AND ? AND impact IN (${impacts.map(() => "?").join(",")}) ORDER BY time`)
      .all(fromSec, toSec, ...impacts) as unknown as EventRow[];
    return rows.map((r) => this.item(fromRow(r)));
  }
}
