import { useEffect, useState } from "react";
import { useServices } from "../api/services";

/**
 * Feed freshness: how far behind the provider's own timestamp ticks arrive here,
 * and a stale warning when no tick has come for a while (market closed or feed down).
 */
export function LiveBadge({ simulated }: { simulated: boolean }) {
  const { stream } = useServices();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, []);
  const h = stream.health;
  const age = h.lastTickAt ? Date.now() - h.lastTickAt : Infinity;
  let cls = "live";
  let text: string;
  if (!h.connected) {
    cls = "down";
    text = "Offline";
  } else if (age > 15_000) {
    cls = "stale";
    text = h.lastTickAt ? `No ticks ${Math.round(age / 1000)}s` : "Waiting…";
  } else {
    text = h.latencyMs === null ? "Live" : `Live · ${h.latencyMs < 1000 ? `${Math.round(h.latencyMs)}ms` : `${(h.latencyMs / 1000).toFixed(1)}s`}`;
    if (h.latencyMs !== null && h.latencyMs > 1000) cls = "stale";
  }
  return (
    <span className={`live-badge ${cls}`} title="Delay from the data provider's timestamp to this device">
      <i />
      {simulated ? "Sim" : text}
    </span>
  );
}
