import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import { riskReward, type ChartAnnotations, type LevelKind, type VolumeProfile, type ZoneKind } from "@orso/core";
import { colors } from "./theme";
import { TimeMap } from "./timeMap";

export interface AnnotationGroup {
  id: string;
  source: "quant" | "auto";
  annotations: ChartAnnotations;
  /** Volume profile histogram drawn against the right edge. */
  profile?: VolumeProfile | null;
}

type Ctx = CanvasRenderingContext2D;

const LEVEL_STYLE: Record<LevelKind, { color: string; dash: number[] }> = {
  buyside_liquidity: { color: colors.cyan, dash: [] },
  sellside_liquidity: { color: colors.cyan, dash: [] },
  session_high: { color: colors.accent, dash: [6, 4] },
  session_low: { color: colors.accent, dash: [6, 4] },
  support: { color: colors.up, dash: [4, 4] },
  resistance: { color: colors.down, dash: [4, 4] },
  open: { color: colors.muted, dash: [2, 3] },
  entry: { color: colors.text, dash: [] },
  stop: { color: colors.down, dash: [] },
  target: { color: colors.up, dash: [] },
  poc: { color: colors.accent, dash: [] },
  value_area_high: { color: colors.violet, dash: [3, 3] },
  value_area_low: { color: colors.violet, dash: [3, 3] },
  other: { color: colors.violet, dash: [4, 4] },
};

const ZONE_COLOR: Record<ZoneKind, string> = {
  bullish_fvg: colors.up,
  bearish_fvg: colors.pink,
  supply: colors.pink,
  demand: colors.up,
  bullish_order_block: colors.up,
  bearish_order_block: colors.pink,
  target: colors.up,
  risk: colors.down,
  other: colors.violet,
};

function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function label(ctx: Ctx, text: string, x: number, y: number, color: string, align: CanvasTextAlign = "left", pill = false) {
  ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  ctx.textAlign = align;
  ctx.textBaseline = "bottom";
  if (pill) {
    const w = ctx.measureText(text).width + 8;
    const left = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    ctx.fillStyle = alpha(colors.bg, 0.85);
    ctx.strokeStyle = alpha(color, 0.7);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(left, y - 14, w, 14, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, align === "right" ? x - 4 : align === "center" ? x : x + 4, y - 2);
    return;
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y - 2);
}

function arrowHead(ctx: Ctx, fromX: number, fromY: number, toX: number, toY: number, color: string) {
  const ang = Math.atan2(toY - fromY, toX - fromX);
  const s = 7;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - s * Math.cos(ang - 0.45), toY - s * Math.sin(ang - 0.45));
  ctx.lineTo(toX - s * Math.cos(ang + 0.45), toY - s * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();
}

interface PendingLabel {
  text: string;
  y: number;
  color: string;
  pill: boolean;
}

/**
 * Resolve vertical collisions in a column of labels: labels at (nearly) the same
 * price merge into one, the rest are pushed apart so none overlap.
 */
export function layoutLabels(labels: PendingLabel[], gap = 13): PendingLabel[] {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  const merged: PendingLabel[] = [];
  for (const l of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.y - l.y) < 1.5 && !prev.pill && !l.pill) {
      prev.text = `${prev.text} · ${l.text}`;
    } else {
      merged.push({ ...l });
    }
  }
  for (let i = 1; i < merged.length; i++) {
    const prev = merged[i - 1]!;
    const cur = merged[i]!;
    if (cur.y - prev.y < gap) cur.y = prev.y + gap;
  }
  return merged;
}

/**
 * Series primitive that renders AI and auto-detected annotations. Zones draw
 * behind the candles; lines, markers and labels draw on top.
 */
export class AnnotationLayer implements ISeriesPrimitive<Time> {
  private chart?: IChartApi;
  private series?: ISeriesApi<SeriesType>;
  private requestUpdate?: () => void;
  private groups: AnnotationGroup[] = [];
  private timeMap = new TimeMap([], 60);
  private precision = 2;
  private readonly views: IPrimitivePaneView[];

