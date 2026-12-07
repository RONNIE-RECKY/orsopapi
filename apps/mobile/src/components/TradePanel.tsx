import { quantityForNotional, type TradePlan } from "@orso/core";
import { useState } from "react";
import { haptic } from "../api/notify";
import { useAccount, type PaperAccount } from "../state/paper";
import { useStore } from "../state/store";
import { toast } from "./Toast";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function TradePanel({ account, symbol, price, precision }: { account: PaperAccount; symbol: string; price?: number; precision: number }) {
  const snap = useAccount(account);
  const notional = useStore((s) => s.settings.paperNotional);
  const update = useStore((s) => s.updateSettings);
  const [editing, setEditing] = useState(false);
  const pos = snap.positions.find((p) => p.symbol === symbol);
  const orders = snap.orders.filter((o) => o.symbol === symbol);
  const pnl = pos && price !== undefined ? (price - pos.avgPrice) * pos.quantity : 0;

  const market = (side: "buy" | "sell") => {
    if (price === undefined) return;
    try {
      const fills = account.place({ symbol, side, type: "market", quantity: quantityForNotional(notional, price) });
      const f = fills[0];
      if (f) toast(`Paper: ${side === "buy" ? "bought" : "sold"} ${f.quantity.toPrecision(4)} ${symbol} at ${f.price.toFixed(precision)}`);
      void haptic("medium");
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="trade-panel">
      {(pos || orders.length > 0) && (
        <div className="position-row">
          {pos && (
            <>
              <span className={pos.quantity > 0 ? "pos" : "neg"}>{pos.quantity > 0 ? "Long" : "Short"} {Math.abs(pos.quantity).toPrecision(4)}</span>
              <span className="muted">@ {pos.avgPrice.toFixed(precision)}</span>
              <span className={pnl >= 0 ? "pos" : "neg"}>{pnl >= 0 ? "+" : ""}{money(pnl)}</span>
              <button className="btn ghost small" onClick={() => account.close(symbol)}>Close</button>
            </>
          )}
          {orders.map((o) => (
            <span key={o.id} className="order-chip">
              {o.type} {o.side} @ {o.price?.toFixed(precision)}
              <button aria-label="Cancel order" onClick={() => account.cancel(o.id)}>×</button>
            </span>
          ))}
        </div>
      )}
      <div className="order-row">
        <button className="btn sell" onClick={() => market("sell")} disabled={price === undefined}>
          Sell<small>Market</small>
        </button>
        {editing ? (
          <input
            className="notional-input"
            type="number"
            inputMode="decimal"
            autoFocus
            defaultValue={notional}
            onBlur={(e) => {
              const v = Number(e.target.value);
              if (v > 0) update({ paperNotional: v });
              setEditing(false);
            }}
            aria-label="Order size in dollars"
          />
        ) : (
          <button className="notional" onClick={() => setEditing(true)} aria-label="Edit order size">
            {money(notional)}
            <small>Equity {money(snap.equity)}</small>
          </button>
        )}
        <button className="btn buy" onClick={() => market("buy")} disabled={price === undefined}>
          Buy<small>Market</small>
        </button>
      </div>
    </div>
  );
}

/** Place a Quant trade plan as a limit entry with bracket exits on the given account. */
export function placePlan(account: PaperAccount, symbol: string, plan: TradePlan, notional: number): void {
  const t1 = plan.targets[0];
  account.place({
    symbol,
    side: plan.direction === "long" ? "buy" : "sell",
    type: "limit",
    price: plan.entry,
    quantity: quantityForNotional(notional, plan.entry),
    stopLoss: plan.stop,
    takeProfit: t1?.price,
  });
  toast(`Paper limit ${plan.direction} @ ${plan.entry} with stop ${plan.stop}${t1 ? ` and target ${t1.price}` : ""}`);
}
