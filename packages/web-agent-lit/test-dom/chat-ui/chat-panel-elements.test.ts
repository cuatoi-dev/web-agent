// The composer's dynamic `AttachmentProviderView` seam:
// `_updateProviderButton` re-evaluates a provider's `view()` on mount and on
// every `subscribe` notification, updating the cached button's icon,
// aria-label, disabled state and tooltip in place. Split out of the giant
// chat-panel.test.ts because this behaviour is specific to
// `chat-panel-elements.ts`, not the whole panel.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AgentChatPanel } from "../../src/chat-ui/chat-panel.js";
import type { AgentSession, AttachmentProvider, AttachmentProviderView, ComposerApi, SessionState } from "@cuatoi/web-agent-core";

if (!customElements.get("agent-chat-panel")) {
  customElements.define("agent-chat-panel", AgentChatPanel);
}

/** A minimal `AgentSession` mock — same shape as `chat-panel.notice.test.ts`'s
 *  `makeMockSession()`. */
function makeMockSession(): AgentSession {
  const state: SessionState = {
    activeSessionId: "session-1",
    sessions: [
      { id: "session-1", title: "Test Session", titleManual: false, createdAt: 0, updatedAt: 0, messageCount: 0 },
    ],
    messages: [],
    running: false,
    compacting: false,
    canCompact: false,
    error: undefined,
    contextWindow: { used: 0, total: 128000, percent: 0 },
    queuedMessages: [],
  } as unknown as SessionState;

  return {
    getState: () => state,
    subscribe: (cb: (s: SessionState) => void) => {
      cb(state);
      return () => {};
    },
    subscribeEvents: () => () => {},
    updateConfig: () => {},
    availableTools: () => [],
  } as unknown as AgentSession;
}

/** A provider whose `view()` is a live closure over `current`, so a test can
 *  change what it returns and re-notify. */
function makeDynamicProvider(id: string, view: () => AttachmentProviderView): {
  provider: AttachmentProvider;
  fireChange: () => void;
} {
  const listeners = new Set<() => void>();
  return {
    provider: {
      id,
      label: "Static label",
      icon: "attach_file",
      view,
      pick: () => {},
      hasPending: () => false,
      onUserPrompt: () => undefined,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
    fireChange() {
      for (const l of listeners) l();
    },
  };
}

/** A provider that draws its own element (the seam's second half). The element
 *  is a span[role=button] with its own Enter/Space/click handling, mirroring a
 *  real plugin-owned control: the binding must not add a second handler. */
function makeElementProvider(id: string): {
  provider: AttachmentProvider;
  el: HTMLElement;
  picks: () => number;
  setView: (v: Partial<AttachmentProviderView>, includeElement?: boolean) => void;
  fireChange: () => void;
} {
  const listeners = new Set<() => void>();
  let view: AttachmentProviderView = { label: "Custom control", tooltip: "Custom tooltip" };
  let includeEl = true;
  let picked = 0;
  const el = document.createElement("span");
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.textContent = "PROBE";
  el.style.cssText =
    "display:inline-flex;align-items:center;justify-content:center;" +
    "height:var(--wa-component-size-m, 26px);padding:0 var(--wa-padding-m, 8px);" +
    "border-radius:var(--wa-border-radius-xl, 16px);" +
    "background:var(--wa-action-color-info, #0b57d0);" +
    "color:var(--wa-action-text-color-info, #fff);" +
    "font-family:var(--wa-font-family, sans-serif);font-size:var(--wa-font-size-xs, 0.75rem);" +
    "cursor:pointer;";
  const provider: AttachmentProvider = {
    id,
    label: "Static label",
    icon: "attach_file",
    view: () => (includeEl ? { ...view, element: el } : { ...view }),
    pick: () => {
      if (el.hasAttribute("disabled")) return;
      picked += 1;
      el.textContent = `PROBE ${picked}`;
      for (const l of listeners) l();
    },
    hasPending: () => false,
    onUserPrompt: () => undefined,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  el.addEventListener("click", () => void provider.pick());
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      void provider.pick();
    }
  });
  return {
    provider,
    el,
    picks: () => picked,
    setView: (v, withElement = true) => {
      view = v;
      includeEl = withElement;
      for (const l of listeners) l();
    },
    fireChange: () => {
      for (const l of listeners) l();
    },
  };
}

