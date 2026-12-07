import type { Candle, UnixSeconds } from "./types";

/**
 * Trading sessions defined in New York local time (handles US daylight saving).
 * Windows follow common intraday conventions:
 *   Asia    20:00-00:00 NY
 *   London  02:00-05:00 NY
 *   New York 07:00-10:00 NY  (the NY open window)
 */
export type SessionName = "Asia" | "London" | "NY";

interface SessionWindow {
  name: SessionName;
  startMin: number; // minutes after NY midnight
  endMin: number;
}

const WINDOWS: SessionWindow[] = [
  { name: "Asia", startMin: 20 * 60, endMin: 24 * 60 },
  { name: "London", startMin: 2 * 60, endMin: 5 * 60 },
  { name: "NY", startMin: 7 * 60, endMin: 10 * 60 },
];

const nyFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export interface NyClock {
  /** YYYY-MM-DD in New York. */
  date: string;
  minuteOfDay: number;
}

export function nyClock(time: UnixSeconds): NyClock {
  const parts: Record<string, string> = {};
  for (const p of nyFormatter.formatToParts(new Date(time * 1000))) parts[p.type] = p.value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export interface SessionRange {
  name: SessionName;
  /** Trading-day key the session belongs to (Asia belongs to the following NY day). */
  day: string;
  start: UnixSeconds;
  end: UnixSeconds;
  high: number;
  low: number;
  highTime: UnixSeconds;
  lowTime: UnixSeconds;
  complete: boolean;
}

export interface SessionLevels {
  sessions: SessionRange[];
  /** Price at 00:00 New York for the most recent trading day. */
  midnightOpen?: { time: UnixSeconds; price: number };
  previousDay?: { day: string; high: number; low: number };
  currentDay?: { day: string; high: number; low: number };
}

function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Compute session ranges and daily reference levels. Only meaningful for
 * intraday timeframes (< 1d); returns empty sessions otherwise.
 */
export function sessionLevels(candles: readonly Candle[], barSeconds: number): SessionLevels {
  const result: SessionLevels = { sessions: [] };
  if (candles.length === 0 || barSeconds >= 86400) return result;

  const open = new Map<string, SessionRange>();
  const days = new Map<string, { high: number; low: number }>();
  const dayOrder: string[] = [];
  let prevDate: string | undefined;

  for (const c of candles) {
    const clock = nyClock(c.time);
    let dayRec = days.get(clock.date);
    if (!dayRec) {
      dayRec = { high: c.high, low: c.low };
      days.set(clock.date, dayRec);
      dayOrder.push(clock.date);
    } else {
      dayRec.high = Math.max(dayRec.high, c.high);
      dayRec.low = Math.min(dayRec.low, c.low);
    }

    // First bar of a new New York calendar day carries the midnight open.
    if (clock.date !== prevDate) {
      if (prevDate !== undefined || clock.minuteOfDay < barSeconds / 60) {
        result.midnightOpen = { time: c.time, price: c.open };
      }
      prevDate = clock.date;
    }

    for (const w of WINDOWS) {
      const inside = clock.minuteOfDay >= w.startMin && clock.minuteOfDay < w.endMin;
      const key = `${w.name}|${w.name === "Asia" ? nextDay(clock.date) : clock.date}`;
      if (!inside) continue;
      const existing = open.get(key);
      if (!existing) {
        const s: SessionRange = {
          name: w.name,
          day: key.split("|")[1]!,
          start: c.time,
          end: c.time + barSeconds,
          high: c.high,
          low: c.low,
          highTime: c.time,
          lowTime: c.time,
          complete: false,
        };
        open.set(key, s);
        result.sessions.push(s);
      } else {
        existing.end = c.time + barSeconds;
        if (c.high > existing.high) {
          existing.high = c.high;
          existing.highTime = c.time;
        }
        if (c.low < existing.low) {
          existing.low = c.low;
          existing.lowTime = c.time;
        }
      }
    }
  }

  const lastTime = candles[candles.length - 1]!.time + barSeconds;
  const lastClock = nyClock(candles[candles.length - 1]!.time);
  for (const s of result.sessions) {
    const w = WINDOWS.find((x) => x.name === s.name)!;
    const sClock = nyClock(s.start);
    const durationSec = (w.endMin - sClock.minuteOfDay) * 60;
    s.complete = s.start + durationSec <= lastTime;
  }

  const lastDay = lastClock.date;
  const cur = days.get(lastDay);
  if (cur) result.currentDay = { day: lastDay, ...cur };
  const idx = dayOrder.indexOf(lastDay);
  const prevKey = idx > 0 ? dayOrder[idx - 1] : undefined;
  if (prevKey) result.previousDay = { day: prevKey, ...days.get(prevKey)! };
  return result;
}

/** The latest instance of each session (complete or forming). */
export function latestSessions(levels: SessionLevels): SessionRange[] {
  const latest = new Map<SessionName, SessionRange>();
  for (const s of levels.sessions) latest.set(s.name, s);
  return [...latest.values()].sort((a, b) => a.start - b.start);
}
