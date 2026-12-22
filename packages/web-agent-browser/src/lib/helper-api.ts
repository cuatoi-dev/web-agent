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

/** The parent element, or a ShadowRoot's host when the node is a direct child
 *  of the shadow root. */
function parentElementOrShadowHost(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const parent = el.parentNode;
  return parent instanceof ShadowRoot ? parent.host : null;
}

/** Step 3 of hitTest: the next node up from `el`, preferring an assigned slot.
 *  `assignedSlot` is null when the slot lives in a closed shadow root, so look
 *  for the slot in the target's own roots (`roots`) instead. */
function parentForWalk(el: Element, roots: (Document | ShadowRoot)[]): Element | null {
  if (el.assignedSlot) return el.assignedSlot;
  const host = el.parentElement;
  if (host) {
    const root = roots.find(
      (r): r is ShadowRoot => r instanceof ShadowRoot && r.host === host,
    );
    if (root) {
      for (const slot of root.querySelectorAll("slot")) {
        if (slot.assignedNodes({ flatten: true }).includes(el)) return slot;
      }
    }
  }
  return parentElementOrShadowHost(el);
}

/** The document or outermost shadow root that contains `node`. */
function enclosingRoot(node: Node): Document | ShadowRoot | null {
  let cur: Node | null = node;
  while (cur) {
    if (cur instanceof Document || cur instanceof ShadowRoot) return cur;
    cur = cur.parentNode;
  }
  return null;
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

/** The point 5 px inside the element's border box bottom-right corner, in
 *  this frame's coordinates — the browser's resize grip for `resize: both`.
 *  The inset is clamped so a box smaller than 10 px keeps the point inside. */
function cornerPoint(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  const inset = Math.min(5, Math.floor(r.width / 2), Math.floor(r.height / 2));
  return { x: r.right - inset, y: r.bottom - inset };
}

/** What is painted at the click point (the content-box centre, or the
 *  bottom-right corner point when `at` is "bottom-right"), used to warn
 *  when a click may have landed on a covering element instead. Follows
 *  Playwright 1.58.2's InjectedScript.expectHitTarget rule (Apache-2.0),
 *  reimplemented here: collect the target's roots outward to the document,
 *  hit-test from the document inward, then walk up through slots, parents and
 *  shadow hosts. A null hit (outside the viewport) is not covered. */
export function hitTest(el: Element, at?: "bottom-right"): HitTestResult {
  const { x, y } = at === "bottom-right" ? cornerPoint(el) : contentCenter(el);
  const view = el.ownerDocument.defaultView ?? window;

  // 1. Collect the target's roots, from the target outward to the document.
  const roots: (Document | ShadowRoot)[] = [];
  let p: Element | null = el;
  while (p) {
    const root = enclosingRoot(p);
    if (!root) break;
    roots.push(root);
    if (root instanceof Document) break;
    p = root.host;
  }

  // 2. Hit-test from the document inward.
  let hit: Element | null = null;
  for (let i = roots.length - 1; i >= 0; i--) {
    const root = roots[i];
    const elements = Array.from(root.elementsFromPoint(x, y));
    const single = root.elementFromPoint(x, y);
    if (
      single &&
      elements[0] &&
      parentElementOrShadowHost(single) === elements[0] &&
      view.getComputedStyle(single).display === "contents"
    ) {
      elements.unshift(single);
    }
    if (elements[0] && elements[0].shadowRoot === root && elements[1] === single) {
      elements.shift();
    }
    const inner = elements[0];
    if (!inner) break;
    hit = inner;
    const deeper = i > 0 ? roots[i - 1] : undefined;
    const nextHost = deeper instanceof ShadowRoot ? deeper.host : null;
    if (i > 0 && inner !== nextHost) break;
  }
  if (!hit) return { covered: false };

  // 3. Walk up from the hit, through slots, parents and shadow hosts.
  const chain: Element[] = [];
  let cur: Element | null = hit;
  while (cur && cur !== el) {
    chain.push(cur);
    cur = parentForWalk(cur, roots);
  }
  if (cur === el) return { covered: false };
  return { covered: true, desc: describeElement(chain[0] ?? el.ownerDocument.documentElement) };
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
