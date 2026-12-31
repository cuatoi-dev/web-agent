import { describe, expect, it } from "vitest";
import { slotShowsContent, suggestionText, visibleSuggestions } from "./prompt-suggestions.js";
import type { ChatSuggestion } from "./types.js";

const IDLE = { hasMessages: false, running: false };
const THREE: ChatSuggestion[] = [{ label: "A" }, { label: "B" }, { label: "C" }];
const FIVE: ChatSuggestion[] = [...THREE, { label: "D" }, { label: "E" }];

describe("visibleSuggestions", () => {
  it("shows the entries of an empty idle session in order", () => {
    expect(visibleSuggestions(THREE, IDLE)).toEqual(THREE);
  });

  it("shows nothing when the session has messages", () => {
    expect(visibleSuggestions(THREE, { hasMessages: true, running: false })).toEqual([]);
  });

  it("shows nothing while a turn is running", () => {
    expect(visibleSuggestions(THREE, { hasMessages: false, running: true })).toEqual([]);
  });

  it("shows nothing for an undefined or empty list", () => {
    expect(visibleSuggestions(undefined, IDLE)).toEqual([]);
    expect(visibleSuggestions([], IDLE)).toEqual([]);
  });

  it("caps a longer list at its first 3 entries without changing the input", () => {
    const input = [...FIVE];
    expect(visibleSuggestions(input, IDLE)).toEqual(THREE);
    expect(input).toEqual(FIVE);
  });

  it("shows a single entry", () => {
    expect(visibleSuggestions([{ label: "A" }], IDLE)).toHaveLength(1);
  });

  it("skips blank and non-string labels before it applies the cap", () => {
    const list = [{ label: "  " }, { label: "Ok" }, {} as never, { label: "Third" }, { label: "Fourth" }, { label: "Fifth" }];
    expect(visibleSuggestions(list, IDLE).map((s) => s.label)).toEqual(["Ok", "Third", "Fourth"]);
  });

  it("shows nothing while the input box holds text", () => {
    expect(visibleSuggestions(THREE, { ...IDLE, composerEmpty: false })).toEqual([]);
  });

  it("shows the entries when the box is empty and no provider is busy", () => {
    expect(visibleSuggestions(THREE, { ...IDLE, composerEmpty: true, providerBusy: false })).toEqual(THREE);
  });

  it("shows nothing while a provider is busy", () => {
    expect(visibleSuggestions(THREE, { ...IDLE, providerBusy: true })).toEqual([]);
  });
});

describe("slotShowsContent", () => {
  const slotted = (...children: Node[]) => {
    const root = document.createElement("div");
    root.setAttribute("data-attachment-slot", "x");
    root.append(...children);
    return root;
  };

  it("returns false for null and undefined", () => {
    expect(slotShowsContent(null)).toBe(false);
    expect(slotShowsContent(undefined)).toBe(false);
  });

  it("returns false for a root without data-attachment-slot, empty or with text", () => {
    const empty = document.createElement("div");
    expect(slotShowsContent(empty)).toBe(false);
    const withText = document.createElement("div");
    withText.textContent = "Always shown";
    expect(slotShowsContent(withText)).toBe(false);
  });

  it("returns false for a slotted root with no children", () => {
    expect(slotShowsContent(slotted())).toBe(false);
  });

  it("ignores style and input direct children", () => {
    const style = document.createElement("style");
    style.textContent = ".x { color: red; }";
    const input = document.createElement("input");
    expect(slotShowsContent(slotted(style, input))).toBe(false);
  });

  it("returns false for an empty direct child element", () => {
    expect(slotShowsContent(slotted(document.createElement("div")))).toBe(false);
  });

  it("returns true when a direct child has an element child", () => {
    const div = document.createElement("div");
    div.appendChild(document.createElement("span"));
    expect(slotShowsContent(slotted(div))).toBe(true);
  });

  it("returns true when a direct child has non-empty text", () => {
    const div = document.createElement("div");
    div.textContent = "Error";
    expect(slotShowsContent(slotted(div))).toBe(true);
  });

  it("returns false for a zero-length text node", () => {
    const div = document.createElement("div");
    div.appendChild(document.createTextNode(""));
    expect(slotShowsContent(slotted(div))).toBe(false);
  });

  it("returns false for a comment node", () => {
    const div = document.createElement("div");
    div.appendChild(document.createComment("x"));
    expect(slotShowsContent(slotted(div))).toBe(false);
  });

  it("returns true for a whitespace text node", () => {
    const div = document.createElement("div");
    div.appendChild(document.createTextNode(" "));
    expect(slotShowsContent(slotted(div))).toBe(true);
  });
});

describe("suggestionText", () => {
  it("sends the prompt when there is one", () => {
    const prompt = "Find my most recent order and tell me its status.";
    expect(suggestionText({ label: "Track my last order", prompt })).toBe(prompt);
  });

  it("sends the trimmed label when there is no prompt", () => {
    expect(suggestionText({ label: "  Show all cats  " })).toBe("Show all cats");
  });

  it("falls back to the label when the prompt is blank", () => {
    expect(suggestionText({ label: "Show all cats", prompt: "   " })).toBe("Show all cats");
  });

  it("keeps a slash command as the sent text", () => {
    expect(suggestionText({ label: " /compact " })).toBe("/compact");
  });
});
