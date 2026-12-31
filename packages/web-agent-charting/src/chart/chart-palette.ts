import { isObj } from "../ui-blocks/chart-config-utils.js";

/**
 * Chart.js data-series palette — DATA-ENCODING colours, deliberately NOT
 * themed. Their job is to keep N series mutually distinguishable; collapsing
 * them onto a 3-theme token set would make series ambiguous. Listed in the
 * raw-colour guard's data-encoding exemption for exactly this reason.
 * Chosen to maintain readable contrast on light and dark backgrounds.
 */
export const CHART_PALETTE = [
  "#8b5cf6", "#0d9488", "#e0457b", "#2f86d6",
  "#b7791f", "#5b8c2a", "#c2570c", "#7a7f8c",
];

const FINANCE_TYPES = new Set([
  "candlestick", "ohlc", "payoff", "equity", "drawdown", "waterfall",
]);
const SLICE_TYPES = new Set(["pie", "doughnut", "polarArea"]);
const LINE_TYPES = new Set(["line", "radar", "scatter"]);

/** Chart.js `options.elements` names a dataset type reads its colours from. */
const TYPE_ELEMENTS: Record<string, string[]> = {
  line: ["line", "point"],
  radar: ["line", "point"],
  scatter: ["line", "point"],
  bubble: ["point"],
  bar: ["rectangle"],
  horizontalBar: ["rectangle"],
  pie: ["arc"],
  doughnut: ["arc"],
  polarArea: ["arc"],
};

function hasColour(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value.length > 0;
  return value !== undefined && value !== null;
}

function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Colour for slice `index` of `count` slices. Wraps the palette modulo its
 * length; when `count % 8 === 1` the last slice would repeat the first and
 * touch it on a circle, so it takes the fifth palette colour instead.
 */
export function sliceColour(index: number, count: number): string {
  if (count > 1 && count % CHART_PALETTE.length === 1 && index === count - 1) {
    return CHART_PALETTE[4];
  }
  return CHART_PALETTE[index % CHART_PALETTE.length];
}

/** True when `options.elements` already sets a colour for one of the given
 *  element names. */
function elementsSetColour(options: Record<string, unknown>, elements: string[]): boolean {
  const els = options.elements;
  if (!isObj(els)) return false;
  return elements.some((name) => {
    const el = els[name];
    if (!isObj(el)) return false;
    return hasColour(el.backgroundColor) || hasColour(el.borderColor);
  });
}

/** True when `config` is a finance chart before transform (by `type`) or
 *  after transform (by `_ohlc` or `_finKind` on any dataset). */
export function isFinanceConfig(config: Record<string, unknown>): boolean {
  if (typeof config.type === "string" && FINANCE_TYPES.has(config.type)) {
    return true;
  }
  const data = config.data;
  if (!isObj(data) || !Array.isArray(data.datasets)) {
    return false;
  }
  return data.datasets.some(
    (ds) => isObj(ds) && (ds._ohlc !== undefined || ds._finKind !== undefined),
  );
}

/**
 * Fill missing dataset colours from `CHART_PALETTE` on a shallow copy of
 * `config` without mutating the input. Finance charts (by `type` before
 * transform, or by `_ohlc`/`_finKind` marker after transform), datasets
 * that already set `backgroundColor` or `borderColor`, and datasets whose
 * Chart.js element sets a colour in `options.elements` are left unchanged.
 */
export function fillDefaultColours<T>(config: T): T {
  if (!isObj(config) || isFinanceConfig(config)) return config;
  const data = config.data;
  if (!isObj(data) || !Array.isArray(data.datasets)) {
    return config;
  }
  const datasets: unknown[] = data.datasets;

  const options = isObj(config.options) ? config.options : {};
  const chartType = typeof config.type === "string" ? config.type : "";
  const nextDatasets = datasets.map((ds, i) => {
    if (!isObj(ds)) return ds;
    if (hasColour(ds.backgroundColor) || hasColour(ds.borderColor)) {
      return ds;
    }
    const type = typeof ds.type === "string" && ds.type.length > 0 ? ds.type : chartType;
    const elements = TYPE_ELEMENTS[type];
    if (elements && elementsSetColour(options, elements)) {
      return ds;
    }
    const colour = CHART_PALETTE[i % CHART_PALETTE.length];

    if (SLICE_TYPES.has(type)) {
      const len = Array.isArray(ds.data) ? ds.data.length : 0;
      return {
        ...ds,
        backgroundColor: Array.from(
          { length: len },
          (_, slice) => sliceColour(slice, len),
        ),
      };
    }

    if (LINE_TYPES.has(type)) {
      return {
        ...ds,
        borderColor: colour,
        backgroundColor: hexToRgba(colour, 0.2),
        ...(ds.pointBackgroundColor === undefined ? { pointBackgroundColor: colour } : {}),
        ...(ds.pointBorderColor === undefined ? { pointBorderColor: colour } : {}),
      };
    }

    return {
      ...ds,
      backgroundColor: colour,
      borderColor: colour,
    };
  });

  return {
    ...config,
    data: {
      ...data,
      datasets: nextDatasets,
    },
  };
}
