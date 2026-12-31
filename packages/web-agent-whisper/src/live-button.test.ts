import { describe, expect, it, vi } from "vitest";
import { createLiveButton } from "./live-button.js";

describe("createLiveButton", () => {
  it("returns a button with style, initial off state and aria-pressed false", () => {
    const onPress = vi.fn();
    const { root } = createLiveButton(document, onPress);
    expect(root.tagName).toBe("BUTTON");
    expect(root.type).toBe("button");
    const style = root.querySelector("style");
    expect(style?.textContent).toContain("button.wa-live-btn");
    expect(root.getAttribute("data-state")).toBe("off");
    expect(root.getAttribute("aria-pressed")).toBe("false");
  });

  it("paints loading percent and clamps to 0-100", () => {
    const btn = createLiveButton(document, () => undefined);
    const bar = btn.root.querySelector(".wa-live-ring-bar");
    btn.paint("loading", 48);
    expect(btn.root.getAttribute("data-state")).toBe("loading");
    expect(btn.root.getAttribute("aria-pressed")).toBe("true");
    expect(bar?.getAttribute("stroke-dasharray")).toBe("48 100");
    btn.paint("loading", 150);
    expect(bar?.getAttribute("stroke-dasharray")).toBe("100 100");
  });

  it("sets aria-pressed by state", () => {
    const btn = createLiveButton(document, () => undefined);
    btn.paint("silent", 0);
    expect(btn.root.getAttribute("aria-pressed")).toBe("true");
    btn.paint("hearing", 0);
    expect(btn.root.getAttribute("aria-pressed")).toBe("true");
    btn.paint("starting", 0);
    expect(btn.root.getAttribute("aria-pressed")).toBe("false");
  });

  it("calls onPress on click", () => {
    const onPress = vi.fn();
    const { root } = createLiveButton(document, onPress);
    root.click();
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
