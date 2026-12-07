import { analyzeStructure, TIMEFRAMES, volumeProfile, type TradePlan } from "@orso/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMarketData } from "../api/useMarketData";
import { useConnected, useSymbolInfo } from "../api/services";
import { LiveBadge } from "../components/LiveBadge";
import { SignalPill } from "../components/SignalPill";
import type { AnnotationGroup } from "../chart/annotationLayer";
import { structureToAnnotations } from "../chart/autoOverlay";
import { ChartView } from "../chart/ChartView";
import { Icon } from "../components/Icon";
import { QuantSheet } from "../components/QuantSheet";
import { ReplayBar } from "../components/ReplayBar";
import { SymbolSheet } from "../components/SymbolSheet";
import { placePlan, TradePanel } from "../components/TradePanel";
import { toast } from "../components/Toast";
import { liveAccount } from "../state/paper";
import { useStore, type IndicatorToggles } from "../state/store";
import { useQuant } from "../state/useQuant";
import { useReplay } from "../state/useReplay";
import type { OverlayToggles } from "../chart/autoOverlay";

const OVERLAY_LABELS: Record<keyof OverlayToggles, string> = {
  sessions: "Session highs/lows",
  liquidity: "Liquidity",
  fvg: "Fair value gaps",
  structure: "BOS / CHoCH",
  volumeProfile: "Volume profile (POC / VA)",
};
const INDICATOR_LABELS: Record<keyof IndicatorToggles, string> = {
  volume: "Volume",
  ema20: "EMA 20",
  ema50: "EMA 50",
  vwap: "VWAP",
  bollinger: "Bollinger Bands",
};

