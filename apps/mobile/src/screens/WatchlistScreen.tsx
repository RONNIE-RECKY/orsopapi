import { useEffect, useState } from "react";
import { useServices, useSymbols } from "../api/services";
import { Icon } from "../components/Icon";
import { Sparkline } from "../components/Sparkline";
import { useStore } from "../state/store";

interface Row {
  closes: number[];
  last?: number;
  change?: number;
}

function useWatchRows(symbols: string[]): Record<string, Row> {
  const { api, stream } = useServices();
  const [rows, setRows] = useState<Record<string, Row>>({});

  useEffect(() => {
    let alive = true;
    for (const sym of symbols) {
      api
        .candles(sym, "1h", 25)
        .then((c) => {
          if (!alive || !c.length) return;
          const closes = c.map((x) => x.close);
          setRows((r) => ({ ...r, [sym]: { closes, last: closes.at(-1), change: ((closes.at(-1)! - c[0]!.open) / c[0]!.open) * 100 } }));
        })
        .catch(() => {});
    }
    const unsubs = symbols.map((sym) =>
      stream.subscribe(sym, (t) =>
        setRows((r) => {
          const row = r[sym];
          if (!row?.closes.length) return r;
          const base = row.closes[0]!;
          const closes = [...row.closes.slice(0, -1), t.price];
          return { ...r, [sym]: { closes, last: t.price, change: ((t.price - base) / base) * 100 } };
        }),
      ),
    );
    return () => {
      alive = false;
      unsubs.forEach((u) => u());
    };
  }, [api, stream, symbols.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  return rows;
}

export function WatchlistScreen() {
  const watchlist = useStore((s) => s.watchlist);
  const openChart = useStore((s) => s.openChart);
  const toggleWatch = useStore((s) => s.toggleWatch);
  const { rows: symbols, error } = useSymbols();
  const rows = useWatchRows(watchlist);
  const [adding, setAdding] = useState(false);
  const info = (s: string) => symbols.find((x) => x.symbol === s);

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>Watchlist</h1>
        <button className="icon-btn" onClick={() => setAdding(!adding)} aria-label="Add symbols">
          <Icon name={adding ? "close" : "plus"} />
        </button>
      </header>
      {error && <div className="error pad">Can't reach the server: {error}</div>}
      {adding && (
        <div className="add-list">
          {symbols.filter((s) => !watchlist.includes(s.symbol)).map((s) => (
            <button key={s.symbol} className="chip" onClick={() => toggleWatch(s.symbol)}>+ {s.symbol}</button>
          ))}
        </div>
      )}
      <div className="watch-head muted">
        <span>Symbol</span>
        <span>24h</span>
        <span>Last / Chg</span>
      </div>
      <ul className="watch-list">
        {watchlist.map((sym) => {
          const r = rows[sym];
          const i = info(sym);
          const p = i?.pricePrecision ?? 2;
          return (
            <li key={sym}>
              <button className="watch-row" onClick={() => openChart(sym)}>
                <span className={`badge ${i?.assetClass ?? ""}`}>{sym.slice(0, 1)}</span>
                <span className="grow">
                  <b>{sym}</b>
                  <small className="muted">{i?.name ?? ""}</small>
                </span>
                <Sparkline values={r?.closes ?? []} />
                <span className="watch-price">
                  <b>{r?.last !== undefined ? r.last.toLocaleString("en-US", { minimumFractionDigits: p, maximumFractionDigits: p }) : "—"}</b>
                  <small className={(r?.change ?? 0) >= 0 ? "pos" : "neg"}>
                    {r?.change !== undefined ? `${r.change >= 0 ? "+" : ""}${r.change.toFixed(2)}%` : ""}
                  </small>
                </span>
              </button>
              {adding && (
                <button className="icon-btn remove" onClick={() => toggleWatch(sym)} aria-label={`Remove ${sym}`}>
                  <Icon name="trash" size={16} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
