import { riskReward, type TradePlan } from "@orso/core";

export function TradePlanCard({ plan, precision, onUse }: { plan: TradePlan; precision: number; onUse?: () => void }) {
  const f = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: precision, maximumFractionDigits: precision });
  const rr = riskReward(plan);
  return (
    <div className={`plan ${plan.direction}`}>
      <div className="plan-head">
        <span className="plan-dir">{plan.direction.toUpperCase()}</span>
        {rr !== null && <span className="plan-rr">R:R {rr.toFixed(2)}</span>}
      </div>
      <div className="plan-grid">
        <span>Entry</span><b>{f(plan.entry)}</b>
        <span>Stop</span><b className="neg">{f(plan.stop)}</b>
        {plan.targets.map((t) => (
          <FragmentRow key={t.label + t.price} label={t.label} value={f(t.price)} />
        ))}
      </div>
      {plan.steps.length > 0 && (
        <ol className="plan-steps">
          {plan.steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
      <div className="plan-invalid">Invalid: {plan.invalidation}</div>
      {onUse && (
        <button className="btn ghost small" onClick={onUse}>
          Place as paper order
        </button>
      )}
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <span>{label}</span>
      <b className="pos">{value}</b>
    </>
  );
}
