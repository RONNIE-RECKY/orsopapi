import { useEffect, useState } from "react";
import type { NewsItem } from "../api/client";
import { callText, useNews } from "../state/useNews";
import { useStore } from "../state/store";

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });

function countdown(sec: number): string {
  if (sec <= 0) return "now";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}

function Direction({ item }: { item: NewsItem }) {
  const c = item.call;
  if (!c) return null;
  return (
    <div className={`news-call ${c.direction}`}>
      <div className="call-head">
        <span className={`side-tag ${c.side}`}>{c.side === "buy" ? "BUY" : "SELL"}</span>
        <b>XAUUSD first minute {c.direction === "up" ? "▲" : "▼"} {Math.round(c.probability * 100)}%</b>
        <span className={`conf ${c.confidence}`}>{c.confidence} confidence</span>
      </div>
      <span className="small">Why: {c.reason}</span>
      <span className="muted small">
        {c.basis === "history" ? "Calibrated on past releases" : "Prior (not enough history yet)"}
        {c.reversalRisk !== null && ` · fades by 15m ${Math.round(c.reversalRisk * 100)}% of the time`}
      </span>
    </div>
  );
}

function Row({ item, now, features }: { item: NewsItem; now: number; features: { calls: boolean; scenarios: boolean } }) {
  const setTab = useStore((s) => s.setTab);
  const [open, setOpen] = useState(false);
  const released = item.actual !== null;
  const until = item.time - now;
  const soon = !released && until > 0 && until < 3600;
  const surprise = released && item.forecast !== null ? item.actual! - item.forecast : null;
  return (
    <article className={`news-row ${item.impact} ${released ? "released" : ""} ${soon ? "soon" : ""}`}>
      <button className="news-main" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="news-time">
          {timeFmt.format(item.time * 1000)}
          {soon && <small className="accent">in {countdown(until)}</small>}
        </span>
        <span className="news-title">
          <i className={`impact ${item.impact}`} aria-label={`${item.impact} impact`} />
          {item.title}
        </span>
        <span className="news-nums">
          <span><small>A</small><b className={surprise === null ? "" : surprise > 0 ? "pos" : surprise < 0 ? "neg" : ""}>{item.actualText ?? (item.actual ?? "—")}</b></span>
          <span><small>F</small>{item.forecastText ?? item.forecast ?? "—"}</span>
          <span><small>P</small>{item.previousText ?? item.previous ?? "—"}</span>
        </span>
      </button>
      {released && item.call && <Direction item={item} />}
      {open && (
        <div className="news-detail">
          {!features.calls && (
            <button className="btn primary small" onClick={() => setTab("plans")}>Unlock live XAUUSD calls on Pro</button>
          )}
          {features.scenarios && item.scenarios && !released && (
            <>
              <div className="menu-title">Playbook for XAUUSD's first minute</div>
              {item.scenarios.find((x) => x.label === "In line") && (
                <p className="muted small">If it prints in line: {item.scenarios.find((x) => x.label === "In line")!.call.reason}.</p>
              )}
              <table className="scenarios">
                <tbody>
                  {item.scenarios.map((s) => (
                    <tr key={s.label}>
                      <td>{s.label}</td>
                      <td>{s.actual}</td>
                      <td className={s.call.side === "buy" ? "pos" : "neg"}>
                        {s.call.side === "buy" ? "BUY ▲" : "SELL ▼"} {Math.round(s.call.probability * 100)}%
                        {s.call.confidence === "low" && <small className="muted"> lean</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {features.calls && !features.scenarios && !released && (
            <button className="btn ghost small" onClick={() => setTab("plans")}>Scenario playbooks are on Elite</button>
          )}
          {item.stats && item.stats.samples > 0 && (
            <p className="muted small">
              {item.stats.samples} past releases measured
              {item.stats.hitRate1m !== null && ` · first-minute hit rate ${Math.round(item.stats.hitRate1m * 100)}%`}
              {` · avg first-minute move ${item.stats.avgAbsMove1m.toFixed(2)}`}
            </p>
          )}
          {!item.eventKey && <p className="muted small">No direction model for this event.</p>}
        </div>
      )}
    </article>
  );
}

export function NewsScreen() {
  const news = useNews();
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [filter, setFilter] = useState<"upcoming" | "all">("upcoming");
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  const items = (news?.items ?? []).filter((i) => filter === "all" || i.time >= now - 6 * 3600);
  const byDay = new Map<string, NewsItem[]>();
  for (const i of items) {
    const d = dayFmt.format(i.time * 1000);
    byDay.set(d, [...(byDay.get(d) ?? []), i]);
  }
  const next = items.find((i) => i.actual === null && i.time >= now && i.impact === "high");

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>USD News</h1>
        <div className="seg small">
          <button className={filter === "upcoming" ? "active" : ""} onClick={() => setFilter("upcoming")}>Upcoming</button>
          <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>Week</button>
        </div>
      </header>
      {next && (
        <section className="card next-event">
          <small className="muted">Next high-impact release</small>
          <b>{next.title}</b>
          <span className="big">{countdown(next.time - now)}</span>
          <small className="muted">The XAUUSD BUY or SELL call appears here the second the number prints.</small>
        </section>
      )}
      {!news && <p className="muted pad">Loading calendar…</p>}
      {[...byDay.entries()].map(([day, rows]) => (
        <section key={day}>
          <div className="news-day">{day}</div>
          {rows.map((r) => <Row key={r.id} item={r} now={now} features={news!.features} />)}
        </section>
      ))}
      <p className="muted small pad">
        Calls are probabilities from the surprise versus forecast and how gold reacted to past releases. Spreads widen and price can whipsaw
        at release; the first minute often reverses. Not financial advice.
      </p>
    </div>
  );
}
