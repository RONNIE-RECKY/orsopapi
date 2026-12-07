import { useEffect, useRef } from "react";
import { useStore } from "../state/store";
import { haptic, notify } from "./notify";
import { useServices } from "./services";
import { toast } from "../components/Toast";

/**
 * Watches live prices for every armed alert and fires once on the first cross.
 * Runs while the app is open; background delivery needs server-side push.
 */
export function useAlertMonitor(): void {
  const alerts = useStore((s) => s.alerts);
  const markTriggered = useStore((s) => s.markAlertTriggered);
  const { stream } = useServices();
  const lastPrice = useRef(new Map<string, number>());

  useEffect(() => {
    const armed = alerts.filter((a) => !a.triggeredAt);
    const symbols = [...new Set(armed.map((a) => a.symbol))];
    const unsubs = symbols.map((sym) =>
      stream.subscribe(sym, (t) => {
        const prev = lastPrice.current.get(sym);
        lastPrice.current.set(sym, t.price);
        for (const a of armed) {
          if (a.symbol !== sym || a.triggeredAt) continue;
          const crossed = a.direction === "above"
            ? prev !== undefined && prev < a.price && t.price >= a.price
            : prev !== undefined && prev > a.price && t.price <= a.price;
          if (!crossed) continue;
          a.triggeredAt = Date.now();
          markTriggered(a.id, a.triggeredAt);
          const msg = `${sym} ${a.direction === "above" ? "rose above" : "fell below"} ${a.price}${a.note ? ` · ${a.note}` : ""}`;
          toast(msg);
          void haptic("heavy");
          void notify("Price alert", msg);
        }
      }),
    );
    return () => unsubs.forEach((u) => u());
  }, [alerts, stream, markTriggered]);
}
