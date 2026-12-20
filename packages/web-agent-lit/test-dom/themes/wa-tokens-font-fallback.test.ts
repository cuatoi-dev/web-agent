import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// Feeds the real token file to jsdom's cascade and reads each font token on
// the element that carries data-theme. jsdom 24 never fills in var() inside
// font-family, and does not pass custom properties to children, so the
// token value on the themed element is what this tier can observe. The real
// computed font-family is checked in Chrome by the live proof.
const css = readFileSync(
  path.resolve(__dirname, "../../src/themes/wa-tokens.css"),
  "utf-8",
);

const FALLBACK =
  'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const THEMES = ["wa1-dark", "wa2-dark", "wa2-light"] as const;
const TOKENS = [
  "--wa-font-family",
  "--wa-font-family-bold",
  "--wa-font-family-light",
  "--wa-font-family-semibold",
] as const;

describe("wa-tokens.css font-family fallback", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  for (const theme of THEMES) {
    it(`every font token in ${theme} names one family, then the generic fallback`, () => {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.appendChild(style);
      const el = document.createElement("div");
      el.setAttribute("data-theme", theme);
      document.body.appendChild(el);

      const computed = getComputedStyle(el);
      for (const token of TOKENS) {
        const value = computed.getPropertyValue(token).trim();
        expect(value, token).toMatch(/^"[^"]+", /);
        expect(value.endsWith(`, ${FALLBACK}`), `${token} = ${value}`).toBe(true);
        expect(value, token).toContain("sans-serif");
      }
    });
  }
});
