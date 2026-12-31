import { isObj } from "../ui-blocks/chart-config-utils.js";
import { isFinanceConfig } from "./chart-palette.js";

const BAR_TYPES = new Set(["bar", "horizontalBar"]);

/**
 * Set `ticks.beginAtZero = true` on the value axis of every `bar` or
 * `horizontalBar` dataset without mutating `config`. Returns `config`
 * unchanged for finance charts, non-bar charts, non-linear axes, axes that
 * already set `beginAtZero`, `min`, or `suggestedMin`, and datasets whose
 * explicit axis ID is not present.
 */
export function startBarsAtZero<T>(config: T): T {
  if (!isObj(config) || isFinanceConfig(config)) return config;
  const data = config.data;
  if (!isObj(data) || !Array.isArray(data.datasets)) return config;

  const chartType = typeof config.type === "string" ? config.type : "";
  const options = isObj(config.options) ? config.options : {};
  const scales = isObj(options.scales) ? options.scales : {};

  let nextScales: Record<string, unknown> | null = null;

  const axesOf = (side: "xAxes" | "yAxes"): unknown[] => {
    const raw = (nextScales ?? scales)[side];
    return Array.isArray(raw) ? raw : [];
  };

  const writeAxes = (side: "xAxes" | "yAxes", axes: unknown[]): void => {
    if (!nextScales) nextScales = { ...scales };
    nextScales[side] = axes;
  };

  for (const ds of data.datasets) {
    if (!isObj(ds)) continue;
    const dsType = typeof ds.type === "string" && ds.type.length > 0 ? ds.type : chartType;
    if (!BAR_TYPES.has(dsType)) continue;

    const side: "xAxes" | "yAxes" = chartType === "horizontalBar" ? "xAxes" : "yAxes";
    const rawAxisId = ds[side === "xAxes" ? "xAxisID" : "yAxisID"];
    const hasAxisId = typeof rawAxisId === "string" && rawAxisId.length > 0;
    const axes = axesOf(side);

    let idx = 0;
    if (hasAxisId) {
      idx = axes.findIndex((a) => isObj(a) && a.id === rawAxisId);
      if (idx === -1) continue;
    }

    if (axes.length === 0) {
      writeAxes(side, [{ ticks: { beginAtZero: true } }]);
      continue;
    }

    const axis = axes[idx];
    if (!isObj(axis)) continue;
    if (axis.type !== undefined && axis.type !== "linear") continue;
    const ticks = isObj(axis.ticks) ? axis.ticks : {};
    if (
      ticks.beginAtZero !== undefined ||
      ticks.min !== undefined ||
      ticks.suggestedMin !== undefined
    ) {
      continue;
    }
    const nextAxes = [...axes];
    nextAxes[idx] = { ...axis, ticks: { ...ticks, beginAtZero: true } };
    writeAxes(side, nextAxes);
  }

  if (!nextScales) return config;

  return {
    ...config,
    options: {
      ...options,
      scales: nextScales,
    },
  };
}
