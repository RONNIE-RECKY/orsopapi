import { useState } from "react";
import { requestNotificationPermission } from "../api/notify";
import { useServices, useSymbols } from "../api/services";
import { Icon } from "../components/Icon";
import { useStore } from "../state/store";

export function AlertsScreen() {
  const alerts = useStore((s) => s.alerts);
  const addAlert = useStore((s) => s.addAlert);
  const removeAlert = useStore((s) => s.removeAlert);
  const current = useStore((s) => s.symbol);
  const { rows } = useSymbols();
  const { api } = useServices();
  const [symbol, setSymbol] = useState(current);
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();

  const create = async () => {
    const value = Number(price);
    if (!(value > 0)) {
      setError("Enter a price above zero.");
      return;
    }
    setError(undefined);
    try {
      // Direction follows where the target sits relative to the current price.
      const c = await api.candles(symbol, "1m", 10);
      const last = c.at(-1)?.close;
      if (last === undefined) throw new Error("no price yet");
      addAlert({ symbol, price: value, direction: value >= last ? "above" : "below", note: note.trim() });
      setPrice("");
      setNote("");
      void requestNotificationPermission();
    } catch (e) {
      setError(`Couldn't create alert: ${(e as Error).message}`);
    }
  };

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>Alerts</h1>
      </header>
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label>
          Symbol
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            {(rows.length ? rows.map((r) => r.symbol) : [current]).map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>
          Price
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 3646.25" />
        </label>
        <label>
          Note (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Retest of supply" maxLength={80} />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="btn primary" type="submit"><Icon name="bell" size={16} /> Create alert</button>
        <p className="muted small">Alerts fire while the app is open.</p>
      </form>
      <ul className="alert-list">
        {alerts.length === 0 && <li className="muted pad">No alerts yet.</li>}
        {[...alerts].reverse().map((a) => (
          <li key={a.id} className={`alert-row ${a.triggeredAt ? "done" : ""}`}>
            <span className="grow">
              <b>{a.symbol}</b> {a.direction === "above" ? "crosses above" : "crosses below"} <b>{a.price}</b>
              {a.note && <small className="muted"> · {a.note}</small>}
              <small className="muted block">
                {a.triggeredAt ? `Triggered ${new Date(a.triggeredAt).toLocaleString()}` : "Armed"}
              </small>
            </span>
            <button className="icon-btn" onClick={() => removeAlert(a.id)} aria-label="Delete alert">
              <Icon name="trash" size={16} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
