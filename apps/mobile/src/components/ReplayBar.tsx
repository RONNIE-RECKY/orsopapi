import { useAccount } from "../state/paper";
import { REPLAY_SPEEDS, type ReplayControls } from "../state/useReplay";
import { Icon } from "./Icon";

export function ReplayBar({ r }: { r: ReplayControls }) {
  const snap = useAccount(r.account);
  const pnl = snap.equity - 10_000;
  const current = r.visible[r.visible.length - 1];
  if (r.phase === "picking") {
    return (
      <div className="replay-bar picking">
        <span>Tap a bar to start the replay</span>
        <button className="btn ghost small" onClick={r.exit}>Cancel</button>
      </div>
    );
  }
  return (
    <div className="replay-bar">
      <button className="icon-btn" onClick={r.phase === "playing" ? r.pause : r.play} aria-label={r.phase === "playing" ? "Pause" : "Play"}>
        <Icon name={r.phase === "playing" ? "pause" : "play"} size={18} />
      </button>
      <button className="icon-btn" onClick={r.step} aria-label="Step forward" disabled={r.phase === "playing"}>
        <Icon name="step" size={18} />
      </button>
      <select value={r.speed} onChange={(e) => r.setSpeed(Number(e.target.value))} aria-label="Replay speed">
        {REPLAY_SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
      </select>
      <div className="replay-info">
        <span>{current ? new Date(current.time * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}</span>
        <small className="muted">{r.barsLeft} bars left</small>
      </div>
      <span className={pnl >= 0 ? "pos" : "neg"}>{pnl >= 0 ? "+" : "-"}${Math.abs(pnl).toFixed(2)}</span>
      <button className="icon-btn" onClick={r.exit} aria-label="Exit replay">
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}
