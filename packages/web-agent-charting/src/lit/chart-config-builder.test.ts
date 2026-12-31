import { describe, it, expect } from "vitest";
import { buildChartJsConfig } from "./chart-config-builder.js";
import { CHART_PALETTE } from "../chart/chart-palette.js";

type LooseDataset = {
  data?: unknown[];
  label?: string;
  backgroundColor?: unknown;
  borderColor?: unknown;
  [key: string]: unknown;
};

function datasetsOf(config: Record<string, unknown>): LooseDataset[] {
  const data = config.data as { datasets: LooseDataset[] };
  return data.datasets;
}

describe("buildChartJsConfig palette usage", () => {
  it("wraps pie and doughnut slice colours when rows exceed 8", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ label: `L${i}`, value: i + 1 }));
    for (const mark of ["pie", "doughnut"]) {
      const config = buildChartJsConfig({ mark }, rows);
      const bg = datasetsOf(config)[0].backgroundColor as string[];
      expect(bg.length).toBe(10);
      expect(bg[8]).toBe(CHART_PALETTE[0]);
      expect(bg[9]).toBe(CHART_PALETTE[1]);
    }
  });

  it("gives 9 pie slices a distinct last and first colour", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ label: `L${i}`, value: i + 1 }));
    const config = buildChartJsConfig({ mark: "pie" }, rows);
    const bg = datasetsOf(config)[0].backgroundColor as string[];
    expect(bg.length).toBe(9);
    expect(bg[8]).not.toBe(bg[0]);
    expect(bg[8]).not.toBe(bg[7]);
  });

  it("uses CHART_PALETTE in order for grouped query charts", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      x: "Jan",
      y: i + 1,
      category: `C${i}`,
    }));
    const config = buildChartJsConfig(
      { mark: "bar", x: { field: "x" }, y: { field: "y" }, color: { field: "category" } },
      rows,
    );
    const ds = datasetsOf(config);
    expect(ds.length).toBe(9);
    expect(ds[0].backgroundColor).toBe(CHART_PALETTE[0]);
    expect(ds[8].backgroundColor).toBe(CHART_PALETTE[0]);
    expect(ds[8].borderColor).toBe(CHART_PALETTE[0]);
  });

  it("uses CHART_PALETTE[0] for a single ungrouped bar or line query chart", () => {
    const rows = [{ x: "Jan", y: 1 }, { x: "Feb", y: 2 }];
    for (const mark of ["bar", "line", "area"]) {
      const config = buildChartJsConfig({ mark, x: { field: "x" }, y: { field: "y" } }, rows);
      const ds = datasetsOf(config)[0];
      expect(ds.backgroundColor).toBe(CHART_PALETTE[0]);
      expect(ds.borderColor).toBe(CHART_PALETTE[0]);
    }
  });
});
