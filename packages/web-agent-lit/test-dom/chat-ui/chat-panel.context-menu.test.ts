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

describe("AgentChatPanel — speaker volume: hover menu, range column and wheel", () => {
  let panel: AgentChatPanel;

  type Range = { label: string; icon?: string; value: number; min: number; max: number; step: number; set: ReturnType<typeof vi.fn> };
  function makeRange(value = 100): Range {
    const range: Range = { label: "Volume", icon: "volume_up", value, min: 0, max: 100, step: 5, set: vi.fn((v: number) => { range.value = v; }) };
    return range;
  }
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
  async function fire(target: Element, e: Event) {
    target.dispatchEvent(e);
    await panel.updateComplete;
    return e;
  }
  const over = (target: Element) => fire(target, pointer("pointerover", { pointerType: "mouse" }));
  const out = (target: Element, to: Node = document.body) => {
    const e = pointer("pointerout", { pointerType: "mouse" });
    Object.defineProperty(e, "relatedTarget", { value: to });
    return fire(target, e);
  };
  const wheel = (target: Element, deltaY: number, deltaMode = 0) =>
    fire(target, Object.assign(new WheelEvent("wheel", { bubbles: true, composed: true, cancelable: true, deltaY, deltaMode }), {}));

  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  afterEach(() => { panel.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("H1 the mouse rests 300 ms on a range button: the menu opens without the focus; a quick pass opens nothing", async () => {
    const range = makeRange();
    const p = makeProvider("v", { contextRange: () => range, view: () => ({ tooltip: "Turn on agent voice" }) });
    await mount([p.provider]);
    const box = inner("v");
    box.focus();
    expect(host("v").getAttribute("title")).toBe("Turn on agent voice");
    await over(box);
    vi.advanceTimersByTime(299);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    vi.advanceTimersByTime(1);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    expect(range.label).toBe("Volume");
    expect(menu().querySelector(".wa-attach-range")).toBeTruthy();
    expect(document.activeElement).toBe(box); // the focus did not move into the menu
    expect(host("v").getAttribute("title")).toBeNull(); // the tooltip is gone while the menu is over the button
    // out and in within 300 ms: nothing opens
    await out(box);
    vi.advanceTimersByTime(300);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    expect(host("v").getAttribute("title")).toBe("Turn on agent voice");
    await over(box);
    vi.advanceTimersByTime(100);
    await out(box);
    vi.advanceTimersByTime(500);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
  });

  it("H2 the menu stays open while the mouse is on it or the button, and closes 300 ms after it left both", async () => {
    const p = makeProvider("v", { contextRange: () => makeRange() });
    await mount([p.provider]);
    await over(inner("v"));
    vi.advanceTimersByTime(300);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    // into the menu
    await out(inner("v"), menu());
    await over(menu());
    vi.advanceTimersByTime(1000);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    // out of the panel
    await out(menu(), document.body);
    vi.advanceTimersByTime(299);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    vi.advanceTimersByTime(1);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
  });

  it("H3 the wheel over the menu or the button steps by 5 per 100 px, keeps the chat still, and saves 300 ms after the last step", async () => {
    const range = makeRange();
    const p = makeProvider("v", { contextRange: () => range });
    await mount([p.provider]);
    await over(inner("v"));
    vi.advanceTimersByTime(300);
    await panel.updateComplete;
    const consumed = await wheel(menu(), 100);
    expect(consumed.defaultPrevented).toBe(true);
    expect(range.set.mock.calls).toEqual([[95, false]]);
    expect(range.value).toBe(95);
    vi.advanceTimersByTime(300);
    expect(range.set.mock.calls).toEqual([[95, false], [95, true]]);
    // wheel up over the button
    await wheel(inner("v"), -100);
    expect(range.value).toBe(100);
    // a touchpad: 20 small steps make one step of 5
    await wheel(menu(), 100); // settle first
    vi.advanceTimersByTime(300);
    const before = range.value;
    for (let i = 0; i < 20; i++) await wheel(menu(), 5);
    expect(range.value).toBe(before - 5);
    // a wheel elsewhere is not stopped
    const elsewhere = await wheel(panel.querySelector(".messages-list")!, 100);
    expect(elsewhere.defaultPrevented).toBe(false);
  });

  it("H4 a press on the button closes the hover menu and picks at once; a right-click opens the menu with the focus on the checked row", async () => {
    const p = makeProvider("v", { contextRange: () => makeRange() });
    await mount([p.provider]);
    await over(inner("v"));
    vi.advanceTimersByTime(300);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    inner("v").click();
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    expect(p.pick).toHaveBeenCalledTimes(1);
    // right-click: a context menu takes the focus and Escape gives it back
    await fire(inner("v"), new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }));
    expect(menu().open).toBe(true);
    expect(document.activeElement).toBe(menu().querySelectorAll("button")[1]); // the checked row (Vietnamese)
    await fire(menu().querySelectorAll("button")[1], new KeyboardEvent("keydown", { bubbles: true, composed: true, key: "Escape" }));
    expect(menu().open).toBe(false);
    expect(document.activeElement).toBe(inner("v"));
  });

  it("H5 a button without a range does not open on hover; a range with no rows still opens", async () => {
    const plain = makeProvider("m");
    const only = makeProvider("v", { contextChoices: () => [], contextRange: () => makeRange() });
    await mount([plain.provider, only.provider]);
    await over(inner("m"));
    vi.advanceTimersByTime(500);
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    await over(inner("v"));
    vi.advanceTimersByTime(300);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
    expect(menu().querySelectorAll(".wa-attach-range")).toHaveLength(1);
  });

  async function openByHover(id = "v") {
    await over(inner(id));
    vi.advanceTimersByTime(300);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
  }
  const doneCalls = (range: Range) => range.set.mock.calls.filter((c) => c[1] === true);

  it("H6 a wheel step followed by Escape, or by a press on the button, within 300 ms is saved once with the last value", async () => {
    const range = makeRange();
    const p = makeProvider("v", { contextRange: () => range });
    await mount([p.provider]);
    await openByHover();
    await wheel(menu(), 100);
    expect(doneCalls(range)).toHaveLength(0);
    vi.advanceTimersByTime(100);
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, composed: true, key: "Escape" }));
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    expect(doneCalls(range)).toEqual([[95, true]]);
    vi.advanceTimersByTime(1000); // the wheel timer is gone: no second save
    expect(doneCalls(range)).toHaveLength(1);

    await openByHover();
    await wheel(menu(), 100);
    inner("v").click();
    await panel.updateComplete;
    expect(doneCalls(range)).toEqual([[95, true], [90, true]]);
    vi.advanceTimersByTime(1000);
    expect(doneCalls(range)).toHaveLength(2);
  });

  it("H7 a slider value-input without value-change, then the menu closes: saved once", async () => {
    const range = makeRange();
    const p = makeProvider("v", { contextRange: () => range });
    await mount([p.provider]);
    await openByHover();
    const slider = menu().querySelector("wa-slider")!;
    slider.dispatchEvent(new CustomEvent("value-input", { bubbles: true, detail: { value: 60 } }));
    expect(range.set.mock.calls).toEqual([[60, false]]);
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, composed: true, key: "Escape" }));
    await panel.updateComplete;
    expect(range.set.mock.calls).toEqual([[60, false], [60, true]]);
  });

  it("H8 a wheel step followed by a chat change within 300 ms is not saved into the new chat", async () => {
    const range = makeRange();
    const p = makeProvider("v", { contextRange: () => range });
    const s = makeSession();
    await mount([p.provider], s.session);
    await openByHover();
    await wheel(menu(), 100);
    s.emit({ running: true }); // the first emit mutates the initial state object, as in M11
    await panel.updateComplete;
    s.emit({ activeSessionId: "s2" });
    await panel.updateComplete;
    expect(menu().open).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(doneCalls(range)).toHaveLength(0);
  });

  it("H9 two wheel events of 150 px make three steps: the rest of a movement is kept", async () => {
    const range = makeRange();
    const p = makeProvider("v", { contextRange: () => range });
    await mount([p.provider]);
    await openByHover();
    await wheel(menu(), 150);
    await wheel(menu(), 150);
    expect(range.value).toBe(85);
  });

  const press = async (id = "v") => {
    await fire(inner(id), pointer("pointerdown", { pointerType: "mouse" }));
    inner(id).click();
    await panel.updateComplete;
  };
  async function restWithMoves(id: string, ms: number) {
    for (let t = 0; t < ms; t += 100) {
      await over(inner(id)); // the browser sends pointerover again, for example when the icon is redrawn
      vi.advanceTimersByTime(100);
      await panel.updateComplete;
    }
  }

  it("H10 a press soon after the pointer came cancels the hover: no menu while the pointer stays, pick once, the tooltip stays", async () => {
    const p = makeProvider("v", { contextRange: () => makeRange(), view: () => ({ tooltip: "Turn on agent voice" }) });
    await mount([p.provider]);
    await over(inner("v"));
    vi.advanceTimersByTime(100);
    await press();
    await restWithMoves("v", 600);
    expect(menu().open).toBe(false);
    expect(p.pick).toHaveBeenCalledTimes(1);
    expect(host("v").getAttribute("title")).toBe("Turn on agent voice");
  });

  it("H11 after a press the pointer leaves, comes back and rests 300 ms: the menu opens", async () => {
    const p = makeProvider("v", { contextRange: () => makeRange() });
    await mount([p.provider]);
    await over(inner("v"));
    await press();
    await restWithMoves("v", 600);
    expect(menu().open).toBe(false);
    await out(inner("v"));
    await over(inner("v"));
    vi.advanceTimersByTime(300);
    await panel.updateComplete;
    expect(menu().open).toBe(true);
  });

  it("H12 a press while the hover menu is open closes it, and it stays closed while the pointer stays", async () => {
    const p = makeProvider("v", { contextRange: () => makeRange() });
    await mount([p.provider]);
    await openByHover();
    await press();
    expect(menu().open).toBe(false);
    await restWithMoves("v", 600);
    expect(menu().open).toBe(false);
    expect(p.pick).toHaveBeenCalledTimes(1);
  });
});
