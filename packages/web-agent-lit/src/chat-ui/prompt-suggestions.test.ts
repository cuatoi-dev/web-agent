import { describe, expect, it } from "vitest";
import { suggestionText, visibleSuggestions } from "./prompt-suggestions.js";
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
