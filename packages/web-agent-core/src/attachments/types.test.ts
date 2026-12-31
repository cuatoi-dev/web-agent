import { describe, it, expect } from "vitest";
import {
  ATTACHMENT_CHIPS_KEY,
  HIDDEN_PROMPT_TEXT_KEY,
  attachmentChipsMeta,
  mergePromptMeta,
  readAttachmentChips,
  readHiddenPromptText,
  stripHiddenPromptText,
  type AttachmentProvider,
  type AttachmentProviderView,
} from "./types.js";

/** The exact fallback formula `chat-panel-elements.ts`'s `_updateProviderButton`
 *  applies to a provider's `view()` — a provider with no `view` (or one that
 *  returns `{}`) must behave identically to its own static `icon`/`label`,
 *  not disabled, no tooltip. */
function resolveView(p: AttachmentProvider): { icon: string; label: string; disabled: boolean; tooltip: string | undefined } {
  const v = p.view?.() ?? {};
  return {
    icon: v.icon ?? p.icon,
    label: v.label ?? p.label,
    disabled: v.disabled ?? false,
    tooltip: v.tooltip,
  };
}

describe("readAttachmentChips", () => {
  it("returns [] for undefined, missing key, and non-array value", () => {
    expect(readAttachmentChips(undefined)).toEqual([]);
    expect(readAttachmentChips({})).toEqual([]);
    expect(readAttachmentChips({ [ATTACHMENT_CHIPS_KEY]: "invalid" })).toEqual([]);
  });

  it("drops malformed entries and keeps well-formed ones", () => {
    const raw = [
      { providerId: "a", label: "x" },
      { providerId: 1, label: "y" },
      { label: "z" },
      null,
      undefined,
      "string",
    ];
    expect(readAttachmentChips({ [ATTACHMENT_CHIPS_KEY]: raw })).toEqual([
      { providerId: "a", label: "x" },
    ]);
  });

  it("attachmentChipsMeta round-trips through readAttachmentChips", () => {
    const chips = [
      { providerId: "image", label: "1 image" },
      { providerId: "custom", label: "Custom attachment" },
    ];
    const meta = attachmentChipsMeta(chips);
    expect(readAttachmentChips(meta)).toEqual(chips);
  });
});

describe("readHiddenPromptText", () => {
  it("returns [] for undefined, missing key, empty string, and non-string/non-array", () => {
    expect(readHiddenPromptText(undefined)).toEqual([]);
    expect(readHiddenPromptText({})).toEqual([]);
    expect(readHiddenPromptText({ [HIDDEN_PROMPT_TEXT_KEY]: "" })).toEqual([]);
    expect(readHiddenPromptText({ [HIDDEN_PROMPT_TEXT_KEY]: 42 })).toEqual([]);
    expect(readHiddenPromptText({ [HIDDEN_PROMPT_TEXT_KEY]: { a: 1 } })).toEqual([]);
  });

  it("returns [s] for a plain string", () => {
    expect(readHiddenPromptText({ [HIDDEN_PROMPT_TEXT_KEY]: "Answer in French" })).toEqual([
      "Answer in French",
    ]);
  });

  it("filters invalid and empty entries out of an array", () => {
    expect(
      readHiddenPromptText({ [HIDDEN_PROMPT_TEXT_KEY]: ["H1", "", 3, null, "H2"] }),
    ).toEqual(["H1", "H2"]);
  });
});

describe("mergePromptMeta", () => {
  it("normalizes a single string to a one-item list", () => {
    expect(mergePromptMeta(undefined, { [HIDDEN_PROMPT_TEXT_KEY]: "H1" })).toEqual({
      [HIDDEN_PROMPT_TEXT_KEY]: ["H1"],
    });
  });

  it("concatenates string + string into an ordered list", () => {
    const merged = mergePromptMeta(
      { [HIDDEN_PROMPT_TEXT_KEY]: "H1" },
      { [HIDDEN_PROMPT_TEXT_KEY]: "H2" },
    );
    expect(merged?.[HIDDEN_PROMPT_TEXT_KEY]).toEqual(["H1", "H2"]);
  });

  it("concatenates array + string into one list", () => {
    const merged = mergePromptMeta(
      { [HIDDEN_PROMPT_TEXT_KEY]: ["H1", "H2"] },
      { [HIDDEN_PROMPT_TEXT_KEY]: "H3" },
    );
    expect(merged?.[HIDDEN_PROMPT_TEXT_KEY]).toEqual(["H1", "H2", "H3"]);
  });

  it("an empty string does not erase existing entries", () => {
    const merged = mergePromptMeta(
      { [HIDDEN_PROMPT_TEXT_KEY]: ["H1"] },
      { [HIDDEN_PROMPT_TEXT_KEY]: "" },
    );
    expect(merged?.[HIDDEN_PROMPT_TEXT_KEY]).toEqual(["H1"]);
  });

  it("still concatenates attachment chips", () => {
    const merged = mergePromptMeta(
      { [ATTACHMENT_CHIPS_KEY]: [{ providerId: "a", label: "A" }] },
      { [ATTACHMENT_CHIPS_KEY]: [{ providerId: "b", label: "B" }] },
    );
    expect(readAttachmentChips(merged)).toEqual([
      { providerId: "a", label: "A" },
      { providerId: "b", label: "B" },
    ]);
  });

  it("unrelated keys are overwritten by the later value", () => {
    const merged = mergePromptMeta({ foo: 1, bar: 2 }, { foo: 9 });
    expect(merged).toEqual({ foo: 9, bar: 2 });
  });

  it("returns base unchanged when incoming is undefined", () => {
    const base = { foo: 1 };
    expect(mergePromptMeta(base, undefined)).toBe(base);
  });
});

