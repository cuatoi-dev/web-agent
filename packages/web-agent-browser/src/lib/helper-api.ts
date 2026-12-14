// The ref tools' page-side half. The side panel installs the bundle
// built from this module into an isolated world (Page.createIsolatedWorld), so
// the page's own scripts can neither see nor change it. Every function takes
// the element itself: the isolated world has no RefTable and no DomAdapter.
import {
  describeElementParts,
  disabledRef,
  blockedByPolicy,
  resolveAgentPermission,
} from "@cuatoi/web-agent-dom";
import { cssIn, journalTarget, locatorSet } from "./locator-builder";
import { runVerify } from "./page-verify";
import type { ElementTarget, FileSpec, LocatorSet, VerifyInput, VerifyOutcome } from "./types";
import type { HelperDescribe, HitTestResult } from "./helper-api.types";

export type { HelperDescribe, HitTestResult } from "./helper-api.types";

/** `<role> "<name>"` — the same text `DomAdapter.describeElement` produces
 *  (packages/web-agent-dom/src/adapters/dom-adapter.ts:183-186). */
function describeElement(el: Element): string {
  const { role, name } = describeElementParts(el);
  return name ? `${role} "${name}"` : role;
}

/** True when the walk from `node` up through parentNode, and from a ShadowRoot
 *  to its host, reaches `el`. Crosses open shadow boundaries. */
export function composedContains(el: Element, node: Element | null): boolean {
  let cur: Node | null = node;
  while (cur) {
    if (cur === el) return true;
    cur = cur.parentNode ?? (cur instanceof ShadowRoot ? cur.host : null);
  }
  return false;
}

/** True when `hit` is a shadow host whose root we could not enter (a closed
 *  root) and its light DOM contains `el`. */
export function isShadowHostOf(hit: Element, el: Element): boolean {
  return hit.shadowRoot == null && composedContains(hit, el);
}

/** The centre of the element's content box, in this frame's coordinates.
 *  Same point `debugger-helper-world.ts` centre() takes from the CDP box
 *  model's content quad. Transforms are out of scope. */
function contentCenter(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  const view = el.ownerDocument.defaultView ?? window;
  const cs = view.getComputedStyle(el);
  const n = (v: string) => parseFloat(v) || 0;
  const bl = n(cs.borderLeftWidth);
  const br = n(cs.borderRightWidth);
  const bt = n(cs.borderTopWidth);
  const bb = n(cs.borderBottomWidth);
  const pl = n(cs.paddingLeft);
  const pr = n(cs.paddingRight);
  const pt = n(cs.paddingTop);
  const pb = n(cs.paddingBottom);
  return {
    x: r.left + bl + pl + (r.width - bl - br - pl - pr) / 2,
    y: r.top + bt + pt + (r.height - bt - bb - pt - pb) / 2,
  };
}

/** What is painted at the click point (the content-box centre), used to warn
 *  when a click may have landed on a covering element instead. Walks down open
 *  shadow roots the way Playwright's hit test does. `elementFromPoint` returns
 *  null outside the viewport, which is not covered. */
export function hitTest(el: Element): HitTestResult {
  const { x, y } = contentCenter(el);
  let hit = el.ownerDocument.elementFromPoint(x, y);
  while (hit != null && hit.shadowRoot != null) {
    const inner = hit.shadowRoot.elementFromPoint?.(x, y) ?? null;
    if (inner == null || inner === hit) break;
    hit = inner;
  }
  if (!hit || hit === el || composedContains(el, hit) || isShadowHostOf(hit, el)) {
    return { covered: false };
  }
  return { covered: true, desc: describeElement(hit) };
}

