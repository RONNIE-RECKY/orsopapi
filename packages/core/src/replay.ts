import type { Candle } from "./types";

export interface ReplayState {
  /** Index of the last revealed bar. */
  cursor: number;
  total: number;
  barsLeft: number;
  finished: boolean;
}

/**
 * Bar-replay session over a historical series. The consumer renders `visible()`
 * and calls `step()` on a timer (play) or on demand (step forward).
 */
export class ReplaySession {
  private cursor: number;

  constructor(private readonly candles: readonly Candle[], startIndex: number) {
    if (candles.length === 0) throw new Error("replay needs data");
    this.cursor = Math.min(Math.max(startIndex, 0), candles.length - 1);
  }

  /** Start at the first bar at or after `time`. */
  static fromTime(candles: readonly Candle[], time: number): ReplaySession {
    let idx = candles.findIndex((c) => c.time >= time);
    if (idx < 0) idx = candles.length - 1;
    return new ReplaySession(candles, idx);
  }

  visible(): Candle[] {
    return this.candles.slice(0, this.cursor + 1);
  }

  current(): Candle {
    return this.candles[this.cursor]!;
  }

  /** Reveal the next `n` bars; returns the newly revealed bars. */
  step(n = 1): Candle[] {
    const end = Math.min(this.cursor + n, this.candles.length - 1);
    const revealed = this.candles.slice(this.cursor + 1, end + 1);
    this.cursor = end;
    return revealed;
  }

  back(n = 1): void {
    this.cursor = Math.max(0, this.cursor - n);
  }

  state(): ReplayState {
    return {
      cursor: this.cursor,
      total: this.candles.length,
      barsLeft: this.candles.length - 1 - this.cursor,
      finished: this.cursor >= this.candles.length - 1,
    };
  }
}
