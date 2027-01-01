// The context menu, the badge and the preferences of the composer buttons.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentChatPanel } from "../../src/chat-ui/chat-panel.js";
import type {
  AgentSession, AttachmentProvider, AttachmentProviderView, SessionPreferences, SessionState,
} from "@cuatoi/web-agent-core";

if (!customElements.get("agent-chat-panel")) customElements.define("agent-chat-panel", AgentChatPanel);

function makeSession(activeSessionId = "s1") {
  const state = {
    activeSessionId, sessions: [], messages: [], running: false, compacting: false, canCompact: false,
    error: undefined, contextWindow: { used: 0, total: 1000, percent: 0 }, queuedMessages: [],
  } as unknown as SessionState;
  const subscribers = new Set<(s: SessionState) => void>();
  const values = new Map<string, unknown>([["k", "stored"]]);
  const session = {
    getState: () => state,
    subscribe(cb: (s: SessionState) => void) { subscribers.add(cb); cb(state); return () => subscribers.delete(cb); },
    subscribeEvents: () => () => {},
    updateConfig: () => {},
    availableTools: () => [],
    getAttachmentProviders: () => [],
    preferences: { get: (k: string) => values.get(k), set: (k: string, v: unknown) => void values.set(k, v) },
  } as unknown as AgentSession;
  const emit = (patch: Partial<SessionState>) => {
    Object.assign(state, patch);
    for (const cb of subscribers) cb({ ...state });
  };
  return { session, emit, values };
}

const CHOICES = [
  { id: "en", label: "English", badge: "EN", checked: false },
  { id: "vi", label: "Vietnamese", badge: "VI", checked: true },
];

function makeProvider(id: string, over: Partial<AttachmentProvider> = {}) {
  let view: AttachmentProviderView = {};
  let changed = () => {};
  const pick = vi.fn();
  const pickContext = vi.fn();
  const provider: AttachmentProvider = {
    id, label: "Dictate", icon: "mic", pick, pickContext,
    hasPending: () => false,
    onUserPrompt: () => undefined,
    view: () => view,
    subscribe(listener) { changed = listener; return () => {}; },
    contextChoices: () => CHOICES,
    ...over,
  };
  return { provider, pick, pickContext, setView(v: AttachmentProviderView) { view = v; changed(); } };
}

/** jsdom 24 has no PointerEvent. */
function pointer(type: string, over: { x?: number; y?: number; pointerType?: string } = {}): MouseEvent {
  const e = new MouseEvent(type, {
    bubbles: true, composed: true, cancelable: true, clientX: over.x ?? 10, clientY: over.y ?? 10,
  });
  return Object.assign(e, { pointerId: 1, isPrimary: true, pointerType: over.pointerType ?? "touch" });
}

