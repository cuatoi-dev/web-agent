import { describe, it, expect } from "vitest";
import { startBarsAtZero } from "./chart-bar-scale.js";

function barConfig(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "bar",
    data: { labels: ["A", "B", "C"], datasets: [{ data: [120, 135, 150] }] },
    ...extra,
  };
}

describe("startBarsAtZero", () => {
  it("adds yAxes[0].ticks.beginAtZero for a bar chart with no scales", () => {
    const out = startBarsAtZero(barConfig()) as {
      options: { scales: { yAxes: unknown[]; xAxes?: unknown } };
    };
    expect(out.options.scales.yAxes).toEqual([{ ticks: { beginAtZero: true } }]);
    expect(out.options.scales.xAxes).toBeUndefined();
  });

  it("adds xAxes[0].ticks.beginAtZero for a horizontalBar chart with no scales", () => {
    const out = startBarsAtZero(
      barConfig({ type: "horizontalBar" }),
    ) as { options: { scales: { xAxes: unknown[]; yAxes?: unknown } } };
    expect(out.options.scales.xAxes).toEqual([{ ticks: { beginAtZero: true } }]);
    expect(out.options.scales.yAxes).toBeUndefined();
  });

  it("preserves stacked, max, stepSize, and callback on the bar axis", () => {
    const callback = () => "tick";
    const input = {
      type: "bar",
      data: {
        labels: ["A", "B"],
        datasets: [{ data: [120, 135] }, { data: [130, 140] }],
      },
      options: {
        scales: {
          yAxes: [{ stacked: true, ticks: { max: 200, stepSize: 50, callback } }],
        },
      },
    };
    const out = startBarsAtZero(input) as {
      options: {
        scales: {
          yAxes: Array<{
            stacked?: boolean;
            ticks?: { beginAtZero?: boolean; max?: number; stepSize?: number; callback?: unknown };
          }>;
        };
      };
    };
    const axis = out.options.scales.yAxes[0];
    expect(axis.stacked).toBe(true);
    expect(axis.ticks?.beginAtZero).toBe(true);
    expect(axis.ticks?.max).toBe(200);
    expect(axis.ticks?.stepSize).toBe(50);
    expect(axis.ticks?.callback).toBe(callback);
  });

  it("sets beginAtZero on the shared axis when bar and line share an axis (either chart.type)", () => {
    const barChart = {
      type: "bar",
      data: { labels: ["A", "B"], datasets: [{ data: [120, 135] }, { type: "line", data: [130, 140] }] },
    };
    const lineChart = {
      type: "line",
      data: { labels: ["A", "B"], datasets: [{ data: [130, 140] }, { type: "bar", data: [120, 135] }] },
    };
    for (const input of [barChart, lineChart]) {
      const out = startBarsAtZero(input) as {
        options: { scales: { yAxes: Array<{ ticks?: { beginAtZero?: boolean } }> } };
      };
      expect(out.options.scales.yAxes[0].ticks?.beginAtZero).toBe(true);
    }
  });

  it("changes only the bar axis when bar and line use separate yAxisIDs", () => {
    const priceAxis = { id: "price", position: "left" };
    const volAxis = { id: "vol", position: "right" };
    const input = {
      type: "line",
      data: {
        labels: ["A", "B"],
        datasets: [
          { type: "line", yAxisID: "price", data: [100, 110] },
          { type: "bar", yAxisID: "vol", data: [5, 10] },
        ],
      },
      options: { scales: { yAxes: [priceAxis, volAxis] } },
    };
    const out = startBarsAtZero(input) as {
      options: { scales: { yAxes: Array<Record<string, unknown>> } };
    };
    expect(out.options.scales.yAxes[0]).toBe(priceAxis);
    expect(out.options.scales.yAxes[0].ticks).toBeUndefined();
    expect(out.options.scales.yAxes[1]).toEqual({
      id: "vol",
      position: "right",
      ticks: { beginAtZero: true },
    });
  });

  it("leaves bar datasets with an unknown axis ID untouched", () => {
    const input = {
      type: "bar",
      data: { labels: ["A"], datasets: [{ yAxisID: "missing", data: [10] }] },
      options: { scales: { yAxes: [{ id: "existing" }] } },
    };
    expect(startBarsAtZero(input)).toBe(input);
  });

  it("treats an empty axis ID string as omitted and targets the first axis", () => {
    const input = {
      type: "bar",
      data: { labels: ["A", "B"], datasets: [{ yAxisID: "", data: [120, 150] }] },
      options: { scales: { yAxes: [{ id: "main" }] } },
    };
    const out = startBarsAtZero(input) as {
      options: { scales: { yAxes: Array<{ ticks?: { beginAtZero?: boolean } }> } };
    };
    expect(out.options.scales.yAxes[0].ticks?.beginAtZero).toBe(true);
  });

  it("preserves agent-set beginAtZero: false, min, and suggestedMin", () => {
    for (const ticks of [
      { beginAtZero: false },
      { min: 100 },
      { min: 0 },
      { suggestedMin: 100 },
    ]) {
      const input = {
        type: "bar",
        data: { labels: ["A", "B"], datasets: [{ data: [120, 150] }] },
        options: { scales: { yAxes: [{ ticks }] } },
      };
      expect(startBarsAtZero(input)).toBe(input);
    }
  });

  it("leaves non-linear axes untouched", () => {
    for (const type of ["logarithmic", "category", "time"]) {
      const bar = {
        type: "bar",
        data: { labels: ["A"], datasets: [{ data: [120] }] },
        options: { scales: { yAxes: [{ type }] } },
      };
      expect(startBarsAtZero(bar)).toBe(bar);

      const horizontal = {
        type: "horizontalBar",
        data: { labels: ["A"], datasets: [{ data: [120] }] },
        options: { scales: { xAxes: [{ type }] } },
      };
      expect(startBarsAtZero(horizontal)).toBe(horizontal);
    }
  });

  it("sets beginAtZero on all-negative and mixed-sign bar charts", () => {
    for (const data of [
      [-150, -135, -120],
      [-50, 100, 150],
    ]) {
      const out = startBarsAtZero({
        type: "bar",
        data: { labels: ["A", "B", "C"], datasets: [{ data }] },
      }) as { options: { scales: { yAxes: Array<{ ticks?: { beginAtZero?: boolean } }> } } };
      expect(out.options.scales.yAxes[0].ticks?.beginAtZero).toBe(true);
    }
  });

  it("returns line, pie, doughnut, scatter, radar, bubble, and polarArea configs unchanged", () => {
    for (const type of ["line", "pie", "doughnut", "scatter", "radar", "bubble", "polarArea"]) {
      const input = {
        type,
        data: { labels: ["A", "B"], datasets: [{ data: [120, 150] }] },
      };
      expect(startBarsAtZero(input)).toBe(input);
    }
  });

  it("returns finance charts unchanged before and after transform", () => {
    for (const type of ["candlestick", "ohlc", "payoff", "equity", "drawdown", "waterfall"]) {
      const input = {
        type,
        data: { labels: ["A", "B"], datasets: [{ data: [120, 150] }] },
      };
      expect(startBarsAtZero(input)).toBe(input);
    }
    const postOhlc = {
      type: "scatter",
      data: { datasets: [{ _ohlc: [{ x: "2026-01-05", o: 1, h: 2, l: 1, c: 2 }], data: [1] }] },
    };
    expect(startBarsAtZero(postOhlc)).toBe(postOhlc);
    const postFinKind = {
      type: "bar",
      data: { datasets: [{ _finKind: "equity", data: [1] }] },
    };
    expect(startBarsAtZero(postFinKind)).toBe(postFinKind);
  });

  it("does not mutate the input config, options, scales, axes, or ticks", () => {
    const input = {
      type: "bar",
      data: { labels: ["A", "B"], datasets: [{ data: [120, 150] }] },
      options: { scales: { yAxes: [{ ticks: { max: 200 } }] } },
    };
    const out = startBarsAtZero(input);
    expect(out).not.toBe(input);
    expect(input.options.scales.yAxes[0].ticks).toEqual({ max: 200 });
    expect("beginAtZero" in input.options.scales.yAxes[0].ticks).toBe(false);
  });

  it("returns null, non-objects, and configs without datasets unchanged", () => {
    expect(startBarsAtZero(null)).toBeNull();
    const noData = { type: "bar" };
    expect(startBarsAtZero(noData)).toBe(noData);
    const emptyData = { type: "bar", data: {} };
    expect(startBarsAtZero(emptyData)).toBe(emptyData);
  });
});
