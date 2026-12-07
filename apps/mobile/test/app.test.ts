import { analyzeStructure, simulateCandles } from "@orso/core";
import { describe, expect, it } from "vitest";
import { createSseParser } from "../src/api/sse";
import { layoutLabels } from "../src/chart/annotationLayer";
import { structureToAnnotations } from "../src/chart/autoOverlay";
import { TimeMap } from "../src/chart/timeMap";

describe("TimeMap", () => {
  const m = new TimeMap([100, 160, 220, 400], 60);
  it("maps bar times, gaps and the future to logical indexes", () => {
    expect(m.toLogical(160)).toBe(1);
    expect(m.toLogical(190)).toBeCloseTo(1.5);
    expect(m.toLogical(310)).toBeCloseTo(2.5); // inside a data gap
    expect(m.toLogical(520)).toBeCloseTo(5); // two bars past the end
    expect(m.toLogical(40)).toBeCloseTo(-1);
  });
});

describe("layoutLabels", () => {
  it("merges labels at the same price and separates close ones", () => {
    const out = layoutLabels([
      { text: "NY High", y: 50, color: "", pill: false },
      { text: "Buyside Liquidity", y: 50.5, color: "", pill: false },
      { text: "London High", y: 55, color: "", pill: false },
      { text: "Asia Low", y: 200, color: "", pill: false },
    ]);
    expect(out.map((l) => l.text)).toEqual(["NY High · Buyside Liquidity", "London High", "Asia Low"]);
    expect(out[1]!.y - out[0]!.y).toBeGreaterThanOrEqual(13);
    expect(out[2]!.y).toBe(200);
  });
});

describe("SSE parser", () => {
  it("handles events split across chunks and comments", () => {
    const got: [string, string][] = [];
    const feed = createSseParser((e, d) => got.push([e, d]));
    feed(': ping\n\nevent: text\ndata: {"a"');
    feed(':1}\n\nevent: done\r\ndata: {}\r\n\r\n');
    expect(got).toEqual([["text", '{"a":1}'], ["done", "{}"]]);
  });
});

describe("auto overlay", () => {
  it("converts structure into schema-valid annotations honoring toggles", () => {
    const c = simulateCandles({ symbol: "BTCUSD", basePrice: 90000, annualVol: 0.6, barSeconds: 900 }, 1_764_000_000, 1_764_000_000 + 900 * 300);
    const s = analyzeStructure(c, { barSeconds: 900 });
    const none = structureToAnnotations(s, { sessions: false, liquidity: false, fvg: false, structure: false, volumeProfile: false });
    expect(none.levels.length + none.zones.length + none.markers.length).toBe(0);
    const all = structureToAnnotations(s, { sessions: true, liquidity: true, fvg: true, structure: true, volumeProfile: true });
    expect(all.levels.some((l) => l.kind === "session_high")).toBe(true);
    expect(all.levels.filter((l) => l.kind.endsWith("liquidity")).length).toBeLessThanOrEqual(4);
    for (const z of all.zones) expect(z.top).toBeGreaterThan(z.bottom);
  });
});
