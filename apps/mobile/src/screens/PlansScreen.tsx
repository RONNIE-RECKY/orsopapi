import { useEffect, useState } from "react";
import type { Plan } from "../api/client";
import { refreshAccount, useAccount, useServices } from "../api/services";
import { toast } from "../components/Toast";
import { useStore } from "../state/store";

export function PlansScreen() {
  const { api } = useServices();
  const account = useAccount();
  const setTab = useStore((s) => s.setTab);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [billing, setBilling] = useState(false);
  const [busy, setBusy] = useState<string>();

  useEffect(() => {
    api.plans().then((r) => {
      setPlans(r.plans);
      setBilling(r.billingEnabled);
    }).catch(() => {});
    refreshAccount();
  }, [api]);

  const upgrade = async (id: "pro" | "elite") => {
    setBusy(id);
    try {
      const { url } = await api.checkout(id);
      window.location.href = url;
    } catch (e) {
      toast((e as Error).message);
      setBusy(undefined);
    }
  };

  const current = account?.user.plan ?? "free";
  return (
    <div className="screen">
      <header className="screen-head">
        <h1>Packages</h1>
        <button className="btn ghost small" onClick={() => setTab("menu")}>Done</button>
      </header>
      {account && (
        <p className="muted small pad">
          You're on <b>{account.plan.name}</b> · {account.usage.quantToday}/{account.usage.quantLimit} Quant analyses used today
        </p>
      )}
      {plans.map((p) => (
        <section key={p.id} className={`card plan ${p.id} ${p.id === current ? "current" : ""}`}>
          <div className="plan-head">
            <h3>{p.name}</h3>
            <div className="price">
              {p.priceUsdMonthly === 0 ? "Free" : <>${p.priceUsdMonthly}<small>/mo</small></>}
            </div>
          </div>
          <p className="muted small">{p.tagline}</p>
          <ul className="plan-features">
            {p.features.map((f) => <li key={f}>{f}</li>)}
          </ul>
          {p.id === current ? (
            <div className="btn ghost disabled-look">Current plan</div>
          ) : p.id !== "free" ? (
            <button className="btn primary" disabled={!billing || busy !== undefined} onClick={() => void upgrade(p.id as "pro" | "elite")}>
              {busy === p.id ? "Opening checkout…" : billing ? `Upgrade to ${p.name}` : "Payments not set up on this server"}
            </button>
          ) : null}
        </section>
      ))}
      <p className="muted small pad">
        Subscriptions renew monthly and can be cancelled any time. Win rates shown in the app are measured on past data and are not a promise
        of future results.
      </p>
    </div>
  );
}