/** A provider that only wants the composer api, to exercise insertText. */
function makeComposerProvider(id: string): {
  provider: AttachmentProvider;
  api: () => ComposerApi | undefined;
  calls: () => number;
  listeners: Set<() => void>;
} {
  const listeners = new Set<() => void>();
  let api: ComposerApi | undefined;
  let calls = 0;
  const provider: AttachmentProvider = {
    id,
    label: "Insert test text",
    icon: "attach_file",
    attachComposer: (a) => {
      calls += 1;
      api = a;
    },
    pick: () => {
      api?.insertText("customer 1042");
    },
    hasPending: () => false,
    onUserPrompt: () => undefined,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { provider, api: () => api, calls: () => calls, listeners };
}

describe("AgentChatPanel — attachment provider view()", () => {
  let element: AgentChatPanel;

  beforeEach(() => {
    element = document.createElement("agent-chat-panel");
    element.session = makeMockSession();
    element.imageInput = false;
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  /** The `<wa-icon-button>` host — carries `data-attachment-provider`,
   *  `title` and the `disabled` property. */
  function iconBtn(id: string): HTMLElement & { disabled: boolean } {
    const btn = element.querySelector(`wa-icon-button[data-attachment-provider="${id}"]`);
    expect(btn).not.toBeNull();
    return btn as HTMLElement & { disabled: boolean };
  }

  /** The real inner `<button>` — carries `aria-label` and the SVG icon. */
  function innerBtn(host: HTMLElement): HTMLButtonElement {
    const btn = host.querySelector("button");
    expect(btn).not.toBeNull();
    return btn as HTMLButtonElement;
  }

  it("a provider without view() renders and behaves exactly as before", async () => {
    let picked = false;
    const provider: AttachmentProvider = {
      id: "plain",
      label: "Attach image",
      icon: "attach_file",
      pick: () => {
        picked = true;
      },
      hasPending: () => false,
      onUserPrompt: () => undefined,
    };
    element.attachmentProviders = [provider];
    await element.updateComplete;

    const btn = iconBtn("plain");
    expect(innerBtn(btn).getAttribute("aria-label")).toBe("Attach image");
    expect(btn.disabled).toBe(false);
    expect(btn.hasAttribute("title")).toBe(false);
    innerBtn(btn).dispatchEvent(new MouseEvent("click"));
    expect(picked).toBe(true);
  });

  it("view() overrides icon, aria-label and disabled on mount", async () => {
    const { provider } = makeDynamicProvider("watch-me", () => ({
      icon: "stop",
      label: "Stop recording",
      disabled: true,
    }));
    element.attachmentProviders = [provider];
    await element.updateComplete;

    const btn = iconBtn("watch-me");
    expect(innerBtn(btn).getAttribute("aria-label")).toBe("Stop recording");
    expect(btn.disabled).toBe(true);
    expect(innerBtn(btn).querySelector("svg")).not.toBeNull();
  });

  it("a subscribe notification updates icon, aria-label, disabled and tooltip in place, without losing the cached element", async () => {
    let state: AttachmentProviderView = { disabled: true, tooltip: "Turn on the agent in this tab to record" };
    const { provider, fireChange } = makeDynamicProvider("watch-me", () => state);
    element.attachmentProviders = [provider];
    await element.updateComplete;

    const btnBefore = iconBtn("watch-me");
    expect(btnBefore.getAttribute("title")).toBe("Turn on the agent in this tab to record");
    expect(btnBefore.disabled).toBe(true);

    state = { icon: "stop", label: "Stop recording" };
    fireChange();
    await element.updateComplete;

    const btnAfter = iconBtn("watch-me");
    expect(btnAfter).toBe(btnBefore); // same cached element — focus survives
    expect(innerBtn(btnAfter).getAttribute("aria-label")).toBe("Stop recording");
    expect(btnAfter.disabled).toBe(false);
    expect(btnAfter.hasAttribute("title")).toBe(false);
  });

  it("re-notifying with the same icon name does not rebuild the icon child", async () => {
    let state: AttachmentProviderView = {};
    const { provider, fireChange } = makeDynamicProvider("watch-me", () => state);
    element.attachmentProviders = [provider];
    await element.updateComplete;

    const svgBefore = innerBtn(iconBtn("watch-me")).querySelector("svg");
    state = { label: "Still idle" };
    fireChange();

    const svgAfter = innerBtn(iconBtn("watch-me")).querySelector("svg");
    expect(svgAfter).toBe(svgBefore);
  });
});

describe("AgentChatPanel — attachment provider choices menu", () => {
  let element: AgentChatPanel;

  beforeEach(() => {
    element = document.createElement("agent-chat-panel");
    element.session = makeMockSession();
    element.imageInput = false;
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  function iconBtn(id: string): HTMLElement & { disabled: boolean } {
    const btn = element.querySelector(`wa-icon-button[data-attachment-provider="${id}"]`);
    expect(btn).not.toBeNull();
    return btn as HTMLElement & { disabled: boolean };
  }

  function innerBtn(host: HTMLElement): HTMLButtonElement {
    const btn = host.querySelector("button");
    expect(btn).not.toBeNull();
    return btn as HTMLButtonElement;
  }

  function menuProvider(choices: { id: string; label: string }[]) {
    const picks: (string | undefined)[] = [];
    const provider: AttachmentProvider = {
      id: "folder",
      label: "Attach folder",
      icon: "folder",
      choices: () => choices,
      pick: (id?: string) => { picks.push(id); },
      hasPending: () => false,
      onUserPrompt: () => undefined,
    };
    return { provider, picks };
  }

  const menu = () =>
    element.querySelector("wa-menu.wa-attach-menu") as HTMLElement & {
      open: boolean;
      items: { id: string; label: string }[];
    };
  const menuButtons = () => [...menu().querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')];

  it("a press opens the menu with the choices, anchored to the button", async () => {
    const { provider, picks } = menuProvider([
      { id: "ro", label: "Attach folder (read only)" },
      { id: "rw", label: "Attach folder (read and write)" },
    ]);
    element.attachmentProviders = [provider];
    await element.updateComplete;

    innerBtn(iconBtn("folder")).click();
    await element.updateComplete;

    expect(menu().open).toBe(true);
    expect(menu().items).toEqual([
      { id: "ro", label: "Attach folder (read only)" },
      { id: "rw", label: "Attach folder (read and write)" },
    ]);
    expect(menu().getAttribute("anchor-id")).toBe(iconBtn("folder").id);
    expect(iconBtn("folder").id).toMatch(/^wa-attach-\d+-folder$/);
    expect(picks).toEqual([]);
  });

  it("choosing an item calls pick(id) and closes", async () => {
    const { provider, picks } = menuProvider([
      { id: "ro", label: "Attach folder (read only)" },
      { id: "rw", label: "Attach folder (read and write)" },
    ]);
    element.attachmentProviders = [provider];
    await element.updateComplete;

    innerBtn(iconBtn("folder")).click();
    await element.updateComplete;

    menuButtons()[1].click();
    expect(picks).toEqual(["rw"]);
    await element.updateComplete;
    expect(menu().open).toBe(false);
    expect(menu().hasAttribute("anchor-id")).toBe(false);
  });

  it("request-close closes without picking", async () => {
    const { provider, picks } = menuProvider([
      { id: "ro", label: "Attach folder (read only)" },
      { id: "rw", label: "Attach folder (read and write)" },
    ]);
    element.attachmentProviders = [provider];
    await element.updateComplete;

    innerBtn(iconBtn("folder")).click();
    await element.updateComplete;

    menu().dispatchEvent(new CustomEvent("request-close"));
    await element.updateComplete;
    expect(menu().open).toBe(false);
    expect(picks).toEqual([]);
  });

  it("a second press closes the menu", async () => {
    const { provider, picks } = menuProvider([
      { id: "ro", label: "Attach folder (read only)" },
      { id: "rw", label: "Attach folder (read and write)" },
    ]);
    element.attachmentProviders = [provider];
    await element.updateComplete;

    innerBtn(iconBtn("folder")).click();
    await element.updateComplete;
    expect(menu().open).toBe(true);

    innerBtn(iconBtn("folder")).click();
    await element.updateComplete;
    expect(menu().open).toBe(false);
    expect(picks).toEqual([]);
  });

  it("an empty choices() picks at once", async () => {
    const { provider, picks } = menuProvider([]);
    element.attachmentProviders = [provider];
    await element.updateComplete;

    innerBtn(iconBtn("folder")).click();
    expect(picks).toEqual([undefined]);
    expect(menu().open).toBe(false);
  });

  it("a provider without choices() still picks at once", async () => {
    const picks: (string | undefined)[] = [];
    const provider: AttachmentProvider = {
      id: "folder",
      label: "Attach folder",
      icon: "folder",
      pick: (id?: string) => { picks.push(id); },
      hasPending: () => false,
      onUserPrompt: () => undefined,
    };
    element.attachmentProviders = [provider];
    await element.updateComplete;

    innerBtn(iconBtn("folder")).click();
    expect(picks).toEqual([undefined]);
    expect(menu().open).toBe(false);
  });

  it("two panels get different button ids", async () => {
    const { provider } = menuProvider([
      { id: "ro", label: "Attach folder (read only)" },
    ]);
    element.attachmentProviders = [provider];
    const second = document.createElement("agent-chat-panel");
    second.session = makeMockSession();
    second.imageInput = false;
    second.attachmentProviders = [provider];
    document.body.appendChild(second);
    try {
      await element.updateComplete;
      await second.updateComplete;
      const btn1 = element.querySelector(`wa-icon-button[data-attachment-provider="folder"]`)!;
      const btn2 = second.querySelector(`wa-icon-button[data-attachment-provider="folder"]`)!;
      expect(btn1.id).not.toBe(btn2.id);
    } finally {
      second.remove();
    }
  });
});

describe("AgentChatPanel — attachment provider custom element", () => {
  let element: AgentChatPanel;

  beforeEach(() => {
    element = document.createElement("agent-chat-panel");
    element.session = makeMockSession();
    element.imageInput = false;
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  it("a provider whose view() returns an element renders it in the composer row with no wa-icon-button for it", async () => {
    const prov = makeElementProvider("custom");
    element.attachmentProviders = [prov.provider];
    await element.updateComplete;

    expect(element.querySelector('.composer-controls [data-attachment-provider="custom"]')).toBe(prov.el);
    expect(element.querySelector('wa-icon-button[data-attachment-provider="custom"]')).toBeNull();
    expect(prov.el.getAttribute("aria-label")).toBe("Custom control");
    expect(prov.el.getAttribute("title")).toBe("Custom tooltip");
    expect(prov.el.hasAttribute("disabled")).toBe(false);
  });

  it("the same element node survives a subscribe-driven re-render and keeps focus", async () => {
    const prov = makeElementProvider("custom");
    element.attachmentProviders = [prov.provider];
    await element.updateComplete;

    const before = prov.el;
    before.focus();
    expect(document.activeElement).toBe(before);

    prov.fireChange();
    await element.updateComplete;

    expect(element.querySelector('[data-attachment-provider="custom"]')).toBe(before);
    expect(document.activeElement).toBe(before);
  });

  it("Enter, Space and click on the element each call pick() exactly once", async () => {
    const prov = makeElementProvider("custom");
    element.attachmentProviders = [prov.provider];
    await element.updateComplete;

    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    prov.el.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(prov.picks()).toBe(1);

    const space = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    prov.el.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
    expect(prov.picks()).toBe(2);

    prov.el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(prov.picks()).toBe(3);
  });

  it("view() label, tooltip and disabled are applied to the element host and update on re-render", async () => {
    const prov = makeElementProvider("custom");
    element.attachmentProviders = [prov.provider];
    await element.updateComplete;

    prov.setView({ label: "Stop recording", tooltip: "Unavailable", disabled: true });
    await element.updateComplete;

    expect(prov.el.getAttribute("aria-label")).toBe("Stop recording");
    expect(prov.el.getAttribute("title")).toBe("Unavailable");
    expect(prov.el.hasAttribute("disabled")).toBe(true);

    prov.el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(prov.picks()).toBe(0);

    prov.setView({ label: "Idle", disabled: false });
    await element.updateComplete;

    expect(prov.el.hasAttribute("title")).toBe(false);
    expect(prov.el.hasAttribute("disabled")).toBe(false);
    prov.el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(prov.picks()).toBe(1);
  });

  it("a view() that drops element falls back to the wa-icon-button", async () => {
    const prov = makeElementProvider("toggle");
    element.attachmentProviders = [prov.provider];
    await element.updateComplete;

    expect(element.querySelector('wa-icon-button[data-attachment-provider="toggle"]')).toBeNull();

    prov.setView({ icon: "mic", label: "Back to icon" }, false);
    await element.updateComplete;

    expect(prov.el.isConnected).toBe(false);
    expect(element.querySelector('wa-icon-button[data-attachment-provider="toggle"]')).not.toBeNull();
  });

  it("renders provider slots as the first row inside the composer, before the input", async () => {
    const slotEl = document.createElement("div");
    slotEl.setAttribute("data-attachment-slot", "slotprobe");
    const span = document.createElement("span");
    span.textContent = "x";
    slotEl.appendChild(span);
    const provider: AttachmentProvider = {
      id: "slotprobe",
      label: "S",
      icon: "attach_file",
      pick() {},
      hasPending: () => false,
      onUserPrompt: () => undefined,
      slot: () => slotEl,
    };
    element.attachmentProviders = [provider];
    await element.updateComplete;

    const composer = element.querySelector(".composer")!;
    expect(composer.firstElementChild?.classList.contains("composer-slots")).toBe(true);
    expect(composer.querySelector(".composer-slots")!.contains(slotEl)).toBe(true);
    expect(composer.querySelector(".composer-slots")!.nextElementSibling?.id).toBe("input");
    expect(element.querySelector(".input-area > [data-attachment-slot]")).toBeNull();
    expect(element.querySelector(".input-area")!.previousElementSibling?.classList.contains("wa-jump-anchor")).toBe(true);
  });
});

describe("AgentChatPanel — attachment provider composer insert seam", () => {
  let element: AgentChatPanel;

  beforeEach(() => {
    element = document.createElement("agent-chat-panel");
    element.session = makeMockSession();
    element.imageInput = false;
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  function composerTextarea(): HTMLTextAreaElement {
    const box = element.querySelector("#input textarea");
    expect(box).not.toBeNull();
    return box as HTMLTextAreaElement;
  }

  it("attachComposer is called once at mount and not again on a subscribe re-render", async () => {
    const ins = makeComposerProvider("ins");
    const other = makeComposerProvider("other");
    const plain = makeDynamicProvider("plain", () => ({}));
    element.attachmentProviders = [ins.provider, plain.provider];
    await element.updateComplete;

    expect(ins.calls()).toBe(1);
    expect(ins.api()).toBeDefined();

    for (const l of ins.listeners) l();
    await element.updateComplete;
    expect(ins.calls()).toBe(1);

    element.attachmentProviders = [ins.provider, plain.provider, other.provider];
    await element.updateComplete;
    await Promise.resolve();
    await element.updateComplete;

    expect(ins.calls()).toBe(1);
    expect(other.calls()).toBe(1);
  });

  it("insertText on an empty composer sets the value, focuses the box and puts the caret at the end", async () => {
    const ins = makeComposerProvider("ins");
    element.attachmentProviders = [ins.provider];
    await element.updateComplete;

    ins.api()!.insertText("hello world");
    await element.updateComplete;

    const box = composerTextarea();
    expect(box.value).toBe("hello world");
    expect(box.selectionStart).toBe(11);
    expect(box.selectionEnd).toBe(11);
    expect(document.activeElement).toBe(box);
  });

  it("insertText adds no second space after a trailing space and no trailing space", async () => {
    const ins = makeComposerProvider("ins");
    element.attachmentProviders = [ins.provider];
    await element.updateComplete;

    element.composerText = "Check the order status for ";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(27, 27);

    ins.api()!.insertText("customer 1042");
    await element.updateComplete;

    expect(box.value).toBe("Check the order status for customer 1042");
    expect(box.value.length).toBe(40);
    expect(box.selectionStart).toBe(40);
    expect(box.selectionEnd).toBe(40);
    expect(box.value.includes("  ")).toBe(false);
  });

  it("insertText adds exactly one separating space after text without a trailing space", async () => {
    const ins = makeComposerProvider("ins");
    element.attachmentProviders = [ins.provider];
    await element.updateComplete;

    element.composerText = "Check the order status for";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(26, 26);

    ins.api()!.insertText("customer 1042");
    await element.updateComplete;

    expect(box.value).toBe("Check the order status for customer 1042");
    expect(box.selectionStart).toBe(40);
    expect(box.selectionEnd).toBe(40);
  });

  it("insertText mid-text lands at the caret, moves the caret after it and leaves surrounding text intact", async () => {
    const ins = makeComposerProvider("ins");
    element.attachmentProviders = [ins.provider];
    await element.updateComplete;

    element.composerText = "Check status now";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(5, 5);

    ins.api()!.insertText("the");
    await element.updateComplete;

    expect(box.value).toBe("Check the status now");
    expect(box.selectionStart).toBe(9);
    expect(box.selectionEnd).toBe(9);
  });

  it("insertText replaces a non-empty selection", async () => {
    const ins = makeComposerProvider("ins");
    element.attachmentProviders = [ins.provider];
    await element.updateComplete;

    element.composerText = "Hello world";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(6, 11);

    ins.api()!.insertText("there");
    await element.updateComplete;

    expect(box.value).toBe("Hello there");
    expect(box.selectionStart).toBe(11);
    expect(box.selectionEnd).toBe(11);
  });

  it("insertText enables the Send button when the composer was empty", async () => {
    const ins = makeComposerProvider("ins");
    element.attachmentProviders = [ins.provider];
    await element.updateComplete;

    const sendBefore = element.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
    expect(sendBefore.disabled).toBe(true);

    ins.api()!.insertText("hi");
    await element.updateComplete;

    const sendAfter = element.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
    expect(sendAfter.disabled).toBe(false);
  });
});

describe("AgentChatPanel — attachment provider composer functions", () => {
  let element: AgentChatPanel;
  let state: SessionState;
  let send: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    state = {
      activeSessionId: "session-1",
      sessions: [
        { id: "session-1", title: "Test Session", titleManual: false, createdAt: 0, updatedAt: 0, messageCount: 0 },
      ],
      messages: [],
      running: false,
      compacting: false,
      canCompact: false,
      error: undefined,
      contextWindow: { used: 0, total: 128000, percent: 0 },
      queuedMessages: [],
    } as unknown as SessionState;
    send = vi.fn(() => Promise.resolve());
    const session = {
      getState: () => state,
      subscribe: (cb: (s: SessionState) => void) => { cb(state); return () => {}; },
      subscribeEvents: () => () => {},
      updateConfig: () => {},
      availableTools: () => [],
      send,
    } as unknown as AgentSession;
    element = document.createElement("agent-chat-panel");
    element.session = session;
    element.imageInput = false;
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  function composerTextarea(): HTMLTextAreaElement {
    const box = element.querySelector("#input textarea");
    expect(box).not.toBeNull();
    return box as HTMLTextAreaElement;
  }

  async function attachApi(): Promise<ComposerApi> {
    let api: ComposerApi | undefined;
    element.attachmentProviders = [{
      id: "ins",
      label: "Insert",
      icon: "attach_file",
      attachComposer: (a: ComposerApi) => { api = a; },
      pick: () => {},
      hasPending: () => false,
      onUserPrompt: () => undefined,
    }];
    await element.updateComplete;
    expect(api).toBeDefined();
    return api!;
  }

  it("getText returns the current composer text and reflects appendText", async () => {
    const api = await attachApi();
    expect(api.getText()).toBe("");

    element.composerText = "hello";
    await element.updateComplete;
    expect(api.getText()).toBe("hello");

    api.appendText("there");
    await element.updateComplete;
    expect(api.getText()).toBe("hello there");
  });

  it("appendText(\"\") is a no-op", async () => {
    const api = await attachApi();
    element.composerText = "a";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(1, 1);

    api.appendText("");
    await element.updateComplete;

    expect(box.value).toBe("a");
    expect(box.selectionStart).toBe(1);
    expect(box.selectionEnd).toBe(1);
    expect(document.activeElement).toBe(box);
  });

  it("appendText adds the text, with one separating space only when needed", async () => {
    const api = await attachApi();
    const box = composerTextarea();

    api.appendText("b");
    await element.updateComplete;
    expect(box.value).toBe("b");

    element.composerText = "a";
    await element.updateComplete;
    api.appendText("b");
    await element.updateComplete;
    expect(box.value).toBe("a b");

    element.composerText = "a ";
    await element.updateComplete;
    api.appendText("b");
    await element.updateComplete;
    expect(box.value).toBe("a b");

    element.composerText = "a\n";
    await element.updateComplete;
    api.appendText("b");
    await element.updateComplete;
    expect(box.value).toBe("a\nb");
  });

  it("appendText keeps a mid-text caret and focus on the textarea", async () => {
    const api = await attachApi();
    element.composerText = "hello world";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(5, 5);

    api.appendText("more");
    await element.updateComplete;

    expect(box.value).toBe("hello world more");
    expect(box.selectionStart).toBe(5);
    expect(box.selectionEnd).toBe(5);
    expect(document.activeElement).toBe(box);
  });

  it("appendText keeps a selection and focus on the textarea", async () => {
    const api = await attachApi();
    element.composerText = "hello world";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(2, 7);

    api.appendText("more");
    await element.updateComplete;

    expect(box.value).toBe("hello world more");
    expect(box.selectionStart).toBe(2);
    expect(box.selectionEnd).toBe(7);
    expect(document.activeElement).toBe(box);
  });

  it("appendText does not take focus when the textarea is unfocused", async () => {
    const api = await attachApi();
    element.composerText = "hello world";
    await element.updateComplete;
    const outside = document.createElement("input");
    document.body.appendChild(outside);
    outside.focus();
    try {
      api.appendText("more");
      await element.updateComplete;

      const box = composerTextarea();
      expect(box.value).toBe("hello world more");
      expect(document.activeElement).toBe(outside);
    } finally {
      outside.remove();
    }
  });

  it("appendText moves the caret to the new end when focused at the old end", async () => {
    const api = await attachApi();
    element.composerText = "a";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(1, 1);

    api.appendText("b");
    await element.updateComplete;

    expect(box.value).toBe("a b");
    expect(box.selectionStart).toBe(3);
    expect(box.selectionEnd).toBe(3);
    expect(document.activeElement).toBe(box);
  });

  it("appendText enables the Send button when the composer was empty", async () => {
    const api = await attachApi();
    const sendBefore = element.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
    expect(sendBefore.disabled).toBe(true);

    api.appendText("hi");
    await element.updateComplete;

    const sendAfter = element.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
    expect(sendAfter.disabled).toBe(false);
  });

  it("replaceEnd replaces a matching suffix and returns true", async () => {
    const api = await attachApi();
    element.composerText = "typed hello";
    await element.updateComplete;
    expect(api.replaceEnd("hello", "hello world")).toBe(true);
    await element.updateComplete;
    expect(api.getText()).toBe("typed hello world");
    expect(composerTextarea().value).toBe("typed hello world");
  });

  it("replaceEnd returns false and changes nothing when the box does not end with previous", async () => {
    const api = await attachApi();
    element.composerText = "edited";
    await element.updateComplete;
    expect(api.replaceEnd("hello", "hello world")).toBe(false);
    await element.updateComplete;
    expect(api.getText()).toBe("edited");
  });

  it("replaceEnd with an empty previous appends with one separating space", async () => {
    const api = await attachApi();
    element.composerText = "typed";
    await element.updateComplete;
    expect(api.replaceEnd("", "hello")).toBe(true);
    await element.updateComplete;
    expect(api.getText()).toBe("typed hello");
  });

  it("replaceEnd returns true without rewriting when the text is unchanged", async () => {
    const api = await attachApi();
    element.composerText = "same";
    await element.updateComplete;
    expect(api.replaceEnd("same", "same")).toBe(true);
    await element.updateComplete;
    expect(api.getText()).toBe("same");
  });

  it("replaceEnd keeps a caret in the middle and does not take focus", async () => {
    const api = await attachApi();
    element.composerText = "one two";
    await element.updateComplete;
    const box = composerTextarea();
    box.setSelectionRange(1, 1);
    expect(document.activeElement).not.toBe(box);
    api.replaceEnd("two", "three");
    await element.updateComplete;
    expect(box.value).toBe("one three");
    expect(box.selectionStart).toBe(1);
    expect(box.selectionEnd).toBe(1);
    expect(document.activeElement).not.toBe(box);
  });

  it("replaceEnd clamps a selection that lay inside the replaced suffix", async () => {
    const api = await attachApi();
    element.composerText = "one three";
    await element.updateComplete;
    const box = composerTextarea();
    box.setSelectionRange(8, 8);
    api.replaceEnd("three", "a");
    await element.updateComplete;
    expect(box.value).toBe("one a");
    expect(box.selectionStart).toBeLessThanOrEqual(5);
    expect(box.selectionEnd).toBeLessThanOrEqual(5);
  });

  it("replaceEnd moves the caret to the new end when the box is focused at the old end", async () => {
    const api = await attachApi();
    element.composerText = "hello";
    await element.updateComplete;
    const box = composerTextarea();
    box.focus();
    box.setSelectionRange(5, 5);
    api.replaceEnd("hello", "hello world");
    await element.updateComplete;
    expect(box.selectionStart).toBe(11);
    expect(box.selectionEnd).toBe(11);
    expect(document.activeElement).toBe(box);
  });

  it("replaceEnd enables Send when it replaces nothing with text", async () => {
    const api = await attachApi();
    expect(element.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!.disabled).toBe(true);
    api.replaceEnd("", "hi");
    await element.updateComplete;
    expect(element.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!.disabled).toBe(false);
  });

  it("submit() on an empty composer with no attachment does not call session.send", async () => {
    const api = await attachApi();
    api.submit();
    await element.updateComplete;
    expect(send).not.toHaveBeenCalled();
  });

  it("submit() while idle sends the composer text and empties the box", async () => {
    const api = await attachApi();
    element.composerText = "hello";
    await element.updateComplete;

    api.submit();
    await element.updateComplete;

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([{ type: "text", text: "hello" }]);
    expect(composerTextarea().value).toBe("");
  });

  it("submit() while busy sends the composer text and empties the box", async () => {
    const api = await attachApi();
    state.running = true;
    element.composerText = "queued text";
    await element.updateComplete;

    api.submit();
    await element.updateComplete;

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([{ type: "text", text: "queued text" }]);
    expect(composerTextarea().value).toBe("");
  });
});

describe("AgentChatPanel — provider button progress ring", () => {
  let element: AgentChatPanel;

  beforeEach(() => {
    element = document.createElement("agent-chat-panel");
    element.session = makeMockSession();
    element.imageInput = false;
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  function iconBtn(id: string): HTMLElement & { disabled: boolean } {
    const btn = element.querySelector(`wa-icon-button[data-attachment-provider="${id}"]`);
    expect(btn).not.toBeNull();
    return btn as HTMLElement & { disabled: boolean };
  }

  function innerBtn(host: HTMLElement): HTMLButtonElement {
    const btn = host.querySelector("button");
    expect(btn).not.toBeNull();
    return btn as HTMLButtonElement;
  }

  async function mount(initial: AttachmentProviderView) {
    let state = initial;
    const { provider, fireChange } = makeDynamicProvider("ring", () => state);
    element.attachmentProviders = [provider];
    await element.updateComplete;
    return {
      provider,
      set(next: AttachmentProviderView) {
        state = next;
        fireChange();
      },
    };
  }

  it("R1 progress 48 sets data-progress=48 on the same element and the custom property resolves", async () => {
    const m = await mount({ icon: "volume_up", label: "x" });
    const before = iconBtn(m.provider.id);
    m.set({ icon: "volume_up", label: "x", progress: 48 });
    await element.updateComplete;
    const after = iconBtn(m.provider.id);
    expect(after).toBe(before);
    expect(after.getAttribute("data-progress")).toBe("48");
    expect(getComputedStyle(after).getPropertyValue("--web-agent-progress").trim()).toBe("48%");
  });

  it("R2 no progress: no data-progress attribute (output as before)", async () => {
    const m = await mount({ icon: "volume_up", label: "x" });
    expect(iconBtn(m.provider.id).hasAttribute("data-progress")).toBe(false);
  });

  it.each([[-5, "0"], [100.4, "100"], [250, "100"], [33.6, "34"]])("R3 progress %d is drawn as %s", async (value, shown) => {
    const m = await mount({ icon: "volume_up", label: "x" });
    m.set({ icon: "volume_up", label: "x", progress: value });
    await element.updateComplete;
    expect(iconBtn(m.provider.id).getAttribute("data-progress")).toBe(shown);
  });

  it("R4 the ring comes and goes without losing focus", async () => {
    const m = await mount({ icon: "volume_up", label: "x" });
    innerBtn(iconBtn(m.provider.id)).focus();
    m.set({ icon: "volume_up", label: "x", progress: 10 });
    await element.updateComplete;
    m.set({ icon: "volume_up", label: "x" });
    await element.updateComplete;
    expect(document.activeElement).toBe(innerBtn(iconBtn(m.provider.id)));
    expect(iconBtn(m.provider.id).hasAttribute("data-progress")).toBe(false);
  });

  it("R5 a provider element (view.element) gets data-progress too", async () => {
    const el = document.createElement("button");
    const m = await mount({ element: el, label: "x" });
    m.set({ element: el, label: "x", progress: 60 });
    await element.updateComplete;
    expect(el.getAttribute("data-progress")).toBe("60");
  });
});