export function ChartScreen({ quantMode }: { quantMode: boolean }) {
  const symbol = useStore((s) => s.symbol);
  const timeframe = useStore((s) => s.timeframe);
  const setTimeframe = useStore((s) => s.setTimeframe);
  const openChart = useStore((s) => s.openChart);
  const setTab = useStore((s) => s.setTab);
  const overlays = useStore((s) => s.overlays);
  const indicators = useStore((s) => s.indicators);
  const toggleOverlay = useStore((s) => s.toggleOverlay);
  const toggleIndicator = useStore((s) => s.toggleIndicator);
  const drawings = useStore((s) => s.drawings[symbol]);
  const undo = useStore((s) => s.undoDrawing);
  const notional = useStore((s) => s.settings.paperNotional);
  const info = useSymbolInfo(symbol);
  const precision = info?.pricePrecision ?? 2;
  const connected = useConnected();

  const live = useMarketData(symbol, timeframe);
  const replay = useReplay(symbol, live.candles);
  const inReplay = replay.phase !== "off" && replay.phase !== "picking";
  const candles = inReplay ? replay.visible : live.candles;
  const version = inReplay ? replay.version : live.version;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [picker, setPicker] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: precision, maximumFractionDigits: precision });
  const quant = useQuant(symbol, timeframe, candles, inReplay ? "replay" : "live");

  // When Quant finishes drawing, collapse the chat so the trader sees the chart.
  const drawCount = drawings?.length ?? 0;
  const prevDrawCount = useRef(drawCount);
  useEffect(() => {
    if (drawCount > prevDrawCount.current) {
      setSheetOpen(false);
      if (quantMode) setTab("chart");
    }
    prevDrawCount.current = drawCount;
  }, [drawCount, quantMode, setTab]);

  // Auto structure overlays recompute when a new bar opens, not on every tick.
  const barCount = candles.length;
  const lastBarTime = candles[candles.length - 1]?.time;
  const autoGroup = useMemo<AnnotationGroup | null>(() => {
    if (candles.length < 30 || !Object.values(overlays).some(Boolean)) return null;
    const s = analyzeStructure(candles, { barSeconds: live.barSeconds });
    // Profile of the visible session window (last ~200 bars), like a fixed-range VP.
    const vp = overlays.volumeProfile ? volumeProfile(candles.slice(-200), 40) : null;
    return { id: "auto", source: "auto", annotations: structureToAnnotations(s, overlays, vp), profile: vp };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barCount, lastBarTime, overlays, live.barSeconds, symbol, timeframe, inReplay]);

  // Drawings made on live data don't apply to a replay at a past time, and vice versa.
  const replayDrawStart = useRef<number | null>(null);
  if (inReplay && replayDrawStart.current === null) replayDrawStart.current = drawings?.length ?? 0;
  if (!inReplay) replayDrawStart.current = null;
  const visibleDrawings = inReplay ? (drawings ?? []).slice(replayDrawStart.current ?? 0) : drawings;

  const groups = useMemo(() => {
    // Show only the latest Quant analysis, and hide auto overlays while it's up so the chart stays readable.
    const latest = visibleDrawings?.[visibleDrawings.length - 1];
    if (latest) return [latest];
    return autoGroup ? [autoGroup] : [];
  }, [autoGroup, visibleDrawings]);

  const last = candles[candles.length - 1];
  const first = candles.find((c) => last && c.time >= last.time - 86400);
  const change = last && first ? ((last.close - first.open) / first.open) * 100 : 0;
  const account = inReplay ? replay.account : liveAccount;

  const usePlan = (plan: TradePlan) => {
    try {
      placePlan(account, symbol, plan, notional);
      setSheetOpen(false);
      setTab("chart");
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const showSheet = quantMode || sheetOpen;
  const latestAnalysis = visibleDrawings?.[visibleDrawings.length - 1]?.annotations;

  return (
    <div className="chart-screen">
      <header className="chart-top">
        <button className="symbol-btn" onClick={() => setPicker(true)} aria-label="Change symbol">
          <span className={`badge ${info?.assetClass ?? ""}`}>{symbol.slice(0, 1)}</span>
          <span className="sym">
            <b>{symbol}</b>
            <small className="muted">
              {info?.assetClass?.toUpperCase() ?? ""} · {timeframe}
              {info?.provider === "simulated" ? " · SIM" : ""}
              {!connected && " · offline"}
            </small>
          </span>
        </button>
        <LiveBadge simulated={info?.provider === "simulated"} />
        <div className="price-box">
          <b>{last ? last.close.toLocaleString("en-US", { minimumFractionDigits: precision, maximumFractionDigits: precision }) : "—"}</b>
          <small className={change >= 0 ? "pos" : "neg"}>{change >= 0 ? "+" : ""}{change.toFixed(2)}%</small>
        </div>
      </header>

      <nav className="tf-row" aria-label="Timeframe">
        {TIMEFRAMES.map((tf) => (
          <button key={tf} className={tf === timeframe ? "active" : ""} onClick={() => setTimeframe(tf)} disabled={inReplay}>
            {tf}
          </button>
        ))}
        <span className="grow" />
        <button className={`icon-btn ${layersOpen ? "on" : ""}`} onClick={() => setLayersOpen(!layersOpen)} aria-label="Indicators and overlays">
          <Icon name="layers" size={18} />
        </button>
        <button
          className={`icon-btn ${replay.phase !== "off" ? "on" : ""}`}
          onClick={() => (replay.phase === "off" ? replay.enter() : replay.exit())}
          aria-label="Bar replay"
          disabled={live.candles.length < 50}
        >
          <Icon name="replay" size={18} />
        </button>
      </nav>

      {layersOpen && (
        <div className="layers-menu">
          <div className="menu-title">Overlays</div>
          {(Object.keys(OVERLAY_LABELS) as (keyof OverlayToggles)[]).map((k) => (
            <label key={k} className="toggle-row">
              <span>{OVERLAY_LABELS[k]}</span>
              <input type="checkbox" checked={overlays[k]} onChange={() => toggleOverlay(k)} />
            </label>
          ))}
          <div className="menu-title">Indicators</div>
          {(Object.keys(INDICATOR_LABELS) as (keyof IndicatorToggles)[]).map((k) => (
            <label key={k} className="toggle-row">
              <span>{INDICATOR_LABELS[k]}</span>
              <input type="checkbox" checked={indicators[k]} onChange={() => toggleIndicator(k)} />
            </label>
          ))}
        </div>
      )}

      <div className="chart-area">
        <ChartView
          candles={candles}
          version={version}
          barSeconds={live.barSeconds}
          precision={precision}
          groups={groups}
          indicators={indicators}
          seriesKey={`${symbol}|${timeframe}|${inReplay ? "replay" : "live"}`}
          onTap={replay.phase === "picking" ? replay.start : undefined}
        />
        {live.loading && <div className="chart-msg">Loading {symbol}…</div>}
        {live.error && !live.candles.length && (
          <div className="chart-msg error">
            Can't load data: {live.error}
            <button className="btn ghost small" onClick={() => setTab("menu")}>Check server settings</button>
          </div>
        )}
        {!inReplay && !latestAnalysis && <SignalPill symbol={symbol} timeframe={timeframe} precision={precision} barTime={lastBarTime} />}
        {latestAnalysis && !showSheet && (
          <div className={`analysis-card ${cardOpen ? "open" : ""}`}>
            <div className="analysis-row">
              <button className="analysis-title" onClick={() => setCardOpen(!cardOpen)} aria-expanded={cardOpen}>
                {latestAnalysis.title} <Icon name="chevron" size={12} />
              </button>
              <button className="analysis-undo" onClick={() => undo(symbol)} aria-label="Undo Quant drawing">
                <Icon name="undo" size={13} /> Undo
              </button>
            </div>
            {latestAnalysis.trade_plan && !cardOpen && (
              <div className="analysis-line">
                Entry {fmt(latestAnalysis.trade_plan.entry)} · Stop {fmt(latestAnalysis.trade_plan.stop)}
                {latestAnalysis.trade_plan.targets[0] && ` · ${latestAnalysis.trade_plan.targets[0].label} ${fmt(latestAnalysis.trade_plan.targets[0].price)}`}
              </div>
            )}
            {latestAnalysis.trade_plan && cardOpen && (
              <ol>
                {latestAnalysis.trade_plan.steps.map((s, i) => <li key={i}>{s}</li>)}
                <li className="muted">Invalid: {latestAnalysis.trade_plan.invalidation}</li>
              </ol>
            )}
          </div>
        )}
      </div>

      {replay.phase !== "off" && <ReplayBar r={replay} />}

      {!showSheet && (
        <>
          <button className="ask-bar" onClick={() => setSheetOpen(true)}>
            <Icon name="spark" size={16} />
            <span>{quant.busy ? "Quant is working…" : "Ask Quant about this chart…"}</span>
          </button>
          {replay.phase !== "picking" && <TradePanel account={account} symbol={symbol} price={last?.close} precision={precision} />}
        </>
      )}

      {showSheet && (
        <QuantSheet
          symbol={symbol}
          timeframe={timeframe}
          precision={precision}
          busy={quant.busy}
          onSend={(t) => {
            void quant.send(t);
          }}
          onStop={quant.stop}
          onClose={() => setSheetOpen(false)}
          onUsePlan={usePlan}
          mode={quantMode ? "full" : "sheet"}
        />
      )}

      {picker && (
        <SymbolSheet
          onClose={() => setPicker(false)}
          onPick={(s) => {
            openChart(s);
            setPicker(false);
          }}
        />
      )}
    </div>
  );
}
