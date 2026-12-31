import { describe, it, expect } from "vitest";
import { CHART_PALETTE, fillDefaultColours, sliceColour } from "./chart-palette.js";

interface LooseDataset {
  type?: string;
  data?: unknown[];
  label?: string;
  backgroundColor?: unknown;
  borderColor?: unknown;
  pointBackgroundColor?: unknown;
  pointBorderColor?: unknown;
  _ohlc?: unknown;
  _finKind?: unknown;
  [key: string]: unknown;
}

interface LooseConfig {
  type?: string;
  options?: Record<string, unknown>;
  data?: { datasets?: LooseDataset[]; [key: string]: unknown };
  [key: string]: unknown;
}

function fill(config: unknown): LooseConfig {
  return fillDefaultColours(config as LooseConfig);
}

function rgbaOf(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

describe("CHART_PALETTE and fillDefaultColours", () => {
  it("assigns solid backgroundColor and borderColor to bar, horizontalBar, bubble, and unknown chart types", () => {
    for (const type of ["bar", "horizontalBar", "bubble", "customType"]) {
      const out = fill({ type, data: { datasets: [{ data: [1, 2] }, { data: [3, 4] }] } });
      const ds = out.data!.datasets!;
      expect(ds[0].backgroundColor).toBe(CHART_PALETTE[0]);
      expect(ds[0].borderColor).toBe(CHART_PALETTE[0]);
      expect(ds[1].backgroundColor).toBe(CHART_PALETTE[1]);
      expect(ds[1].borderColor).toBe(CHART_PALETTE[1]);
    }
  });

  it("wraps dataset colours modulo palette length for more than 8 datasets", () => {
    const datasets = Array.from({ length: 10 }, (_, i) => ({ data: [i] }));
    const out = fill({ type: "bar", data: { datasets } });
    const ds = out.data!.datasets!;
    expect(ds[8].backgroundColor).toBe(CHART_PALETTE[0]);
    expect(ds[9].backgroundColor).toBe(CHART_PALETTE[1]);
    const firstEight = new Set(ds.slice(0, 8).map((d) => d.backgroundColor));
    expect(firstEight.size).toBe(8);
  });

  it("assigns border, point colours, and 20% opacity fill to line, radar, and scatter", () => {
    for (const type of ["line", "radar", "scatter"]) {
      const out = fill({ type, data: { datasets: [{ data: [1, 2, 3] }] } });
      const ds = out.data!.datasets![0];
      expect(ds.borderColor).toBe(CHART_PALETTE[0]);
      expect(ds.pointBackgroundColor).toBe(CHART_PALETTE[0]);
      expect(ds.pointBorderColor).toBe(CHART_PALETTE[0]);
      expect(ds.backgroundColor).toBe(rgbaOf(CHART_PALETTE[0], 0.2));
    }
  });

  it("preserves an explicit pointBackgroundColor or pointBorderColor on a line/radar/scatter dataset without backgroundColor or borderColor", () => {
    const out = fill({
      type: "radar",
      data: { datasets: [{ data: [1, 2, 3], pointBackgroundColor: "#112233" }] },
    });
    const ds = out.data!.datasets![0];
    expect(ds.pointBackgroundColor).toBe("#112233");
    expect(ds.pointBorderColor).toBe(CHART_PALETTE[0]);
    expect(ds.borderColor).toBe(CHART_PALETTE[0]);
  });

  it("assigns repeating slice colours to pie, doughnut, and polarArea with 10 slices", () => {
    for (const type of ["pie", "doughnut", "polarArea"]) {
      const out = fill({
        type,
        data: { datasets: [{ data: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }] },
      });
      const ds = out.data!.datasets![0];
      expect(Array.isArray(ds.backgroundColor)).toBe(true);
      const bg = ds.backgroundColor as string[];
      expect(bg.length).toBe(10);
      expect(bg[0]).toBe(CHART_PALETTE[0]);
      expect(bg[7]).toBe(CHART_PALETTE[7]);
      expect(bg[8]).toBe(CHART_PALETTE[0]);
      expect(bg[9]).toBe(CHART_PALETTE[1]);
      expect(ds.borderColor).toBeUndefined();
    }
  });

  it("uses dataset.type over config.type for mixed charts", () => {
    const out = fill({
      type: "bar",
      data: {
        datasets: [
          { label: "Bars", data: [1, 2] },
          { label: "Trend", type: "line", data: [2, 1] },
        ],
      },
    });
    const ds = out.data!.datasets!;
    expect(ds[0].backgroundColor).toBe(CHART_PALETTE[0]);
    expect(ds[0].borderColor).toBe(CHART_PALETTE[0]);
    expect(ds[0].pointBackgroundColor).toBeUndefined();
    expect(ds[1].borderColor).toBe(CHART_PALETTE[1]);
    expect(ds[1].pointBackgroundColor).toBe(CHART_PALETTE[1]);
    expect(ds[1].pointBorderColor).toBe(CHART_PALETTE[1]);
    expect(ds[1].backgroundColor).toBe(rgbaOf(CHART_PALETTE[1], 0.2));
  });

  it("leaves datasets untouched when backgroundColor or borderColor is already set", () => {
    const ds0 = { data: [1], backgroundColor: "#123456" };
    const ds1 = { data: [2], borderColor: "#654321" };
    const ds2 = { data: [3] };
    const out = fill({ type: "bar", data: { datasets: [ds0, ds1, ds2] } });
    const ds = out.data!.datasets!;
    expect(ds[0]).toBe(ds0);
    expect(ds[0].borderColor).toBeUndefined();
    expect(ds[1]).toBe(ds1);
    expect(ds[1].backgroundColor).toBeUndefined();
    expect(ds[2].backgroundColor).toBe(CHART_PALETTE[2]);
    expect(ds[2].borderColor).toBe(CHART_PALETTE[2]);
  });

  it("treats empty string and empty array colours as missing", () => {
    const out = fill({
      type: "bar",
      data: { datasets: [{ data: [1], backgroundColor: "" }, { data: [2], backgroundColor: [] }] },
    });
    const ds = out.data!.datasets!;
    expect(ds[0].backgroundColor).toBe(CHART_PALETTE[0]);
    expect(ds[1].backgroundColor).toBe(CHART_PALETTE[1]);
  });

  it("does not change finance charts before or after transform", () => {
    for (const type of ["candlestick", "ohlc", "payoff", "equity", "drawdown", "waterfall"]) {
      const input: LooseConfig = { type, data: { datasets: [{ data: [] }] } };
      expect(fillDefaultColours(input)).toBe(input);
    }
    const postTransform: LooseConfig = {
      type: "scatter",
      data: {
        datasets: [{
          _ohlc: [{ x: "2026-01-01", o: 1, h: 2, l: 0.5, c: 1.5 }],
          _finKind: "candlestick",
          data: [],
        }],
      },
    };
    const out = fillDefaultColours(postTransform);
    expect(out).toBe(postTransform);
    expect(out.data!.datasets![0].backgroundColor).toBeUndefined();
    expect(out.data!.datasets![0].borderColor).toBeUndefined();
  });

  it("does not mutate the input config or its datasets", () => {
    const input: LooseConfig = {
      type: "bar",
      data: { labels: ["A", "B"], datasets: [{ label: "Sales", data: [10, 20] }] },
    };
    const snapshot = JSON.parse(JSON.stringify(input)) as unknown;
    fillDefaultColours(input);
    expect(input).toEqual(snapshot);
    expect("backgroundColor" in input.data!.datasets![0]).toBe(false);
    expect("borderColor" in input.data!.datasets![0]).toBe(false);
  });

  it("returns invalid or empty configs unchanged without throwing", () => {
    expect(fillDefaultColours(null)).toBeNull();
    const noData: LooseConfig = { type: "bar" };
    expect(fillDefaultColours(noData)).toBe(noData);
    const emptyData: LooseConfig = { type: "bar", data: {} };
    expect(fillDefaultColours(emptyData)).toBe(emptyData);
  });

  it("skips filling when options.elements.line sets a colour on a line dataset", () => {
    const input: LooseConfig = {
      type: "line",
      options: { elements: { line: { borderColor: "#abcdef" } } },
      data: { datasets: [{ data: [1, 2, 3] }] },
    };
    const out = fill(input);
    expect(out.data!.datasets![0].borderColor).toBeUndefined();
    expect(out.data!.datasets![0].backgroundColor).toBeUndefined();
  });

  it("skips filling when options.elements.point sets a colour on a bubble dataset", () => {
    const input: LooseConfig = {
      type: "bubble",
      options: { elements: { point: { backgroundColor: "#abcdef" } } },
      data: { datasets: [{ data: [{ x: 1, y: 2, r: 3 }] }] },
    };
    const out = fill(input);
    expect(out.data!.datasets![0].backgroundColor).toBeUndefined();
    expect(out.data!.datasets![0].borderColor).toBeUndefined();
  });

  it("skips filling when options.elements.point sets a colour on a line dataset", () => {
    const input: LooseConfig = {
      type: "line",
      options: { elements: { point: { borderColor: "#abcdef" } } },
      data: { datasets: [{ data: [1, 2, 3] }] },
    };
    const out = fill(input);
    expect(out.data!.datasets![0].borderColor).toBeUndefined();
    expect(out.data!.datasets![0].pointBackgroundColor).toBeUndefined();
  });

  it("skips filling when options.elements.rectangle sets a colour on a bar dataset", () => {
    const input: LooseConfig = {
      type: "bar",
      options: { elements: { rectangle: { backgroundColor: "#abcdef" } } },
      data: { datasets: [{ data: [1, 2] }] },
    };
    const out = fill(input);
    expect(out.data!.datasets![0].backgroundColor).toBeUndefined();
    expect(out.data!.datasets![0].borderColor).toBeUndefined();
  });

  it("skips filling when options.elements.arc sets a colour on a pie dataset", () => {
    const input: LooseConfig = {
      type: "pie",
      options: { elements: { arc: { borderColor: "#abcdef" } } },
      data: { datasets: [{ data: [1, 2, 3] }] },
    };
    const out = fill(input);
    expect(out.data!.datasets![0].backgroundColor).toBeUndefined();
    expect(out.data!.datasets![0].borderColor).toBeUndefined();
  });

  it("still fills a bar dataset when options.elements.line is set in the same chart", () => {
    const input: LooseConfig = {
      type: "bar",
      options: { elements: { line: { borderColor: "#abcdef" } } },
      data: { datasets: [{ data: [1, 2] }] },
    };
    const out = fill(input);
    expect(out.data!.datasets![0].backgroundColor).toBe(CHART_PALETTE[0]);
    expect(out.data!.datasets![0].borderColor).toBe(CHART_PALETTE[0]);
  });

  it("keeps the last slice colour distinct from the first and from its neighbour for 9 and 17 slices", () => {
    const nine = Array.from({ length: 9 }, (_, i) => sliceColour(i, 9));
    expect(nine[8]).not.toBe(nine[0]);
    expect(nine[8]).not.toBe(nine[7]);
    const seventeen = Array.from({ length: 17 }, (_, i) => sliceColour(i, 17));
    expect(seventeen[16]).not.toBe(seventeen[0]);
    expect(seventeen[16]).not.toBe(seventeen[15]);
  });

  it("gives no two neighbouring slices the same colour for 2 to 40 slices", () => {
    for (let count = 2; count <= 40; count++) {
      const colours = Array.from({ length: count }, (_, i) => sliceColour(i, count));
      for (let i = 0; i < count; i++) {
        expect(colours[i]).not.toBe(colours[(i + 1) % count]);
      }
    }
  });

  it("palette stays readable (WCAG contrast >= 3.0) on all four target backgrounds", () => {
    for (const bg of ["#222b3f", "#eff3f6", "#ffffff", "#1e1e1e"]) {
      for (const colour of CHART_PALETTE) {
        expect(contrastRatio(colour, bg)).toBeGreaterThanOrEqual(3.0);
      }
    }
  });
});