describe("stripHiddenPromptText", () => {
  it("removes a hidden line at the start, end, middle, or the whole text", () => {
    expect(stripHiddenPromptText("H\nuser", ["H"])).toBe("user");
    expect(stripHiddenPromptText("user\nH", ["H"])).toBe("user");
    expect(stripHiddenPromptText("a\nH\nb", ["H"])).toBe("a\nb");
    expect(stripHiddenPromptText("H", ["H"])).toBe("");
  });

  it("removes a multi-line hidden text entry", () => {
    expect(stripHiddenPromptText("hello\nline one\nline two", ["line one\nline two"])).toBe(
      "hello",
    );
  });

  it("removes two hidden entries and their separators", () => {
    expect(stripHiddenPromptText("hello\nH1\nH2", ["H1", "H2"])).toBe("hello");
  });

  it("removes one occurrence per list entry when the same hidden text is listed twice", () => {
    expect(stripHiddenPromptText("a\nH\nb\nH", ["H", "H"])).toBe("a\nb");
    expect(stripHiddenPromptText("a\nH\nb\nH", ["H"])).toBe("a\nH\nb");
  });

  it("does not corrupt user text that contains the hidden text as a substring", () => {
    expect(stripHiddenPromptText("say H please\nH", ["H"])).toBe("say H please");
  });

  it("removes the trailing hidden line first when the user's first line equals the hidden text", () => {
    expect(stripHiddenPromptText("H\nplease\nH", ["H"])).toBe("H\nplease");
    expect(stripHiddenPromptText("H\nH", ["H"])).toBe("H");
    expect(stripHiddenPromptText("a\nH\nb\nH\nc", ["H"])).toBe("a\nH\nb\nc");
  });
});

describe("AttachmentProviderView", () => {
  it("accepts active: boolean and omits it when not set", () => {
    const off: AttachmentProviderView = {};
    const on: AttachmentProviderView = { active: true };
    expect(off.active).toBeUndefined();
    expect(on.active).toBe(true);
  });
});

describe("AttachmentProviderView fallback", () => {
  const base: AttachmentProvider = {
    id: "stub",
    label: "Static label",
    icon: "attach_file",
    pick: () => {},
    hasPending: () => false,
    onUserPrompt: () => undefined,
  };

  it("a provider with no view() resolves to its static icon/label, enabled, no tooltip", () => {
    expect(resolveView(base)).toEqual({
      icon: "attach_file",
      label: "Static label",
      disabled: false,
      tooltip: undefined,
    });
  });

  it("a view() returning {} resolves identically to no view() at all", () => {
    expect(resolveView({ ...base, view: () => ({}) })).toEqual(resolveView(base));
  });

  it("view() fields override the static ones only where present", () => {
    expect(resolveView({ ...base, view: () => ({ icon: "stop" }) })).toEqual({
      icon: "stop",
      label: "Static label",
      disabled: false,
      tooltip: undefined,
    });
    expect(resolveView({ ...base, view: () => ({ disabled: true, tooltip: "Turn on the agent in this tab to record" }) })).toEqual({
      icon: "attach_file",
      label: "Static label",
      disabled: true,
      tooltip: "Turn on the agent in this tab to record",
    });
  });

  it("an explicit tooltip: undefined still removes any earlier tooltip", () => {
    expect(resolveView({ ...base, view: () => ({ tooltip: undefined }) }).tooltip).toBeUndefined();
  });
});

describe("AttachmentProvider.onSessionChange", () => {
  const base: AttachmentProvider = {
    id: "stub",
    label: "Stub",
    icon: "attach_file",
    pick: () => {},
    hasPending: () => false,
    onUserPrompt: () => undefined,
  };

  it("an AttachmentProvider may omit onSessionChange", () => {
    expect("onSessionChange" in base).toBe(false);
    expect(resolveView(base)).toEqual({
      icon: "attach_file",
      label: "Stub",
      disabled: false,
      tooltip: undefined,
    });
  });

  it("a provider with onSessionChange still satisfies AttachmentProvider", () => {
    const seen: string[] = [];
    const withHook: AttachmentProvider = {
      ...base,
      onSessionChange: (sessionId: string) => { seen.push(sessionId); },
    };
    withHook.onSessionChange?.("chat-1");
    expect(seen).toEqual(["chat-1"]);
  });
});
