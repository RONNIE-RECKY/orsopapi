import { useState } from "react";
import { useSymbols } from "../api/services";
import { Icon } from "./Icon";

export function SymbolSheet({ onPick, onClose }: { onPick(symbol: string): void; onClose(): void }) {
  const { rows, error } = useSymbols();
  const [q, setQ] = useState("");
  const filtered = rows.filter((r) => `${r.symbol} ${r.name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="overlay" onClick={onClose}>
      <div className="picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Choose symbol">
        <div className="picker-head">
          <input autoFocus placeholder="Search symbols" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search symbols" />
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        {error && <div className="error">{error}</div>}
        <div className="picker-list">
          {filtered.map((r) => (
            <button key={r.symbol} className="picker-row" onClick={() => onPick(r.symbol)}>
              <span className={`badge ${r.assetClass}`}>{r.symbol.slice(0, 1)}</span>
              <span className="grow">
                <b>{r.symbol}</b>
                <small className="muted">{r.name}</small>
              </span>
              <small className="muted">{r.assetClass}{r.provider === "simulated" ? " · sim" : ""}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