export function describe(el: Element, ref: string): HelperDescribe {
  if (!el.isConnected) {
    return { connected: false, name: "", desc: "", permission: "allow", disabled: false };
  }
  const { name } = describeElementParts(el);
  const desc = describeElement(el);
  const { permission, reason } = resolveAgentPermission(el);
  const disabled = el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
  const out: HelperDescribe = { connected: true, name, desc, permission, disabled };
  if (reason !== undefined) out.reason = reason;
  if (disabled) out.refusal = disabledRef(ref, name);
  else if (permission === "block") out.refusal = blockedByPolicy(ref, name, reason);
  return out;
}

/** The target for `el`, once an action has been performed on it. Same
 *  label shape `content-act-by-ref.ts:195` and `:281` built today. */
export function target(el: Element, ref: string, desc: string): ElementTarget {
  return journalTarget(el, document, `[${ref}] ${desc}`);
}

/** The neutral locator set for `el`, in this frame's document. */
export function locator(el: Element): LocatorSet {
  return locatorSet(el, document);
}

/** The CSS for ONE `<iframe>`/`<frame>` element, from the
 *  same walk as the locator set's `css`. "" for any other element, and for a
 *  frame inside a shadow root, which has no page-level CSS. */
export function iframeSelector(el: Element): { selector: string } {
  const tag = el.localName;
  if (tag !== "iframe" && tag !== "frame") return { selector: "" };
  if (el.getRootNode() !== document) return { selector: "" };
  return { selector: cssIn(document, el) ?? "" };
}

export function verify(el: Element, input: VerifyInput, agentUiSelector: string): VerifyOutcome {
  return runVerify(input, { agentUiSelector, el }, document);
}

export function fillPrepare(el: Element, ref: string): { ok: true; hadText: boolean } | { ok: false; message: string } {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.focus();
    el.select();
    return { ok: true, hadText: el.value.length > 0 };
  }
  if (el instanceof HTMLElement && (el.isContentEditable || el.getAttribute("contenteditable") === "true")) {
    el.focus();
    window.getSelection()?.selectAllChildren(el);
    return { ok: true, hadText: (el.textContent ?? "").length > 0 };
  }
  // Same text DomAdapter's fill throws today (web-agent-dom interactions.ts:164).
  return { ok: false, message: `Ref ${ref} is not a text input, textarea, or contenteditable.` };
}

export function readValue(el: Element): { value?: string } {
  if ("value" in el) return { value: (el as HTMLInputElement).value };
  const text = el.textContent;
  return text === null ? {} : { value: text };
}

export function setFiles(
  el: Element,
  ref: string,
  specs: FileSpec[],
): { ok: true; desc: string; sizes: number[]; target: ElementTarget } | { ok: false; message: string } {
  const desc = describeElement(el);
  if (!(el instanceof HTMLInputElement) || el.type !== "file") {
    return { ok: false, message: `Element [${ref}] ${desc} is not a file input.` };
  }
  if (specs.length > 1 && !el.multiple) {
    return { ok: false, message: `Element [${ref}] ${desc} accepts one file.` };
  }
  try {
    const t = target(el, ref, desc);
    const dt = new DataTransfer();
    const sizes: number[] = [];
    for (const spec of specs) {
      const content =
        typeof spec.text === "string"
          ? new Blob([spec.text])
          : typeof spec.base64 === "string"
            ? Uint8Array.from(atob(spec.base64), (c) => c.charCodeAt(0))
            : new Uint8Array(spec.size ?? 0).fill((spec.fill ?? "").charCodeAt(0));
      const file = new File([content], spec.name, { type: spec.mimeType });
      dt.items.add(file);
      sizes.push(file.size);
    }
    el.files = dt.files;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, desc, sizes, target: t };
  } catch (e) {
    // For example atob() on base64 that is not valid.
    const message = e instanceof Error ? e.message || String(e) : String(e);
    return { ok: false, message };
  }
}

export { selectPrepare, selectExecute } from "./helper-api-actions";
export { screenshotSelect, screenshotHighlight, screenshotRestore, screenshotScroll } from "./helper-screenshot";
