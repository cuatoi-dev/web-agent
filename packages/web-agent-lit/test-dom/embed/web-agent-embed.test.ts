import { describe, it, expect, vi, afterEach } from "vitest";
import { WebAgentBubble } from "../../src/embed/web-agent-embed.js";
import { ICON_SVGS } from "../../src/ui/icon-svgs.js";

if (!customElements.get("web-agent-bubble")) {
  customElements.define("web-agent-bubble", WebAgentBubble);
}

/** A minimal complete Anthropic message: one text block, normal end of turn. */
function mkJsonResponse(text: string) {
  return new Response(
    JSON.stringify({
      id: "msg_x",
      type: "message",
      role: "assistant",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      stop_sequence: null,
      model: "test",
      usage: { input_tokens: 10, output_tokens: 5 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

describe("WebAgentBubble — the transport mode is not a host option", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("ignores a streaming property and sends one complete-result request", async () => {
    const bodies: Record<string, unknown>[] = [];
    const bubble = document.createElement("web-agent-bubble") as WebAgentBubble & {
      streaming?: boolean;
    };
    bubble.config = { persist: false };
    bubble.type = "anthropic";
    bubble.path = "/api/anthropic";
    bubble.model = "m";
    bubble.fetch = (_url, init) => {
      bodies.push(JSON.parse(init!.body as string) as Record<string, unknown>);
      return Promise.resolve(mkJsonResponse("Hello reply"));
    };
    // The property no longer exists. A host that still writes it must not
    // change the request: this assignment is the whole point of the test.
    bubble.streaming = true;
    document.body.appendChild(bubble);

    const sendPromise = bubble.send("hi");
    const panel = (
      bubble as unknown as {
        panelEl: { session: { initPromise: Promise<void> } } | null;
      }
    ).panelEl;
    await panel!.session.initPromise;
    await sendPromise;

    expect(bodies.length).toBe(1);
    expect(bodies[0].stream).toBe(false);
    expect(
      bubble.messages.filter((m) => m.role === "assistant").map((m) => m.text),
    ).toContain("Hello reply");
  });
});

const ICON_M = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="6"/></svg>';
const ICON_S = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16"/></svg>';
const ICON_T = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l10 20H2z"/></svg>';
const MODEL_OPTIONS = [
  { id: "m", label: "Leo", icon: ICON_M },
  { id: "s", label: "Mochi", icon: ICON_S },
  { id: "t", label: "Third", icon: ICON_T },
];

type BubbleWithPanel = WebAgentBubble & { panelEl: import("../../src/chat-ui/chat-panel.js").AgentChatPanel | null };

async function mountBubble(before?: (b: BubbleWithPanel) => void): Promise<{
  bubble: BubbleWithPanel;
  panel: import("../../src/chat-ui/chat-panel.js").AgentChatPanel;
}> {
  const bubble = document.createElement("web-agent-bubble") as BubbleWithPanel;
  bubble.config = { persist: false };
  bubble.type = "anthropic";
  bubble.path = "/api/anthropic";
  bubble.model = "m";
  bubble.models = MODEL_OPTIONS;
  bubble.fetch = () => Promise.resolve(mkJsonResponse("Hello reply"));
  before?.(bubble);
  document.body.appendChild(bubble);
  await bubble.send("hi");
  const panel = bubble.shadowRoot!.querySelector("agent-chat-panel") as import("../../src/chat-ui/chat-panel.js").AgentChatPanel;
  await panel.session!.initPromise;
  await panel.updateComplete;
  return { bubble, panel };
}

async function openPanelMenu(panel: import("../../src/chat-ui/chat-panel.js").AgentChatPanel): Promise<string[]> {
  if (!panel.menuOpen) (panel.querySelector("#menu-anchor button") as HTMLButtonElement).click();
  await panel.updateComplete;
  return Array.from(panel.querySelectorAll('[role="menuitem"]'))
    .map((b) => b.textContent?.trim() ?? "")
    .filter((l) => l.startsWith("✓"));
}

describe("WebAgentBubble — the model switcher host hook", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("B1 forwards selectedModel before creation and follows later writes", async () => {
    const { bubble, panel } = await mountBubble((b) => {
      b.selectedModel = "s";
    });
    expect(panel.selectedModel).toBe("s");
    expect(await openPanelMenu(panel)).toEqual(["✓ Mochi"]);

    bubble.selectedModel = "t";
    await panel.updateComplete;
    expect(panel.selectedModel).toBe("t");
    expect(await openPanelMenu(panel)).toEqual(["✓ Third"]);

    bubble.selectedModel = undefined;
    await panel.updateComplete;
    expect(panel.selectedModel).toBeUndefined();
    expect(await openPanelMenu(panel)).toEqual(["✓ Leo"]);
  });

  it("B2 a listener on the bubble can cancel and own the check mark", async () => {
    const { bubble, panel } = await mountBubble();
    const seen: { id: string; bubbles: boolean; composed: boolean; cancelable: boolean }[] = [];
    bubble.addEventListener("agent-model-select", (e) => {
      const ev = e as CustomEvent<{ id: string }>;
      seen.push({
        id: ev.detail.id,
        bubbles: ev.bubbles,
        composed: ev.composed,
        cancelable: ev.cancelable,
      });
      ev.preventDefault();
      bubble.selectedModel = "s";
    });

    expect(await openPanelMenu(panel)).toEqual(["✓ Leo"]);
    const mochi = Array.from(panel.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((b) => b.textContent?.trim().endsWith("Mochi"));
    mochi!.click();
    await panel.updateComplete;

    expect(seen).toEqual([{ id: "s", bubbles: true, composed: true, cancelable: true }]);
    expect(panel.session!.getState().model).toBe("m");
    expect(await openPanelMenu(panel)).toEqual(["✓ Mochi"]);
  });
});
const CAT_STORE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12c0 1.85.5 3.58 1.38 5.07L2 22l5.07-1.38C8.52 21.5 10.25 22 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2zm1 14h-2v-2h2v2zm0-4h-2V7h2v5z"/></svg>';

describe("WebAgentBubble launcher icons", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  function mount(): WebAgentBubble {
    const el = document.createElement("web-agent-bubble") as WebAgentBubble;
    el.config = { persist: false };
    el.model = "test-model";
    document.body.appendChild(el);
    return el;
  }

  function iconEl(el: WebAgentBubble): HTMLElement {
    return el.shadowRoot!.querySelector("#launcher-icon") as HTMLElement;
  }

  async function toggleAndSettle(el: WebAgentBubble): Promise<void> {
    el.toggle();
    const panel = el.shadowRoot!.querySelector("agent-chat-panel") as import("../../src/chat-ui/chat-panel.js").AgentChatPanel;
    if (panel) await panel.updateComplete;
  }

  it("renders built-in chat SVG when closed and close SVG when open, with no icon text", async () => {
    const el = mount();
    const closedPath = iconEl(el).querySelector("svg path")?.getAttribute("d");
    expect(closedPath).toBeTruthy();
    expect(ICON_SVGS.chat).toContain(closedPath!);
    expect(iconEl(el).querySelector("i")).toBeNull();
    expect(iconEl(el).textContent?.trim()).toBe("");

    await toggleAndSettle(el);
    const openPath = iconEl(el).querySelector("svg path")?.getAttribute("d");
    expect(openPath).toBeTruthy();
    expect(ICON_SVGS.close).toContain(openPath!);
    expect(openPath).not.toBe(closedPath);
    expect(iconEl(el).querySelector("i")).toBeNull();
    expect(iconEl(el).textContent?.trim()).toBe("");

    await toggleAndSettle(el);
    expect(iconEl(el).querySelector("svg path")?.getAttribute("d")).toBe(closedPath);
  });

  it("renders built-in SVG for a registry name and <i> fallback for an unknown name", () => {
    const el = mount();
    el.launcherIcon = "settings";
    const settingsPath = iconEl(el).querySelector("svg path")?.getAttribute("d");
    expect(settingsPath).toBeTruthy();
    expect(ICON_SVGS.settings).toContain(settingsPath!);
    expect(iconEl(el).querySelector("i")).toBeNull();

    el.launcherIcon = "smart_toy";
    expect(iconEl(el).innerHTML).toBe("<i>smart_toy</i>");
  });

  it("renders host-supplied SVG markup as an <svg> element, not source text", () => {
    const el = mount();
    el.launcherIcon = CAT_STORE_SVG;
    expect(iconEl(el).querySelector("svg")).not.toBeNull();
    expect(iconEl(el).textContent?.trim()).toBe("");
    expect(iconEl(el).querySelector("i")).toBeNull();
  });

  it("escapes HTML characters in ligature names and ignores Object.prototype keys", () => {
    const el = mount();
    el.launcherIcon = "a&b";
    expect(iconEl(el).innerHTML).toBe("<i>a&amp;b</i>");
    expect(iconEl(el).querySelector("i")?.textContent).toBe("a&b");

    el.launcherIcon = "toString";
    expect(iconEl(el).innerHTML).toBe("<i>toString</i>");
  });

  it("preserves closeIcon verbatim when open and agentAvatar <img> when closed", async () => {
    const el = mount();
    el.agentAvatar = "data:image/svg+xml,cat";
    expect(iconEl(el).querySelector("img.wa-launcher-avatar")).not.toBeNull();
    expect(iconEl(el).querySelector("svg")).toBeNull();

    el.closeIcon = "✕";
    await toggleAndSettle(el);
    expect(iconEl(el).innerHTML).toBe("✕");
  });

  it("styles #launcher-icon svg using --wa-icon-size-l and display: block", () => {
    const el = mount();
    const css = el.shadowRoot!.querySelector('style[data-wa-styles="bubble"]')?.textContent ?? "";
    expect(css).toMatch(/#launcher-icon\s+svg\s*\{[^}]*display:\s*block/);
    expect(css).toMatch(/#launcher-icon\s+svg\s*\{[^}]*width:\s*var\(--wa-icon-size-l,\s*28px\)/);
    expect(css).toMatch(/#launcher-icon\s+svg\s*\{[^}]*height:\s*var\(--wa-icon-size-l,\s*28px\)/);
  });
});
