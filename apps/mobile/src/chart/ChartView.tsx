import { bollinger, ema, vwap, type Candle } from "@orso/core";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import type { IndicatorToggles } from "../state/store";
import { AnnotationLayer, type AnnotationGroup } from "./annotationLayer";
import { colors } from "./theme";

export interface ChartViewProps {
  candles: Candle[];
  version: number;
  barSeconds: number;
  precision: number;
  groups: AnnotationGroup[];
  indicators: IndicatorToggles;
  /** Called with a bar time when the user taps the chart (used to pick a replay start). */
  onTap?: (time: number) => void;
  /** Changes when the series identity changes (symbol/timeframe/replay), forcing a full reset. */
  seriesKey: string;
}

const t = (s: number) => s as UTCTimestamp;

function line(values: number[], candles: Candle[]): LineData<Time>[] {
  const out: LineData<Time>[] = [];
  for (let i = 0; i < candles.length; i++) {
    const v = values[i]!;
    if (Number.isFinite(v)) out.push({ time: t(candles[i]!.time), value: v });
  }
  return out;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
const dayFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function ChartView(props: ChartViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi>(undefined);
  const series = useRef<{
    candles: ISeriesApi<"Candlestick">;
    volume: ISeriesApi<"Histogram">;
    ema20: ISeriesApi<"Line">;
    ema50: ISeriesApi<"Line">;
    vwap: ISeriesApi<"Line">;
    bbUpper: ISeriesApi<"Line">;
    bbLower: ISeriesApi<"Line">;
  }>(undefined);
  const layer = useRef(new AnnotationLayer());
  const loaded = useRef<{ key: string; length: number; firstTime: number }>({ key: "", length: 0, firstTime: 0 });
  const onTap = useRef(props.onTap);
  onTap.current = props.onTap;

  useEffect(() => {
    const chart = createChart(host.current!, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: colors.bg },
        textColor: colors.muted,
        fontSize: 10,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Inter', sans-serif",
        attributionLogo: false,
      },
      grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: colors.border, scaleMargins: { top: 0.08, bottom: 0.12 } },
      timeScale: {
        borderColor: colors.border,
        timeVisible: true,
        rightOffset: 12,
        barSpacing: 7,
        tickMarkFormatter: (time: Time, type: number) => {
          const d = new Date((time as number) * 1000);
          return type <= 2 ? dayFmt.format(d) : timeFmt.format(d);
        },
      },
      localization: {
        timeFormatter: (time: Time) => `${dayFmt.format(new Date((time as number) * 1000))} ${timeFmt.format(new Date((time as number) * 1000))}`,
      },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: colors.up,
      downColor: colors.down,
      borderVisible: false,
      wickUpColor: colors.up,
      wickDownColor: colors.down,
    });
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    const mk = (color: string, style: LineStyle = LineStyle.Solid) =>
      chart.addSeries(LineSeries, { color, lineWidth: 1, lineStyle: style, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    series.current = {
      candles,
      volume,
      ema20: mk(colors.amber),
      ema50: mk(colors.violet),
      vwap: mk(colors.cyan, LineStyle.Dashed),
      bbUpper: mk("rgba(135,148,176,0.6)"),
      bbLower: mk("rgba(135,148,176,0.6)"),
    };
    candles.attachPrimitive(layer.current);
    chart.subscribeClick((p) => {
      if (p.time !== undefined) onTap.current?.(p.time as number);
    });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = undefined;
      series.current = undefined;
      loaded.current = { key: "", length: 0, firstTime: 0 };
    };
  }, []);

  // Price data and indicators.
  useEffect(() => {
    const s = series.current;
    const chart = chartRef.current;
    if (!s || !chart) return;
    const c = props.candles;
    const minMove = 1 / 10 ** props.precision;
    s.candles.applyOptions({ priceFormat: { type: "price", precision: props.precision, minMove } });

    const prev = loaded.current;
    const sameSeries = prev.key === props.seriesKey && c.length > 0 && prev.firstTime === c[0]!.time;
    const incremental = sameSeries && (c.length === prev.length || c.length === prev.length + 1);
    const last = c[c.length - 1];

    if (incremental && last) {
      s.candles.update({ time: t(last.time), open: last.open, high: last.high, low: last.low, close: last.close });
      s.volume.update({ time: t(last.time), value: last.volume, color: last.close >= last.open ? "rgba(38,194,129,0.35)" : "rgba(240,67,90,0.35)" });
    } else {
      s.candles.setData(c.map((b) => ({ time: t(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));
      s.volume.setData(
        c.map((b) => ({ time: t(b.time), value: b.volume, color: b.close >= b.open ? "rgba(38,194,129,0.35)" : "rgba(240,67,90,0.35)" })),
      );
      if (prev.key !== props.seriesKey) chart.timeScale().scrollToRealTime();
    }
    loaded.current = { key: props.seriesKey, length: c.length, firstTime: c[0]?.time ?? 0 };

    const ind = props.indicators;
    const closes = c.map((b) => b.close);
    s.volume.applyOptions({ visible: ind.volume });
    s.ema20.setData(ind.ema20 ? line(ema(closes, 20), c) : []);
    s.ema50.setData(ind.ema50 ? line(ema(closes, 50), c) : []);
    s.vwap.setData(ind.vwap ? line(vwap(c), c) : []);
    if (ind.bollinger) {
      const bb = bollinger(closes, 20, 2);
      s.bbUpper.setData(line(bb.upper, c));
      s.bbLower.setData(line(bb.lower, c));
    } else {
      s.bbUpper.setData([]);
      s.bbLower.setData([]);
    }
    layer.current.setData(c.map((b) => b.time), props.barSeconds, props.precision);
  }, [props.candles, props.version, props.seriesKey, props.precision, props.barSeconds, props.indicators]);

  useEffect(() => {
    layer.current.setGroups(props.groups);
  }, [props.groups]);

  return <div ref={host} className="chart-host" />;
}
