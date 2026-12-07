import { ReplaySession, type Candle } from "@orso/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { PaperAccount } from "./paper";

export type ReplayPhase = "off" | "picking" | "paused" | "playing";
export const REPLAY_SPEEDS = [1, 2, 5, 10] as const;

export interface ReplayControls {
  phase: ReplayPhase;
  visible: Candle[];
  version: number;
  barsLeft: number;
  speed: number;
  account: PaperAccount;
  enter(): void;
  exit(): void;
  start(time: number): void;
  play(): void;
  pause(): void;
  step(): void;
  setSpeed(s: number): void;
}

/** Bar replay over a frozen copy of history, with its own paper account. */
export function useReplay(symbol: string, history: Candle[]): ReplayControls {
  const [phase, setPhase] = useState<ReplayPhase>("off");
  const [speed, setSpeed] = useState(1);
  const [version, setVersion] = useState(0);
  const session = useRef<ReplaySession>(undefined);
  const frozen = useRef<Candle[]>([]);
  const accountRef = useRef(new PaperAccount());

  const exit = useCallback(() => {
    session.current = undefined;
    setPhase("off");
  }, []);

  // Leaving the symbol ends the session.
  useEffect(exit, [symbol, exit]);

  const enter = useCallback(() => {
    frozen.current = history.map((c) => ({ ...c }));
    setPhase("picking");
  }, [history]);

  const start = useCallback((time: number) => {
    const data = frozen.current;
    if (data.length < 50) return;
    // Keep at least 30 bars before the start so indicators and structure have context.
    const minTime = data[30]!.time;
    session.current = ReplaySession.fromTime(data, Math.max(time, minTime));
    accountRef.current = new PaperAccount();
    accountRef.current.onBar(symbol, session.current.current());
    setPhase("paused");
    setVersion((v) => v + 1);
  }, [symbol]);

  const step = useCallback(() => {
    const s = session.current;
    if (!s) return;
    for (const bar of s.step(1)) accountRef.current.onBar(symbol, bar);
    if (s.state().finished) setPhase("paused");
    setVersion((v) => v + 1);
  }, [symbol]);

  useEffect(() => {
    if (phase !== "playing") return;
    const id = setInterval(step, 1000 / speed);
    return () => clearInterval(id);
  }, [phase, speed, step]);

  const s = session.current;
  return {
    phase,
    visible: s ? s.visible() : [],
    version,
    barsLeft: s ? s.state().barsLeft : 0,
    speed,
    account: accountRef.current,
    enter,
    exit,
    start,
    play: () => session.current && !session.current.state().finished && setPhase("playing"),
    pause: () => setPhase("paused"),
    step,
    setSpeed,
  };
}