  constructor() {
    const self = this;
    const background: IPrimitivePaneRenderer = {
      draw: () => {},
      drawBackground: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => self.drawZones(context, mediaSize.width)),
    };
    const foreground: IPrimitivePaneRenderer = {
      draw: (target) => target.useMediaCoordinateSpace(({ context, mediaSize }) => self.drawForeground(context, mediaSize.width)),
    };
    this.views = [{ renderer: () => background, zOrder: () => "bottom" }, { renderer: () => foreground, zOrder: () => "top" }];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = undefined;
    this.series = undefined;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  setData(times: readonly number[], barSeconds: number, precision: number): void {
    this.timeMap = new TimeMap(times, barSeconds);
    this.precision = precision;
    this.requestUpdate?.();
  }

  setGroups(groups: AnnotationGroup[]): void {
    this.groups = groups;
    this.requestUpdate?.();
  }

  private x(time: number | null, width: number): number | null {
    if (time === null) return 0;
    const logical = this.timeMap.toLogical(time);
    if (logical === null || !this.chart) return null;
    const x = this.chart.timeScale().logicalToCoordinate(logical as Logical);
    return x === null ? null : Math.max(-10, Math.min(width + 10, x));
  }

  private y(price: number): number | null {
    return this.series?.priceToCoordinate(price) ?? null;
  }

  private fmt(p: number): string {
    return p.toLocaleString("en-US", { minimumFractionDigits: this.precision, maximumFractionDigits: this.precision });
  }

  /** Horizontal volume-at-price bars, buy/sell split, value area brighter. */
  private drawProfile(ctx: Ctx, vp: VolumeProfile, width: number): void {
    const maxVol = Math.max(...vp.rows.map((r) => r.volume));
    if (!(maxVol > 0)) return;
    const span = Math.min(160, width * 0.28);
    const right = width - 2;
    for (const r of vp.rows) {
      const yTop = this.y(r.high);
      const yBot = this.y(r.low);
      if (yTop === null || yBot === null) continue;
      const h = Math.max(1, Math.abs(yBot - yTop) - 1);
      const top = Math.min(yTop, yBot) + 0.5;
      const len = (r.volume / maxVol) * span;
      const buyLen = r.volume > 0 ? (r.buyVolume / r.volume) * len : 0;
      const inVa = r.low >= vp.val - 1e-9 && r.high <= vp.vah + 1e-9;
      const a = inVa ? 0.32 : 0.14;
      ctx.fillStyle = alpha(colors.up, a);
      ctx.fillRect(right - len, top, buyLen, h);
      ctx.fillStyle = alpha(colors.down, a);
      ctx.fillRect(right - len + buyLen, top, len - buyLen, h);
    }
  }

