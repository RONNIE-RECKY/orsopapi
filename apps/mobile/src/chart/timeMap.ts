/**
 * Maps arbitrary unix times (including times between bars and after the last bar)
 * to fractional logical bar indexes, so drawings can sit between bars and project
 * scenarios into the future where the chart has no data yet.
 */
export class TimeMap {
  constructor(private readonly times: readonly number[], private readonly barSeconds: number) {}

  get length(): number {
    return this.times.length;
  }

  toLogical(t: number): number | null {
    const n = this.times.length;
    if (n === 0) return null;
    const first = this.times[0]!;
    const last = this.times[n - 1]!;
    if (t >= last) return n - 1 + (t - last) / this.barSeconds;
    if (t <= first) return (t - first) / this.barSeconds;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.times[mid]! <= t) lo = mid;
      else hi = mid;
    }
    const a = this.times[lo]!;
    const b = this.times[hi]!;
    return lo + (b === a ? 0 : (t - a) / (b - a));
  }
}
