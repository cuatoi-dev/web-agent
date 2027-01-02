import type { HookHandler, UserPromptPayload, UserPromptResult } from "../hooks/user-prompt.types.js";
import type { SessionPreferences } from "../loop/types.js";
import type { MessagePart } from "../types.js";
import type { ImageLimits } from "../utils/types.js";

/** One chip shown under the sent user message. Core never interprets `label`. */
export interface AttachmentChip {
  /** `id` of the provider that produced the chip. */
  providerId: string;
  /** Display text, already human-readable. */
  label: string;
}

/** The single key an attachment provider writes into the `onUserPrompt` `meta`. */
export const ATTACHMENT_CHIPS_KEY = "attachmentChips";

/** Build the `meta` object for a provider's chips. */
export function attachmentChipsMeta(chips: AttachmentChip[]): Record<string, unknown> {
  return { [ATTACHMENT_CHIPS_KEY]: chips };
}

/** Read chips back out of a message's `promptMeta`. Returns [] when absent/malformed. */
export function readAttachmentChips(meta: Record<string, unknown> | undefined): AttachmentChip[] {
  const raw = meta?.[ATTACHMENT_CHIPS_KEY];
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).filter(
    (c): c is AttachmentChip =>
      !!c &&
      typeof (c as { providerId?: unknown }).providerId === "string" &&
      typeof (c as { label?: unknown }).label === "string",
  );
}

/** Metadata key where an `onUserPrompt` handler lists text parts added only for the model. */
export const HIDDEN_PROMPT_TEXT_KEY = "hiddenPromptText";

/** Read hidden prompt text entries back out of `promptMeta`. Accepts a string or string[]. */
export function readHiddenPromptText(meta: Record<string, unknown> | undefined): string[] {
  const raw = meta?.[HIDDEN_PROMPT_TEXT_KEY];
  if (typeof raw === "string") return raw.length > 0 ? [raw] : [];
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).filter((s): s is string => typeof s === "string" && s.length > 0);
}

/** Merge two `promptMeta` objects, concatenating attachment chip arrays and hidden prompt text lists. */
export function mergePromptMeta(
  base: Record<string, unknown> | undefined,
  incoming: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!incoming) return base;
  if (!base) {
    const next: Record<string, unknown> = { ...incoming };
    if (HIDDEN_PROMPT_TEXT_KEY in next) {
      const list = readHiddenPromptText(next);
      if (list.length > 0) next[HIDDEN_PROMPT_TEXT_KEY] = list;
      else delete next[HIDDEN_PROMPT_TEXT_KEY];
    }
    return next;
  }
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(incoming)) {
    if (key === ATTACHMENT_CHIPS_KEY && Array.isArray(next[key]) && Array.isArray(value)) {
      next[key] = [...(next[key] as unknown[]), ...(value as unknown[])];
    } else if (key === HIDDEN_PROMPT_TEXT_KEY) {
      const merged = [
        ...readHiddenPromptText(next),
        ...readHiddenPromptText({ [HIDDEN_PROMPT_TEXT_KEY]: value }),
      ];
      if (merged.length > 0) next[key] = merged;
    } else {
      next[key] = value;
    }
  }
  return next;
}

/** Remove each hidden text entry and the `\n` separator core added on line boundaries. */
export function stripHiddenPromptText(text: string, hidden: readonly string[]): string {
  let result = text;
  for (const h of hidden) {
    if (!h) continue;
    if (result === h) {
      result = "";
    } else if (result.endsWith("\n" + h)) {
      result = result.slice(0, result.length - h.length - 1);
    } else if (result.startsWith(h + "\n")) {
      result = result.slice(h.length + 1);
    } else {
      const mid = "\n" + h + "\n";
      const idx = result.lastIndexOf(mid);
      if (idx !== -1) {
        result = result.slice(0, idx) + "\n" + result.slice(idx + mid.length);
      }
    }
  }
  return result;
}

/** The composer operations the binding hands a provider at mount. */
export interface ComposerApi {
  /** Insert `text` at the composer caret (replacing any selection). One space
   *  is inserted first when the text before the caret does not end in
   *  whitespace; the caret lands after the inserted text and the box is
   *  focused. */
  insertText(text: string): void;
  /** Return the text currently in the composer box. */
  getText(): string;
  /** Append `text` at the end of the composer box. Returns immediately if
   *  `text` is empty. Adds one space first when the box is non-empty and does
   *  not end in whitespace. Keeps caret/selection and does not take focus;
   *  moves the caret to the new end only when the box was focused with the
   *  caret at the old end. */
  appendText(text: string): void;
  /** Replace `previous` at the end of the composer box with `next`. Changes nothing and returns false
   *  when the box does not end with `previous`. An empty `previous` appends, as appendText does. */
  replaceEnd(previous: string, next: string): boolean;
  /** Perform the same action as pressing Send (starts a turn when idle,
   *  queues when busy, does nothing when empty with no attachment). */
  submit(): void;
}

/**
 * A provider's dynamic button presentation, evaluated on mount and whenever
 * the provider notifies a change. Every field falls back to the provider's own
 * static `icon`/`label`, `false`, or no tooltip — a provider with no `view`
 * behaves exactly as one whose `view()` always returns `{}`.
 */