  private drawZones(ctx: Ctx, width: number): void {
    for (const g of this.groups) {
      if (g.profile) this.drawProfile(ctx, g.profile, width);
      const muted = g.source === "auto";
      for (const z of g.annotations.zones) {
        const x1 = this.x(z.from_time, width);
        const x2 = z.to_time === null ? width : this.x(z.to_time, width);
        const y1 = this.y(z.top);
        const y2 = this.y(z.bottom);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        const color = ZONE_COLOR[z.kind];
        ctx.fillStyle = alpha(color, muted ? 0.08 : 0.16);
        ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
        if (!muted) {
          ctx.strokeStyle = alpha(color, 0.5);
          ctx.lineWidth = 1;
          ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, y2 - y1 - 1);
        }
      }
      const plan = g.annotations.trade_plan;
      if (plan) this.drawPlanBoxes(ctx, plan, width);
    }
  }

  private drawPlanBoxes(ctx: Ctx, plan: NonNullable<ChartAnnotations["trade_plan"]>, width: number) {
    const x1 = this.chart?.timeScale().logicalToCoordinate((this.timeMap.length - 1) as Logical) ?? null;
    if (x1 === null) return;
    const left = Math.max(0, x1 + 4);
    const right = width - 4;
    const yEntry = this.y(plan.entry);
    const yStop = this.y(plan.stop);
    const t1 = plan.targets[0];
    const yT = t1 ? this.y(t1.price) : null;
    if (yEntry === null || yStop === null) return;
    ctx.fillStyle = alpha(colors.down, 0.18);
    ctx.fillRect(left, Math.min(yEntry, yStop), right - left, Math.abs(yStop - yEntry));
    if (yT !== null) {
      ctx.fillStyle = alpha(colors.up, 0.16);
      ctx.fillRect(left, Math.min(yEntry, yT), right - left, Math.abs(yT - yEntry));
    }
  }

  private drawForeground(ctx: Ctx, width: number): void {
    const right: PendingLabel[] = [];
    for (const g of this.groups) {
      const muted = g.source === "auto";
      const a = g.annotations;

      for (const z of a.zones) {
        if (muted || !z.label) continue;
        const x1 = this.x(z.from_time, width);
        const y1 = this.y(z.top);
        if (x1 === null || y1 === null) continue;
        label(ctx, z.label, Math.max(4, x1 + 4), y1 + 13, ZONE_COLOR[z.kind]);
      }

      for (const l of a.levels) {
        const y = this.y(l.price);
        if (y === null) continue;
        const style = LEVEL_STYLE[l.kind];
        const x0 = l.from_time === null ? 0 : this.x(l.from_time, width) ?? 0;
        ctx.strokeStyle = alpha(style.color, muted ? 0.45 : 0.9);
        ctx.lineWidth = 1;
        ctx.setLineDash(style.dash);
        ctx.beginPath();
        ctx.moveTo(x0, Math.round(y) + 0.5);
        ctx.lineTo(width, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        right.push({ text: `${l.label} (${this.fmt(l.price)})`, y, color: alpha(style.color, muted ? 0.7 : 1), pill: false });
      }

      for (const p of a.paths) {
        const pts = p.points
          .map((pt) => ({ x: this.x(pt.time, width), y: this.y(pt.price) }))
          .filter((pt): pt is { x: number; y: number } => pt.x !== null && pt.y !== null);
        if (pts.length < 2) continue;
        const color = p.kind === "bullish_scenario" ? colors.up : p.kind === "bearish_scenario" ? colors.text : colors.violet;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.setLineDash(p.kind === "trendline" ? [] : [5, 4]);
        ctx.beginPath();
        pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.stroke();
        ctx.setLineDash([]);
        const end = pts[pts.length - 1]!;
        const prev = pts[pts.length - 2]!;
        if (p.kind !== "trendline") arrowHead(ctx, prev.x, prev.y, end.x, end.y, color);
        if (p.label) {
          ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
          const half = ctx.measureText(p.label).width / 2 + 6;
          const lx = Math.min(width - half, Math.max(half, end.x));
          label(ctx, p.label, lx, end.y + (end.y > prev.y ? 18 : -4), color, "center", true);
        }
      }

      for (const m of a.markers) {
        const x = this.x(m.time, width);
        const y = this.y(m.price);
        if (x === null || y === null) continue;
        const color = m.kind === "bos" ? colors.accent : m.kind === "choch" ? colors.amber : m.kind === "sweep" ? colors.pink : colors.muted;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, m.label, x, y - 4, color, "center", !muted);
      }

      const plan = a.trade_plan;
      if (plan) {
        const rr = riskReward(plan);
        const yEntry = this.y(plan.entry);
        if (yEntry !== null) {
          const head = `${plan.direction.toUpperCase()}${rr ? ` · R:R ${rr.toFixed(2)}` : ""}`;
          right.push({ text: head, y: yEntry, color: plan.direction === "long" ? colors.up : colors.pink, pill: true });
        }
        const yStop = this.y(plan.stop);
        if (yStop !== null) {
          const pct = ((plan.stop - plan.entry) / plan.entry) * 100;
          right.push({ text: `Stop ${pct >= 0 ? "+" : ""}${pct.toFixed(2)}% · ${this.fmt(plan.stop)}`, y: yStop, color: colors.down, pill: false });
        }
        for (const t of plan.targets) {
          const yT = this.y(t.price);
          if (yT === null) continue;
          const pct = ((t.price - plan.entry) / plan.entry) * 100;
          right.push({ text: `${t.label} ${pct >= 0 ? "+" : ""}${pct.toFixed(2)}% · ${this.fmt(t.price)}`, y: yT, color: colors.up, pill: false });
        }
      }
    }

    // One right-hand column for every price label, laid out so nothing overlaps.
    for (const l of layoutLabels(right, 14)) label(ctx, l.text, width - 6, l.y, l.color, "right", l.pill);
  }
}
