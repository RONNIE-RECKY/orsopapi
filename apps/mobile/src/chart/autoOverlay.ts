import { latestSessions, type ChartAnnotations, type MarketStructure, type VolumeProfile } from "@orso/core";

export interface OverlayToggles {
  sessions: boolean;
  liquidity: boolean;
  fvg: boolean;
  structure: boolean;
  volumeProfile: boolean;
}

/**
 * Turn the locally computed market structure into chart annotations, so the
 * "auto" overlays and the AI drawings share one renderer.
 */
export function structureToAnnotations(s: MarketStructure, toggles: OverlayToggles, vp?: VolumeProfile | null): ChartAnnotations {
  const a: ChartAnnotations = {
    title: "Auto structure",
    bias: s.trend,
    levels: [],
    zones: [],
    markers: [],
    paths: [],
    trade_plan: null,
  };

  if (toggles.sessions) {
    for (const sess of latestSessions(s.sessions)) {
      a.levels.push(
        { price: sess.high, label: `${sess.name} High`, kind: "session_high", from_time: sess.start },
        { price: sess.low, label: `${sess.name} Low`, kind: "session_low", from_time: sess.start },
      );
    }
    if (s.sessions.midnightOpen) {
      a.levels.push({ price: s.sessions.midnightOpen.price, label: "Midnight Open", kind: "open", from_time: s.sessions.midnightOpen.time });
    }
  }

  if (toggles.liquidity) {
    const nearest = s.liquidity
      .filter((l) => !l.swept)
      .sort((x, y) => Math.abs(x.price - s.lastPrice) - Math.abs(y.price - s.lastPrice))
      .slice(0, 4);
    for (const l of nearest) {
      a.levels.push({
        price: l.price,
        label: `${l.side === "buyside" ? "Buyside" : "Sellside"} Liquidity${l.touches > 1 ? " (EQ)" : ""}`,
        kind: l.side === "buyside" ? "buyside_liquidity" : "sellside_liquidity",
        from_time: l.times[0] ?? null,
      });
    }
  }

  if (toggles.fvg) {
    for (const g of s.fvgs.filter((f) => f.filled < 1).slice(-6)) {
      a.zones.push({
        top: g.top,
        bottom: g.bottom,
        from_time: g.time,
        to_time: null,
        label: g.direction === "bullish" ? "Bullish FVG" : "Bearish FVG",
        kind: g.direction === "bullish" ? "bullish_fvg" : "bearish_fvg",
      });
    }
  }

  if (toggles.volumeProfile && vp) {
    a.levels.push(
      { price: vp.poc, label: "POC", kind: "poc", from_time: null },
      { price: vp.vah, label: "VAH", kind: "value_area_high", from_time: null },
      { price: vp.val, label: "VAL", kind: "value_area_low", from_time: null },
    );
  }

  if (toggles.structure) {
    for (const b of s.breaks.slice(-4)) {
      a.markers.push({ time: b.swingTime, price: b.level, label: b.kind, kind: b.kind === "BOS" ? "bos" : "choch" });
    }
  }
  return a;
}