export interface AttachmentProviderView {
  /** Overrides `icon` for this render, e.g. "stop" while recording. */
  icon?: string;
  /** Overrides `label` (the accessible name) for this render. */
  label?: string;
  /** Disables the icon button. */
  disabled?: boolean;
  /** Sets the button's `title` attribute. Undefined removes it. */
  tooltip?: string;
  /** True while the provider is recording or working in the input box. */
  active?: boolean;
  /** 0-100: the binding draws a thin progress ring around the button. Undefined: no ring. */
  progress?: number;
  /** At most 3 characters, drawn over the lower right corner of the button, e.g. "VI". */
  badge?: string;
  /** What a screen reader says for the badge, e.g. "Vietnamese". Default: the badge text. */
  badgeLabel?: string;
  /** When set, mounted in the provider's slot in the composer row instead of
   *  the `<wa-icon-button>`. Same element on every call; the provider owns its
   *  look and its keyboard handling. */
  element?: HTMLElement;
}

/**
 * A range the composer button's menu shows beside its rows, for example a volume
 * slider. Core never interprets the value.
 */
export interface ContextRange {
  /** Accessible name of the slider, for example "Volume". */
  label: string;
  /** Current value, between `min` and `max`. */
  value: number;
  min: number;
  max: number;
  step: number;
  /** Text shown above the slider. Default: the rounded number. */
  format?(value: number): string;
  /** Registry icon name below the slider, for example "volume_up". */
  icon?: string;
  /** Applies `value` at once. `done` true means the user ended the interaction,
   *  so this is the moment to save it. */
  set(value: number, done: boolean): void;
}

/**
 * One entry in the composer's attachment icon array. The binding renders
 * `icon`/`label` and calls `pick()`; everything the attachment MEANS stays
 * inside the provider and reaches the model through `onUserPrompt`.
 */
export interface AttachmentProvider {
  /** Stable, unique id. The binding puts it on the icon as `data-attachment-provider`. */
  id: string;
  /** Accessible name for the icon button. */
  label: string;
  /** Registry icon name, e.g. "attach_file". */
  icon: string;
  /** Dynamic button presentation, re-evaluated on mount and on `subscribe` notifications. */
  view?(): AttachmentProviderView;
  /** Called once when the binding mounts this provider, with the composer
   *  operations it can call. Optional. */
  attachComposer?(api: ComposerApi): void;
  /**
   * When present and non-empty, a press of the icon opens a menu of these
   * entries instead of calling `pick()`. The chosen entry's `id` is passed to
   * `pick()`, inside the menu item's click, so the browser still sees a user
   * action (a file or folder picker needs one).
   */
  choices?(): { id: string; label: string }[];
  /** User activated the icon, or chose `choiceId` from `choices()`. */
  pick(choiceId?: string): void | Promise<void>;
  /** Called once when the binding mounts this provider, before the first
   *  `onSessionChange`. The same object always reads and writes the active chat. */
  attachPreferences?(prefs: SessionPreferences): void;
  /**
   * The entries of the button's context menu: right-click, the Menu key,
   * Shift+F10, or a touch held for 500 ms. Empty or absent: the browser shows
   * its own menu. `checked` draws the state, `badge` is shown at the end of the row.
   */
  contextChoices?(): { id: string; label: string; badge?: string; checked?: boolean }[];
  /** The user chose an entry of `contextChoices()`. */
  pickContext?(id: string): void;
  /**
   * A range shown as a narrow column beside the entries of the context menu,
   * with or without entries. It makes the button open on hover as well.
   */
  contextRange?(): ContextRange;
  /** True while the provider holds data the next Send would contribute. */
  hasPending(): boolean;
  /**
   * Contributes this provider's `MessagePart[]` (and its chips, via
   * `attachmentChipsMeta`) to the outgoing message, then clears its own
   * pending data. Merged into `hooks.onUserPrompt` by core.
   */
  onUserPrompt: HookHandler<UserPromptPayload, UserPromptResult | void>;
  /**
   * A stable element the binding mounts inside the input box, above the text
   * field — previews, hidden inputs, anything the provider owns. Same element
   * on every call. When it shows nothing, every direct child other than
   * `<style>` and `<input>` must be empty, so the binding can hide it.
   */
  slot?(): HTMLElement | null;
  /** Notifies the binding that `hasPending()`/`slot()` changed. Returns an unsubscribe fn. */
  subscribe?(listener: () => void): () => void;
  /**
   * Called when the active chat changes for this provider: at start, on a new
   * chat, on a session switch, and once with the current chat when this
   * provider is added later. The binding remembers the last id it gave each
   * provider, so it is called once per change. A throw is logged and ignored.
   */
  onSessionChange?(sessionId: string): void;
  /** Composer event participation. Return true when the provider consumed the event. */
  onPaste?(e: ClipboardEvent): boolean;
  onDragOver?(e: DragEvent): boolean;
  onDrop?(e: DragEvent): boolean;
  /** Re-adopt parts from a queued message the user pulled back into the composer. */
  restorePending?(parts: MessagePart[]): void;
  /** Released from the session's dispose(). */
  dispose?(): void;
}

export interface ImageAttachmentProviderOptions {
  /** Read live so a host changing `images` mid-session takes effect. */
  limits?: () => ImageLimits | undefined;
  /** Toast sink. Optional — no notifications when omitted. */
  onNotify?: (message: string, type: "error" | "info") => void;
}
