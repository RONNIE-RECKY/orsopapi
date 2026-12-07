import type { Timeframe } from "@orso/core";
import { useEffect, useState } from "react";
import { ApiError, type SignalReport } from "../api/client";
import { useAccount, useServices } from "../api/services";
import { useStore } from "../state/store";

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * The best active rule-based setup on this chart with its walk-forward stats.
 * Refreshes when a new bar opens.
 */
export function SignalPill({ symbol, timeframe, precision, barTime }: { symbol: string; timeframe: Timeframe; precision: number; barTime?: number }) {
  const { api } = useServices();
  const account = useAccount();
  const setTab = useStore((s) => s.setTab);
  const [report, setReport] = useState<SignalReport | null>(null);
  const [open, setOpen] = useState(false);
  const allowed = account?.plan.signals ?? false;

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    api
      .signals(symbol, timeframe)
      .then((r) => alive && setReport(r))
      .catch((e) => alive && !(e instanceof ApiError && e.upgrade) && setReport(null));
    return () => {
      alive = false;
    };
  }, [api, symbol, timeframe, barTime, allowed]);

  if (!account) return null;
  if (!allowed) {
    return (
      <button className="signal-pill locked" onClick={() => setTab("plans")}>
        Signals · Pro
      </button>
    );
  }
  if (!report) return null;
  const best = report.setups[0];
  const fmt = (n: number) => n.toFixed(precision);
  const bt = report.backtest.overall;
  return (
    <div className={`signal-pill ${best ? best.direction : "none"} ${open ? "open" : ""}`}>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        {best ? (
          <>
            <b>{best.direction === "long" ? "▲" : "▼"} {best.name}</b> · score {best.score}
            {best.stats && best.stats.trades >= 10 && <> · {pct(best.stats.winRate)} win ({best.stats.trades})</>}
          </>
        ) : (
          <>No A-grade setup · stand aside</>
        )}
      </button>
      {open && (
        <div className="signal-detail">
          {best && (
            <>
              <div>Entry {fmt(best.entry)} · Stop {fmt(best.stop)} · Target {fmt(best.target)} · {best.rr.toFixed(1)}R</div>
              <ul>{best.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </>
          )}
          <div className="muted small">
            Walk-forward test on {report.backtest.bars} bars, HTF trend {report.htfTrend}: {bt.trades} trades, {pct(bt.winRate)} win,
            expectancy {bt.expectancy.toFixed(2)}R, PF {Number.isFinite(bt.profitFactor) ? bt.profitFactor.toFixed(2) : "∞"}, max DD {bt.maxDrawdownR.toFixed(1)}R.
            Past results don't guarantee future ones.
          </div>
        </div>
      )}
    </div>
  );
}
