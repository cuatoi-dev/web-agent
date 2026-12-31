import type { LiveButtonParts, LiveState } from "./live.types.js";

export const LIVE_PROVIDER_ID = "live-mode";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The Live button's CSS. It lives in a <style> inside the button, so it works in any shadow root. */
export const LIVE_BUTTON_CSS = `
  button.wa-live-btn {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    margin: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
    flex: none;
  }
  button.wa-live-btn:disabled { cursor: default; opacity: 0.5; }
  button.wa-live-btn:focus-visible {
    outline: 2px solid var(--wa-action-color-info, #7c4dff);
    outline-offset: 1px;
  }
  .wa-live-disc {
    display: inline-grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: var(--wa-border-color, #c9d0d6);
    color: var(--wa-text-color, #182835);
  }
  button.wa-live-btn[data-state="loading"] .wa-live-disc,
  button.wa-live-btn[data-state="silent"] .wa-live-disc,
  button.wa-live-btn[data-state="hearing"] .wa-live-disc {
    background: var(--wa-text-color, #182835);
    color: var(--wa-input-background-color, #ffffff);
  }
  .wa-live-glyph { width: 22px; height: 22px; }
  .wa-live-glyph circle { fill: currentColor; }
  .wa-live-glyph path { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
  button.wa-live-btn[data-state="silent"] .wa-live-arc { opacity: 0.3; }
  .wa-live-ring {
    position: absolute;
    inset: 0;
    width: 40px;
    height: 40px;
    display: none;
    transform: rotate(-90deg);
  }
  button.wa-live-btn[data-state="loading"] .wa-live-ring { display: block; }
  .wa-live-ring circle { fill: none; stroke-width: 2; }
  .wa-live-ring-track { stroke: var(--wa-border-color, #c9d0d6); }
  .wa-live-ring-bar { stroke: var(--wa-action-color-info, #7c4dff); }
  @media (prefers-reduced-motion: no-preference) {
    button.wa-live-btn[data-state="hearing"] .wa-live-arc-1 { animation: wa-live-arc 1.1s ease-in-out infinite; }
    button.wa-live-btn[data-state="hearing"] .wa-live-arc-2 { animation: wa-live-arc 1.1s ease-in-out 0.25s infinite; }
  }
  @keyframes wa-live-arc { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
`;

function svg(doc: Document, tag: string, attrs: Record<string, string>): SVGElement {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** Builds the Live button. `onPress` runs on click, Enter and Space (a native <button>). */
export function createLiveButton(doc: Document, onPress: () => void): LiveButtonParts {
  const root = doc.createElement("button");
  root.type = "button";
  root.className = "wa-live-btn";
  const style = doc.createElement("style");
  style.textContent = LIVE_BUTTON_CSS;
  const ring = svg(doc, "svg", { class: "wa-live-ring", viewBox: "0 0 40 40", "aria-hidden": "true" });
  const bar = svg(doc, "circle", {
    class: "wa-live-ring-bar", cx: "20", cy: "20", r: "19", pathLength: "100", "stroke-dasharray": "0 100",
  });
  ring.append(svg(doc, "circle", { class: "wa-live-ring-track", cx: "20", cy: "20", r: "19" }), bar);
  const disc = doc.createElement("span");
  disc.className = "wa-live-disc";
  const glyph = svg(doc, "svg", { class: "wa-live-glyph", viewBox: "0 0 24 24", "aria-hidden": "true" });
  glyph.append(
    svg(doc, "circle", { cx: "12", cy: "12", r: "2.1" }),
    svg(doc, "path", { class: "wa-live-arc wa-live-arc-1", d: "M8.6 8.6a4.8 4.8 0 0 0 0 6.8M15.4 8.6a4.8 4.8 0 0 1 0 6.8" }),
    svg(doc, "path", { class: "wa-live-arc wa-live-arc-2", d: "M5.8 5.8a8.8 8.8 0 0 0 0 12.4M18.2 5.8a8.8 8.8 0 0 1 0 12.4" }),
  );
  disc.append(glyph);
  root.append(style, ring, disc);
  root.addEventListener("click", () => onPress());

  function paint(state: LiveState, pct: number): void {
    root.setAttribute("data-state", state);
    root.setAttribute("aria-pressed", state === "loading" || state === "silent" || state === "hearing" ? "true" : "false");
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    bar.setAttribute("stroke-dasharray", `${p} 100`);
  }
  paint("off", 0);
  return { root, paint };
}