describe("AgentChatPanel — composer context menu", () => {
  let panel: AgentChatPanel;

  async function mount(providers: AttachmentProvider[], session = makeSession().session) {
    panel = document.createElement("agent-chat-panel");
    panel.session = session;
    panel.imageInput = false;
    panel.attachmentProviders = providers;
    document.body.appendChild(panel);
    await panel.updateComplete;
  }
  const host = (id: string) => panel.querySelector<HTMLElement>(`.composer-controls [data-attachment-provider="${id}"]`)!;
  const inner = (id: string) => host(id).querySelector("button")!;
  const menu = () => panel.querySelector<HTMLElement & { open: boolean }>("wa-menu.wa-attach-menu")!;
  const rows = () => Array.from(menu().querySelectorAll("button"));
  async function fire(target: Element, e: Event) {
    target.dispatchEvent(e);
    await panel.updateComplete;
    return e.defaultPrevented;
  }
  const rightClick = (target: Element) =>
    fire(target, new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }));
  const key = (target: Element, init: KeyboardEventInit) =>
    fire(target, new KeyboardEvent("keydown", { bubbles: true, composed: true, cancelable: true, ...init }));

  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  afterEach(() => { panel.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("M1 right-click opens the menu at the button, without pick()", async () => {
    const a = makeProvider("a");
    await mount([a.provider]);
    expect(await rightClick(inner("a"))).toBe(true);
    expect(menu().open).toBe(true);
    expect(menu().getAttribute("anchor-id")).toBe(host("a").id);
    expect(rows().map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    expect(document.activeElement).toBe(rows()[1]);
    expect(a.pick).not.toHaveBeenCalled();
  });

  it.each([
    ["no contextChoices", { contextChoices: undefined }],
    ["empty contextChoices", { contextChoices: () => [] }],
    ["a disabled button", { view: () => ({ disabled: true }) }],
  ])("M2 %s: the browser's menu is not stopped", async (_name, over) => {
    await mount([makeProvider("a", over).provider]);
    expect(await rightClick(host("a"))).toBe(false);
    expect(await key(host("a"), { key: "ContextMenu" })).toBe(false);
    expect(menu().open).toBe(false);
  });

  it("M3 the Menu key and Shift+F10 open it; F10 does not; a second event is only stopped", async () => {
    await mount([makeProvider("a").provider]);
    expect(await key(inner("a"), { key: "F10" })).toBe(false);
    expect(menu().open).toBe(false);
    expect(await key(inner("a"), { key: "F10", shiftKey: true })).toBe(true);
    expect(menu().open).toBe(true);
    await key(rows()[0], { key: "Escape" });
    expect(menu().open).toBe(false);

    await key(inner("a"), { key: "ContextMenu" });
    const first = rows()[0];
    expect(await rightClick(rows()[1])).toBe(true); // the browser's event, now on the focused row
    expect(await rightClick(inner("a"))).toBe(true);
    expect(rows()[0]).toBe(first);
  });

  it("M4 a touch of 500 ms opens it, and only the click of that touch is ignored", async () => {
    const a = makeProvider("a");
    await mount([a.provider]);
    inner("a").dispatchEvent(pointer("pointerdown"));
    vi.advanceTimersByTime(499);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    vi.advanceTimersByTime(1);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    expect(await rightClick(inner("a"))).toBe(true); // the browser's own long press comes second
    inner("a").dispatchEvent(pointer("pointerup"));
    expect(await fire(inner("a"), new Event("touchend", { bubbles: true, cancelable: true }))).toBe(true);
    inner("a").click();
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    expect(a.pick).not.toHaveBeenCalled();

    inner("a").dispatchEvent(pointer("pointerdown"));
    inner("a").dispatchEvent(pointer("pointerup"));
    inner("a").click();
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    expect(a.pick).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a short touch", [pointer("pointerup")]],
    ["a move of more than 10 px", [pointer("pointermove", { x: 21 })]],
    ["a scroll", [pointer("pointercancel")]],
  ])("M5 %s does not open it", async (_name, events) => {
    await mount([makeProvider("a").provider]);
    inner("a").dispatchEvent(pointer("pointerdown"));
    vi.advanceTimersByTime(300);
    for (const e of events) inner("a").dispatchEvent(e);
    vi.advanceTimersByTime(1000);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
  });

  it("M5b a move of 10 px still opens it; a mouse held down does not", async () => {
    await mount([makeProvider("a").provider]);
    inner("a").dispatchEvent(pointer("pointerdown", { pointerType: "mouse" }));
    vi.advanceTimersByTime(1000);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    inner("a").dispatchEvent(pointer("pointerdown"));
    inner("a").dispatchEvent(pointer("pointermove", { x: 20 }));
    vi.advanceTimersByTime(500);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
  });

  it("M6 a choice goes to pickContext, closes the menu and returns the focus", async () => {
    const a = makeProvider("a");
    await mount([a.provider]);
    await rightClick(inner("a"));
    rows()[0].click();
    await panel.updateComplete;
    expect(a.pickContext.mock.calls).toEqual([["en"]]);
    expect(a.pick).not.toHaveBeenCalled();
    expect(menu().open).toBe(false);
    expect(document.activeElement).toBe(inner("a"));
  });

  it("M7 a press outside closes it; the focus goes to the button, or stays where the press put it", async () => {
    await mount([makeProvider("a").provider]);
    await rightClick(inner("a"));
    await fire(document.body, pointer("pointerdown", { pointerType: "mouse" }));
    expect(menu().open).toBe(false);
    (document.activeElement as HTMLElement).blur(); // what the browser does after the press
    vi.runAllTimers();
    expect(document.activeElement).toBe(inner("a"));

    await rightClick(inner("a"));
    await fire(document.body, pointer("pointerdown", { pointerType: "mouse" }));
    const box = panel.querySelector<HTMLElement>("textarea")!;
    box.focus();
    vi.runAllTimers();
    expect(document.activeElement).toBe(box);
  });

  it("M8 a provider's own element: the menu opens without a click; a click closes it and reaches the element", async () => {
    const element = document.createElement("button");
    const pressed = vi.fn();
    element.addEventListener("click", pressed);
    await mount([makeProvider("live", { view: () => ({ element }) }).provider]);
    await rightClick(element);
    expect(menu().open).toBe(true);
    expect(pressed).not.toHaveBeenCalled();
    element.click();
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(element);
  });

  it("M9 a second button takes over the open menu", async () => {
    const b = makeProvider("b", { contextChoices: () => [{ id: "x", label: "Other" }] });
    await mount([makeProvider("a").provider, b.provider]);
    await rightClick(inner("a"));
    await rightClick(inner("b"));
    expect(menu().getAttribute("anchor-id")).toBe(host("b").id);
    expect(rows().map((r) => r.textContent)).toEqual(["Other"]);
    expect(document.activeElement).toBe(rows()[0]);
    rows()[0].click();
    expect(b.pickContext.mock.calls).toEqual([["x"]]);
  });

  it("M10 a button with choices() still opens that menu on a click, also after its context menu", async () => {
    const a = makeProvider("a", { choices: () => [{ id: "ro", label: "Read only" }] });
    await mount([a.provider]);
    await rightClick(inner("a"));
    inner("a").click();
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    expect(rows().map((r) => [r.textContent, r.getAttribute("role")])).toEqual([["Read only", "menuitem"]]);
    rows()[0].click();
    expect(a.pick.mock.calls).toEqual([["ro"]]);
    expect(a.pickContext).not.toHaveBeenCalled();
  });

  it("M11 another active chat closes the menu and chooses nothing", async () => {
    const a = makeProvider("a");
    const { session, emit } = makeSession();
    await mount([a.provider], session);
    await rightClick(inner("a"));
    emit({ running: true });
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    emit({ activeSessionId: "s2" });
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    expect(a.pickContext).not.toHaveBeenCalled();
  });

  it("M12 removing the panel during a touch opens nothing", async () => {
    const contextChoices = vi.fn(() => CHOICES);
    await mount([makeProvider("a", { contextChoices }).provider]);
    inner("a").dispatchEvent(pointer("pointerdown"));
    panel.remove();
    vi.advanceTimersByTime(1000);
    expect(contextChoices).not.toHaveBeenCalled();
  });

  it("B1 the badge is in the name, has at most 3 characters, and keeps the node and the focus", async () => {
    const a = makeProvider("a");
    await mount([a.provider]);
    const node = host("a");
    const button = inner("a");
    button.focus();
    const now = () => [host("a").getAttribute("data-badge"), inner("a").getAttribute("aria-label")];
    expect(now()).toEqual([null, "Dictate"]);
    for (const [view, expected] of [
      [{ badge: "VI", badgeLabel: "Vietnamese" }, ["VI", "Dictate, Vietnamese"]],
      [{ badge: "VI" }, ["VI", "Dictate, VI"]],
      [{ badge: "ABCDE", label: "Stop" }, ["ABC", "Stop, ABC"]],
      [{ badge: "" , badgeLabel: "Unused" }, [null, "Dictate"]],
      [{}, [null, "Dictate"]],
    ] as [AttachmentProviderView, (string | null)[]][]) {
      a.setView(view);
      await panel.updateComplete;
      expect(now()).toEqual(expected);
      expect(host("a")).toBe(node);
      expect(document.activeElement).toBe(button);
    }
  });

  it("B2 the badge also goes on a provider's own element", async () => {
    const element = document.createElement("button");
    const a = makeProvider("live");
    await mount([a.provider]);
    a.setView({ element, badge: "VI", badgeLabel: "Vietnamese" });
    await panel.updateComplete;
    element.focus();
    expect([element.dataset.badge, element.getAttribute("aria-label")]).toEqual(["VI", "Dictate, Vietnamese"]);
    a.setView({ element });
    await panel.updateComplete;
    expect([element.dataset.badge, element.getAttribute("aria-label")]).toEqual([undefined, "Dictate"]);
    expect(host("live")).toBe(element);
    expect(document.activeElement).toBe(element);
  });

  it("A1 attachPreferences runs once, before onSessionChange, and uses the panel's session", async () => {
    const calls: unknown[] = [];
    let prefs!: SessionPreferences;
    const a = makeProvider("a", {
      attachPreferences(p) { prefs = p; calls.push("attach"); },
      onSessionChange: (id) => calls.push([id, prefs.get("k")]),
    });
    const { session, emit, values } = makeSession();
    await mount([a.provider], session);
    emit({ running: true });
    await panel.updateComplete;
    expect(calls).toEqual(["attach", ["s1", "stored"]]);
    prefs.set("k", "new");
    expect(values.get("k")).toBe("new");
  });
});
