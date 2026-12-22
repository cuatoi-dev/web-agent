import { describe, it, expect, vi } from "vitest";
import type { ToolContext } from "@cuatoi/web-agent-core";
import { createPanelPageTools, panelPageTools } from "./panel-page-tools";
import { testVfs } from "./test-vfs";
import { createDebuggerSession } from "./debugger-session";
import type { HelperWorlds } from "./types";

/** The minimum ToolContext the tools under test read, copied from
 *  `page-eval-tool.test.ts:8-10`. */
function toolCtx(): ToolContext {
  return { app: {}, signal: new AbortController().signal };
}

/** The ref tools' page-side calls all go through one `HelperWorlds`
 *  seam now. `callQueue` shifts one reply per `fn` name per call, mirroring
 *  the old `routed()` helper's per-message-type queues. */
function callQueue(replies: Record<string, unknown[]>) {
  const queues: Record<string, unknown[]> = {};
  for (const [k, v] of Object.entries(replies)) queues[k] = [...v];
  return vi.fn((_tabId: number, _ref: string, fn: string) => {
    const queue = queues[fn];
    // Not covered unless a case queues an explicit hitTest reply.
    if ((!queue || queue.length === 0) && fn === "hitTest") {
      return Promise.resolve({ ok: true, value: { covered: false } });
    }
    if (!queue || queue.length === 0) throw new Error(`unexpected helper call: ${fn}`);
    return Promise.resolve(queue.shift());
  });
}

function callOnDocumentQueue(replies: Record<string, unknown[]>) {
  const queues: Record<string, unknown[]> = {};
  for (const [k, v] of Object.entries(replies)) queues[k] = [...v];
  return vi.fn((_tabId: number, fn: string) => {
    const queue = queues[fn];
    if (!queue || queue.length === 0) throw new Error(`unexpected helper callOnDocument: ${fn}`);
    return Promise.resolve(queue.shift());
  });
}

function fakeHelper(overrides: Partial<HelperWorlds> = {}): HelperWorlds {
  return {
    source: vi.fn().mockResolvedValue(""),
    parseRef: (ref: string) => {
      const n = Number(ref);
      return Number.isInteger(n) && n > 0
        ? { ok: true, frame: "", backendNodeId: n }
        : { ok: false, error: `Invalid ref "${ref}". Take a new snapshot and pass a ref it prints.` };
    },
    resolve: (_tabId: number, ref: string) => ({
      ok: true as const,
      at: { frameId: "top", backendNodeId: Number(ref), refPrefix: "" },
    }),
    frameChain: vi.fn().mockResolvedValue([]),
    frameChainAt: vi.fn().mockResolvedValue([]),
    call: vi.fn().mockRejectedValue(new Error("call not stubbed")),
    callOnDocument: vi.fn().mockRejectedValue(new Error("callOnDocument not stubbed")),
    selectScreenshotTarget: vi.fn().mockRejectedValue(new Error("selectScreenshotTarget not stubbed")),
    highlightScreenshotRef: vi.fn().mockRejectedValue(new Error("highlightScreenshotRef not stubbed")),
    centre: vi.fn().mockRejectedValue(new Error("centre not stubbed")),
    corner: vi.fn().mockRejectedValue(new Error("corner not stubbed")),
    box: vi.fn().mockRejectedValue(new Error("box not stubbed")),
    forget: vi.fn(),
    forgetFrame: vi.fn(),
    ...overrides,
  };
}

const NO_VISION_NAMES = [
  "page_eval",
  "page_fetch",
  "page_console",
  "page_snapshot",
  "page_click",
  "page_drag",
  "page_fill_form",
  "page_select_option",
  "page_verify",
  "page_generate_locator",
  "page_network",
  "page_dialog",
  "page_upload_file",
  "start_debugging",
  "stop_debugging",
  "page_hover",
  "page_press_key",
  "page_emulate",
  "start_recording",
  "stop_recording",
];
const WITH_VISION_NAMES = [...NO_VISION_NAMES, "page_screenshot"];

describe("panelPageTools", () => {
  it("returns one provider that loads page_eval, page_fetch, page_console, the act-by-ref and the verify/locator page tools, and the debugger tools", async () => {
    const providers = panelPageTools({ vfs: testVfs() });
    expect(providers).toHaveLength(1);
    expect(providers[0].name).toBe("panel-page-tools");
    expect(providers[0].required).toBe(false);

    const tools = await providers[0].load();
    expect(tools).toHaveLength(20);
    expect(tools.map((tool) => tool.name)).toEqual(NO_VISION_NAMES);
    expect(tools[2].description).toBeTruthy();
    expect(tools[2].inputSchema).toBeTruthy();
  });
});

describe("panelPageTools vision gate", () => {
  it("G1: panelPageTools() with no options returns 20 tools", async () => {
    const providers = panelPageTools({ vfs: testVfs() });
    const tools = await providers[0].load();
    expect(tools.map((t) => t.name)).toEqual(NO_VISION_NAMES);
  });

  it("G2: endpointType gemini and model gemini-flash-lite-latest returns 21 tools", async () => {
    const providers = panelPageTools({
      vfs: testVfs(),
      endpointType: "gemini",
      model: "gemini-flash-lite-latest",
    });
    const tools = await providers[0].load();
    expect(tools.map((t) => t.name)).toEqual(WITH_VISION_NAMES);
  });

  it("G3: endpointType anthropic and model text-only-model returns 20 tools", async () => {
    const providers = panelPageTools({
      vfs: testVfs(),
      endpointType: "anthropic",
      model: "text-only-model",
    });
    const tools = await providers[0].load();
    expect(tools.map((t) => t.name)).toEqual(NO_VISION_NAMES);
  });

  it("G7: endpointType anthropic and model sonnet (the default profile) returns 21 tools", async () => {
    const providers = panelPageTools({
      vfs: testVfs(),
      endpointType: "anthropic",
      model: "sonnet",
    });
    const tools = await providers[0].load();
    expect(tools.map((t) => t.name)).toEqual(WITH_VISION_NAMES);
  });

  it("G4: endpointType anthropic and model claude-3-5-sonnet returns 21 tools", async () => {
    const providers = panelPageTools({
      vfs: testVfs(),
      endpointType: "anthropic",
      model: "claude-3-5-sonnet",
    });
    const tools = await providers[0].load();
    expect(tools.map((t) => t.name)).toEqual(WITH_VISION_NAMES);
  });

  it("G5: endpointType gemini, model gemini-flash-lite-latest, imageInput: false returns 20 tools", async () => {
    const providers = panelPageTools({
      vfs: testVfs(),
      endpointType: "gemini",
      model: "gemini-flash-lite-latest",
      imageInput: false,
    });
    const tools = await providers[0].load();
    expect(tools.map((t) => t.name)).toEqual(NO_VISION_NAMES);
  });

  it("G6: endpointType anthropic, model text-only-model, imageInput: true returns 21 tools", async () => {
    const providers = panelPageTools({
      vfs: testVfs(),
      endpointType: "anthropic",
      model: "text-only-model",
      imageInput: true,
    });
    const tools = await providers[0].load();
    expect(tools.map((t) => t.name)).toEqual(WITH_VISION_NAMES);
  });
});

describe("createPanelPageTools — act-by-ref page tools", () => {
  function tools(options: Partial<Parameters<typeof createPanelPageTools>[0]> = {}) {
    const [, , , pageSnapshot, pageClick, pageDrag, pageFillForm, pageSelectOption] = createPanelPageTools({ vfs: testVfs(), ...options });
    return { pageSnapshot, pageClick, pageDrag, pageFillForm, pageSelectOption };
  }

  const APPLY_TARGET = { role: "button", name: "Apply", label: '[4] button "Apply"', isPassword: false };
  const COUPON_TARGET = { role: "textbox", name: "Coupon", label: '[7] textbox "Coupon"', isPassword: false };
  const EMAIL_TARGET = { role: "textbox", name: "Email", label: '[9] textbox "Email"', isPassword: false };

  function started() {
    const detachListeners: ((tabId: number, reason: string) => void)[] = [];
    const api = {
      attach: vi.fn().mockResolvedValue(undefined),
      detach: vi.fn().mockResolvedValue(undefined),
      sendCommand: vi.fn((_tabId: number, method: string) =>
        Promise.resolve(method === "Runtime.evaluate" ? { result: { type: "string", value: "UA/1" } } : {}),
      ),
      tabUrl: vi.fn().mockResolvedValue("http://localhost:10040/checkout.html"),
      onDetach: vi.fn((l: (tabId: number, reason: string) => void) => { detachListeners.push(l); }),
      onEvent: vi.fn(),
    };
    const session = createDebuggerSession(api);
    const fireDetach = (t: number, r: string) => { for (const l of detachListeners) l(t, r); };
    return { api, session, fireDetach };
  }

  describe("page_snapshot", () => {
    it("gates first when debugging is not started", async () => {
      const { pageSnapshot } = tools();
      const result = await pageSnapshot.execute({ tabId: 1 }, toolCtx());
      expect(result).toEqual({ content: "Debugging is not started on tab #1. Call start_debugging first.", isError: true });
    });

    it("returns the accessibility tree rendered by ax-snapshot", async () => {
      const { api, session } = started();
      await session.start(1);
      api.sendCommand.mockImplementation((_tabId: number, method: string) => {
        if (method === "Accessibility.getFullAXTree") {
          return Promise.resolve({
            nodes: [
              { nodeId: "1", role: { type: "internalRole", value: "RootWebArea" }, childIds: ["2"], backendDOMNodeId: 1 },
              { nodeId: "2", role: { type: "role", value: "textbox" }, name: { value: "Coupon" }, value: { value: "SAVE10" }, backendDOMNodeId: 2 },
            ],
          });
        }
        return Promise.resolve({});
      });
      const { pageSnapshot } = tools({ debuggerSession: session });

      const result = await pageSnapshot.execute({ tabId: 1, include_text: "Coupon" }, toolCtx());
      expect(result.isError).toBeFalsy();
      // include_text keeps the matched node's ancestors too — the root line stays.
      expect(result.content).toBe('- RootWebArea [ref=1]\n  - textbox "Coupon" [ref=2]: SAVE10');
    });

    it("returns the same text when the style capture rejects", async () => {
      const { api, session } = started();
      await session.start(1);
      api.sendCommand.mockImplementation((_tabId: number, method: string) => {
        if (method === "DOMSnapshot.captureSnapshot") return Promise.reject(new Error("boom"));
        if (method === "Accessibility.getFullAXTree") {
          return Promise.resolve({
            nodes: [
              { nodeId: "1", role: { type: "internalRole", value: "RootWebArea" }, childIds: ["2"], backendDOMNodeId: 1 },
              { nodeId: "2", role: { type: "role", value: "generic" }, name: { value: "" }, childIds: ["3"], backendDOMNodeId: 2 },
              { nodeId: "3", role: { type: "internalRole", value: "StaticText" }, name: { value: "Tab" }, backendDOMNodeId: 3 },
            ],
          });
        }
        return Promise.resolve({});
      });
      const { pageSnapshot } = tools({ debuggerSession: session });

      const result = await pageSnapshot.execute({ tabId: 1 }, toolCtx());
      expect(result).toEqual({ content: '- RootWebArea [ref=1]\n  - StaticText "Tab"' });
    });

    it("scope with a ref not on the page returns the SCOPE_MISSING text", async () => {
      const { api, session } = started();
      await session.start(1);
      api.sendCommand.mockImplementation((_tabId: number, method: string) =>
        Promise.resolve(method === "Accessibility.getFullAXTree" ? { nodes: [{ nodeId: "1", backendDOMNodeId: 1 }] } : {}),
      );
      const { pageSnapshot } = tools({ debuggerSession: session });

      const result = await pageSnapshot.execute({ tabId: 1, scope: "999999" }, toolCtx());
      expect(result).toEqual({ content: "Ref 999999 is not on the page. Take a new snapshot.", isError: true });
    });
  });

  describe("page_click", () => {
    it("gate first, nothing called when debugging is not started", async () => {
      const call = vi.fn();
      const { pageClick } = tools({ helper: fakeHelper({ call }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4" }, toolCtx());
      expect(result).toEqual({
        content: "Debugging is not started on tab #1. Call start_debugging first.",
        isError: true,
      });
      expect(call).not.toHaveBeenCalled();
    });

    it("stale describe returns error without dispatching click", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({ describe: [{ ok: true, value: { connected: false } }] });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageClick.execute({ tabId: 1, ref: "5" }, toolCtx());
      expect(result).toEqual({
        content: "Ref 5 is no longer on the page. Take a new snapshot.",
        isError: true,
      });
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", expect.anything());
    });

    it("ask + Reject prompts confirm and halts without centre or click", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Place order", desc: 'button "Place order"', permission: "ask", reason: "Charges the card", disabled: false } }],
      });
      const centre = vi.fn();
      const confirmInteraction = vi.fn().mockResolvedValue(false);
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }), confirmInteraction });

      const result = await pageClick.execute({ tabId: 1, ref: "3" }, toolCtx());
      expect(confirmInteraction).toHaveBeenCalledWith({
        action: "click",
        ref: "3",
        name: "Place order",
        reason: "Charges the card",
      });
      expect(result.content).toBe(
        'Action "click" on [3] "Place order" was not confirmed by the user; not performed.',
      );
      expect(centre).not.toHaveBeenCalled();
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", expect.anything());
    });

    it("happy path clicks element using real mouse commands", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Apply", desc: 'button "Apply"', permission: "allow", disabled: false } }],
        target: [{ ok: true, value: APPLY_TARGET }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4" }, toolCtx());
      expect(result).toEqual({ content: 'Clicked [4] button "Apply".' });
      expect(centre).toHaveBeenCalledWith(1, "4");
      expect(api.sendCommand).toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: 40,
        y: 50,
      });
      expect(api.sendCommand).toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: 40,
        y: 50,
        button: "left",
        clickCount: 1,
      });
      expect(api.sendCommand).toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: 40,
        y: 50,
        button: "left",
        clickCount: 1,
      });
    });

    it("block-policy refusal returns error and does not click", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Clear saved cards", desc: 'button "Clear saved cards"', permission: "block", disabled: false, refusal: 'Blocked by interaction policy ("block"): not allowed to operate [4] "Clear saved cards"; ask the user to do it themselves.' } }],
      });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4" }, toolCtx());
      expect(result).toEqual({
        content: 'Blocked by interaction policy ("block"): not allowed to operate [4] "Clear saved cards"; ask the user to do it themselves.',
        isError: true,
      });
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", expect.anything());
    });

    it("Cancel during the click returns Cancel gate error", async () => {
      const { api, session, fireDetach } = started();
      api.sendCommand.mockImplementation((_tabId: number, method: string) => {
        if (method === "Input.dispatchMouseEvent") {
          fireDetach(1, "canceled_by_user");
          return Promise.reject(new Error("detach"));
        }
        return Promise.resolve({});
      });
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Apply", desc: 'button "Apply"', permission: "allow", disabled: false } }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4" }, toolCtx());
      expect(result).toEqual({
        content:
          "Debugging stopped on tab #1: the user pressed Cancel on Chrome's bar. Call start_debugging to continue.",
        isError: true,
      });
    });

    it("other command failure returns error message", async () => {
      const { api, session } = started();
      api.sendCommand.mockImplementation((_tabId: number, method: string) => {
        if (method === "Input.dispatchMouseEvent") {
          return Promise.reject(new Error("No tab with given id 1."));
        }
        return Promise.resolve({});
      });
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Apply", desc: 'button "Apply"', permission: "allow", disabled: false } }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4" }, toolCtx());
      expect(result).toEqual({
        content: "No tab with given id 1.",
        isError: true,
      });
    });

    it("description ends with Needs start_debugging on the tab first. and does not say 'activated'", () => {
      const { pageClick } = tools();
      expect(pageClick.description).toMatch(/Needs start_debugging on the tab first\.$/);
      expect(pageClick.description).not.toMatch(/activated/);
    });

    it("double-click happy path dispatches clickCount 1 then clickCount 2 pairs", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Alice", desc: 'cell "Alice"', permission: "allow", disabled: false } }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4", doubleClick: true }, toolCtx());
      expect(result).toEqual({ content: 'Double-clicked [4] cell "Alice".' });
      const mouseCalls = api.sendCommand.mock.calls
        .filter((c) => c[1] === "Input.dispatchMouseEvent")
        .map((c) => c[2]);
      expect(mouseCalls).toEqual([
        { type: "mouseMoved", x: 40, y: 50 },
        { type: "mousePressed", x: 40, y: 50, button: "left", clickCount: 1 },
        { type: "mouseReleased", x: 40, y: 50, button: "left", clickCount: 1 },
        { type: "mousePressed", x: 40, y: 50, button: "left", clickCount: 2 },
        { type: "mouseReleased", x: 40, y: 50, button: "left", clickCount: 2 },
      ]);
    });

    it("right-click happy path dispatches right-button press and release", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Invoice 42", desc: 'row "Invoice 42"', permission: "allow", disabled: false } }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "5", button: "right" }, toolCtx());
      expect(result).toEqual({ content: 'Right-clicked [5] row "Invoice 42".' });
      const mouseCalls = api.sendCommand.mock.calls
        .filter((c) => c[1] === "Input.dispatchMouseEvent")
        .map((c) => c[2]);
      expect(mouseCalls).toEqual([
        { type: "mouseMoved", x: 40, y: 50 },
        { type: "mousePressed", x: 40, y: 50, button: "right", clickCount: 1 },
        { type: "mouseReleased", x: 40, y: 50, button: "right", clickCount: 1 },
      ]);
    });

    it("rejects doubleClick with right button before calling describe", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = vi.fn();
      const centre = vi.fn();
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4", doubleClick: true, button: "right" }, toolCtx());
      expect(result).toEqual({ content: "doubleClick works with the left button only.", isError: true });
      expect(call).not.toHaveBeenCalled();
      expect(centre).not.toHaveBeenCalled();
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", expect.anything());
    });

    it("rejects invalid button middle before calling describe", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = vi.fn();
      const centre = vi.fn();
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4", button: "middle" }, toolCtx());
      expect(result).toEqual({ content: 'button must be "left" or "right".', isError: true });
      expect(call).not.toHaveBeenCalled();
      expect(centre).not.toHaveBeenCalled();
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", expect.anything());
    });

    it("confirmInteraction receives double-click and right-click actions", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [
          { ok: true, value: { connected: true, name: "Bob", desc: 'cell "Bob"', permission: "ask", reason: "Opens a customer record", disabled: false } },
          { ok: true, value: { connected: true, name: "Bob", desc: 'cell "Bob"', permission: "ask", reason: "Opens a customer record", disabled: false } },
        ],
      });
      const confirmInteraction = vi.fn().mockResolvedValue(false);
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call }), confirmInteraction });

      const dblResult = await pageClick.execute({ tabId: 1, ref: "6", doubleClick: true }, toolCtx());
      expect(confirmInteraction).toHaveBeenCalledWith({
        action: "double-click",
        ref: "6",
        name: "Bob",
        reason: "Opens a customer record",
      });
      expect(dblResult).toEqual({
        content: 'Action "double-click" on [6] "Bob" was not confirmed by the user; not performed.',
      });
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", expect.anything());

      const rightResult = await pageClick.execute({ tabId: 1, ref: "6", button: "right" }, toolCtx());
      expect(confirmInteraction).toHaveBeenCalledWith({
        action: "right-click",
        ref: "6",
        name: "Bob",
        reason: "Opens a customer record",
      });
      expect(rightResult).toEqual({
        content: 'Action "right-click" on [6] "Bob" was not confirmed by the user; not performed.',
      });
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", expect.anything());
    });

    it("a covered target still clicks and appends the warning", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Bob", desc: 'cell "Bob"', permission: "allow", disabled: false } }],
        hitTest: [{ ok: true, value: { covered: true, desc: 'menuitem "Delete"' } }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "6", doubleClick: true }, toolCtx());
      expect(result).toEqual({
        content:
          'Double-clicked [6] cell "Bob". Warning: [6] was covered by menuitem "Delete", so the click may have landed on that element instead.',
      });
      const mouseCalls = api.sendCommand.mock.calls
        .filter((c) => c[1] === "Input.dispatchMouseEvent")
        .map((c) => c[2]);
      expect(mouseCalls).toEqual([
        { type: "mouseMoved", x: 40, y: 50 },
        { type: "mousePressed", x: 40, y: 50, button: "left", clickCount: 1 },
        { type: "mouseReleased", x: 40, y: 50, button: "left", clickCount: 1 },
        { type: "mousePressed", x: 40, y: 50, button: "left", clickCount: 2 },
        { type: "mouseReleased", x: 40, y: 50, button: "left", clickCount: 2 },
      ]);
    });

    it("a failed hit test adds no warning and still clicks", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Alice", desc: 'cell "Alice"', permission: "allow", disabled: false } }],
        hitTest: [{ ok: false, error: "hit test failed" }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }) });

      const result = await pageClick.execute({ tabId: 1, ref: "4" }, toolCtx());
      expect(result).toEqual({ content: 'Clicked [4] cell "Alice".' });
      expect(api.sendCommand).toHaveBeenCalledWith(1, "Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: 40,
        y: 50,
        button: "left",
        clickCount: 1,
      });
    });

    it("recording pauses before realClick and resumes after during double-click", async () => {
      const { session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Alice", desc: 'cell "Alice"', permission: "allow", disabled: false } }],
      });
      const centre = vi.fn().mockResolvedValue({ ok: true, x: 40, y: 50 });
      const events: string[] = [];
      const recording = {
        pause: vi.fn(() => {
          events.push("pause");
          return Promise.resolve();
        }),
        resume: vi.fn(() => {
          events.push("resume");
          return Promise.resolve();
        }),
      };
      const { pageClick } = tools({ debuggerSession: session, helper: fakeHelper({ call, centre }), recording });
      const originalRealClick = session.realClick.bind(session);
      session.realClick = vi.fn(async (...args) => {
        events.push("realClick");
        return originalRealClick(...args);
      });

      const result = await pageClick.execute({ tabId: 1, ref: "4", doubleClick: true }, toolCtx());
      expect(result).toEqual({ content: 'Double-clicked [4] cell "Alice".' });
      expect(recording.pause).toHaveBeenCalledWith(1);
      expect(recording.resume).toHaveBeenCalledWith(1);
      expect(events).toEqual(["pause", "realClick", "resume"]);
    });

    it("summarize formats click, double-click, and right-click", () => {
      const { pageClick } = tools();
      expect(pageClick.summarize({ tabId: 3, ref: "2" })).toBe("Click [2] in tab #3");
      expect(pageClick.summarize({ tabId: 3, ref: "2", doubleClick: true })).toBe("Double-click [2] in tab #3");
      expect(pageClick.summarize({ tabId: 3, ref: "2", button: "right" })).toBe("Right-click [2] in tab #3");
    });
  });

  describe("page_fill_form", () => {
    it("gate first, even with empty fields", async () => {
      const { pageFillForm } = tools();
      const result = await pageFillForm.execute({ tabId: 1, fields: [] }, toolCtx());
      expect(result).toEqual({
        content: "Debugging is not started on tab #1. Call start_debugging first.",
        isError: true,
      });
    });

    it("empty fields after start returns named error without calling the helper", async () => {
      const { session } = started();
      await session.start(1);

      const call = vi.fn();
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageFillForm.execute({ tabId: 1, fields: [] }, toolCtx());
      expect(result).toEqual({
        content: "page_fill_form needs at least one field.",
        isError: true,
      });
      expect(call).not.toHaveBeenCalled();
    });

    it("stale describe on the second field returns error without filling the first", async () => {
      const { api, session } = started();
      await session.start(1);

      const describeQueue = [
        { ok: true, value: { connected: true, name: "Coupon", desc: 'textbox "Coupon"', permission: "allow", disabled: false } },
        { ok: true, value: { connected: false } },
      ];
      const call = vi.fn((_tabId: number, _ref: string, fn: string) => {
        if (fn === "describe") return Promise.resolve(describeQueue.shift());
        throw new Error(`unexpected helper call: ${fn}`);
      });
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageFillForm.execute(
        { tabId: 1, fields: [{ ref: "7", value: "SAVE10" }, { ref: "9", value: "x@y.com" }] },
        toolCtx(),
      );
      expect(result).toEqual({
        content: "Ref 9 is no longer on the page. Take a new snapshot.",
        isError: true,
      });
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "DOM.focus", expect.anything());
    });

    it("ask + Reject prompts confirm and halts if rejected", async () => {
      const { api, session } = started();
      await session.start(1);

      const describeQueue = [
        { ok: true, value: { connected: true, name: "Coupon", desc: 'textbox "Coupon"', permission: "allow", disabled: false } },
        { ok: true, value: { connected: true, name: "Notes", desc: 'textbox "Notes"', permission: "ask", reason: "PII", disabled: false } },
      ];
      const call = vi.fn((_tabId: number, _ref: string, fn: string) => {
        if (fn === "describe") return Promise.resolve(describeQueue.shift());
        throw new Error(`unexpected helper call: ${fn}`);
      });
      const confirmInteraction = vi.fn().mockResolvedValue(false);
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }), confirmInteraction });

      const result = await pageFillForm.execute(
        { tabId: 1, fields: [{ ref: "7", value: "SAVE10" }, { ref: "8", value: "hi" }] },
        toolCtx(),
      );
      expect(confirmInteraction).toHaveBeenCalledWith({ action: "fill", ref: "8", name: "Notes", reason: "PII" });
      expect(result.content).toBe('Action "fill" on [8] "Notes" was not confirmed by the user; no fields filled.');
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "DOM.focus", expect.anything());
    });

    it("happy path, one field with text, one empty", async () => {
      const { api, session } = started();
      await session.start(1);

      const describeQueue = [
        { ok: true, value: { connected: true, name: "Coupon", desc: 'textbox "Coupon"', permission: "allow", disabled: false } },
        { ok: true, value: { connected: true, name: "Email", desc: 'textbox "Email"', permission: "allow", disabled: false } },
      ];
      const fillPrepareQueue = [{ ok: true, value: { ok: true, hadText: true } }, { ok: true, value: { ok: true, hadText: false } }];
      const targetQueue = [{ ok: true, value: COUPON_TARGET }, { ok: true, value: EMAIL_TARGET }];
      const readValueQueue = [{ ok: true, value: { value: "SAVE10" } }, { ok: true, value: { value: "qa@example.com" } }];
      const call = vi.fn((_tabId: number, _ref: string, fn: string) => {
        if (fn === "describe") return Promise.resolve(describeQueue.shift());
        if (fn === "fillPrepare") return Promise.resolve(fillPrepareQueue.shift());
        if (fn === "target") return Promise.resolve(targetQueue.shift());
        if (fn === "readValue") return Promise.resolve(readValueQueue.shift());
        throw new Error(`unexpected helper call: ${fn}`);
      });
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageFillForm.execute(
        {
          tabId: 1,
          fields: [
            { ref: "7", value: "SAVE10" },
            { ref: "9", value: "qa@example.com" },
          ],
        },
        toolCtx(),
      );

      expect(result).toEqual({
        content: 'Filled 2 fields: [7] textbox "Coupon", [9] textbox "Email".',
      });

      const focusCalls = api.sendCommand.mock.calls.filter(([, method]) => method === "DOM.focus");
      expect(focusCalls).toEqual([
        [1, "DOM.focus", { backendNodeId: 7 }],
        [1, "DOM.focus", { backendNodeId: 9 }],
      ]);
      const inputCalls = api.sendCommand.mock.calls.filter(([, method]) => method.startsWith("Input."));
      expect(inputCalls).toEqual([
        [1, "Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }],
        [1, "Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }],
        [1, "Input.insertText", { text: "SAVE10" }],
        [1, "Input.insertText", { text: "qa@example.com" }],
      ]);
    });

    it("preserves spaces in the value it types (card number)", async () => {
      const { api, session } = started();
      await session.start(1);

      const call = vi.fn((_tabId: number, _ref: string, fn: string) => {
        if (fn === "describe") return Promise.resolve({ ok: true, value: { connected: true, name: "Card number", desc: 'textbox "Card number"', permission: "allow", disabled: false } });
        if (fn === "fillPrepare") return Promise.resolve({ ok: true, value: { ok: true, hadText: false } });
        if (fn === "target") return Promise.resolve({ ok: true, value: { role: "textbox", name: "Card number", label: '[7] textbox "Card number"', isPassword: false } });
        if (fn === "readValue") return Promise.resolve({ ok: true, value: { value: "4242 4242 4242 4242" } });
        throw new Error(`unexpected helper call: ${fn}`);
      });
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageFillForm.execute(
        { tabId: 1, fields: [{ ref: "7", value: "4242 4242 4242 4242" }] },
        toolCtx(),
      );

      expect(result.isError).toBeFalsy();
      // The fill path sends the value verbatim through Input.insertText, so the
      // spaces survive. If this fails, the fill path drops spaces and must be
      // fixed — not the spec's whitespace normalisation.
      expect(api.sendCommand).toHaveBeenCalledWith(1, "Input.insertText", { text: "4242 4242 4242 4242" });
    });

    it("mismatch reports read-back mismatch line", async () => {
      const { session } = started();
      await session.start(1);

      const call = vi.fn((_tabId: number, _ref: string, fn: string) => {
        if (fn === "describe") return Promise.resolve({ ok: true, value: { connected: true, name: "Coupon", desc: 'textbox "Coupon"', permission: "allow", disabled: false } });
        if (fn === "fillPrepare") return Promise.resolve({ ok: true, value: { ok: true, hadText: false } });
        if (fn === "target") return Promise.resolve({ ok: true, value: COUPON_TARGET });
        if (fn === "readValue") return Promise.resolve({ ok: true, value: { value: "SAVE1" } });
        throw new Error(`unexpected helper call: ${fn}`);
      });
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageFillForm.execute(
        { tabId: 1, fields: [{ ref: "7", value: "SAVE10" }] },
        toolCtx(),
      );

      expect(result.content).toBe(
        'Filled 1 field: [7] textbox "Coupon".\n[7] textbox "Coupon": set "SAVE10" but value read back as "SAVE1".',
      );
    });

    it("fillPrepare error on second field stops fill and reports partial failure", async () => {
      const { api, session } = started();
      await session.start(1);

      const describeQueue = [
        { ok: true, value: { connected: true, name: "Coupon", desc: 'textbox "Coupon"', permission: "allow", disabled: false } },
        { ok: true, value: { connected: true, name: "Email", desc: 'textbox "Email"', permission: "allow", disabled: false } },
      ];
      const fillPrepareQueue = [
        { ok: true, value: { ok: true, hadText: false } },
        { ok: true, value: { ok: false, message: "Ref 9 is not a text input, textarea, or contenteditable." } },
      ];
      const targetQueue = [{ ok: true, value: COUPON_TARGET }];
      const call = vi.fn((_tabId: number, _ref: string, fn: string) => {
        if (fn === "describe") return Promise.resolve(describeQueue.shift());
        if (fn === "fillPrepare") return Promise.resolve(fillPrepareQueue.shift());
        if (fn === "target") return Promise.resolve(targetQueue.shift());
        if (fn === "readValue") return Promise.resolve({ ok: true, value: { value: "SAVE10" } });
        throw new Error(`unexpected helper call: ${fn}`);
      });
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageFillForm.execute(
        {
          tabId: 1,
          fields: [
            { ref: "7", value: "SAVE10" },
            { ref: "9", value: "qa@example.com" },
          ],
        },
        toolCtx(),
      );

      expect(result).toEqual({
        content: 'Filled 1 of 2 fields: [7] textbox "Coupon". Field [9] failed: Ref 9 is not a text input, textarea, or contenteditable.',
        isError: true,
      });
      expect(api.sendCommand).not.toHaveBeenCalledWith(1, "Input.insertText", { text: "qa@example.com" });
    });

    it("Cancel mid-fill returns Cancel gate error", async () => {
      const { api, session, fireDetach } = started();
      api.sendCommand.mockImplementation((_tabId: number, method: string) => {
        if (method === "Input.insertText") {
          fireDetach(1, "canceled_by_user");
          return Promise.reject(new Error("detach"));
        }
        return Promise.resolve({});
      });
      await session.start(1);

      const call = vi.fn((_tabId: number, _ref: string, fn: string) => {
        if (fn === "describe") return Promise.resolve({ ok: true, value: { connected: true, name: "Coupon", desc: 'textbox "Coupon"', permission: "allow", disabled: false } });
        if (fn === "fillPrepare") return Promise.resolve({ ok: true, value: { ok: true, hadText: false } });
        throw new Error(`unexpected helper call: ${fn}`);
      });
      const { pageFillForm } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageFillForm.execute(
        { tabId: 1, fields: [{ ref: "7", value: "SAVE10" }] },
        toolCtx(),
      );

      expect(result).toEqual({
        content:
          "Debugging stopped on tab #1: the user pressed Cancel on Chrome's bar. Call start_debugging to continue.",
        isError: true,
      });
    });

    it("description ends with Needs start_debugging on the tab first.", () => {
      const { pageFillForm } = tools();
      expect(pageFillForm.description).toMatch(/Needs start_debugging on the tab first\.$/);
    });
  });

  describe("page_select_option", () => {
    it("rejects empty values with named error", async () => {
      const call = vi.fn();
      const { pageSelectOption } = tools({ helper: fakeHelper({ call }) });

      const result = await pageSelectOption.execute({ tabId: 1, ref: "5", values: [] }, toolCtx());

      expect(result.isError).toBe(true);
      expect(result.content).toBe("page_select_option needs at least one value.");
      expect(call).not.toHaveBeenCalled();
    });

    it("step 1 returns error if single-select passed multiple values", async () => {
      const { session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Shipping", desc: 'combobox "Shipping"', permission: "allow", disabled: false } }],
        selectPrepare: [{ ok: true, value: { ok: false, message: "Ref 5 is a single-choice select; pass exactly one value." } }],
      });
      const { pageSelectOption } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageSelectOption.execute({ tabId: 1, ref: "5", values: ["Standard", "Express"] }, toolCtx());

      expect(result.isError).toBe(true);
      expect(result.content).toBe("Ref 5 is a single-choice select; pass exactly one value.");
    });

    it("step 2 prompts confirmInteraction for ask-tier", async () => {
      const { session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Shipping", desc: 'combobox "Shipping"', permission: "ask", reason: "Changes billing", disabled: false } }],
        selectPrepare: [{ ok: true, value: { ok: true, name: "Shipping", target: { role: "combobox", name: "Shipping", label: '[5] combobox "Shipping"', isPassword: false } } }],
      });
      const confirmInteraction = vi.fn().mockResolvedValue(false);
      const { pageSelectOption } = tools({ debuggerSession: session, helper: fakeHelper({ call }), confirmInteraction });

      const result = await pageSelectOption.execute({ tabId: 1, ref: "5", values: ["Express"] }, toolCtx());

      expect(confirmInteraction).toHaveBeenCalledWith({
        action: "select_option",
        ref: "5",
        name: "Shipping",
        reason: "Changes billing",
      });
      expect(result.content).toBe(
        'Action "select_option" on [5] "Shipping" was not confirmed by the user; not performed.',
      );
    });

    it("step 3 executes selectOptions and returns text", async () => {
      const { session } = started();
      await session.start(1);

      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Extras", desc: 'combobox "Extras"', permission: "allow", disabled: false } }],
        selectPrepare: [{
          ok: true,
          value: {
            ok: true,
            name: "Extras",
            target: { role: "listbox", name: "Extras", label: '[6] listbox "Extras"', isPassword: false },
          },
        }],
        selectExecute: [{ ok: true, value: { text: 'Selected "Gift wrap", "Card" in [6] combobox "Extras".' } }],
      });
      const { pageSelectOption } = tools({ debuggerSession: session, helper: fakeHelper({ call }) });

      const result = await pageSelectOption.execute({ tabId: 1, ref: "6", values: ["Gift wrap", "Card"] }, toolCtx());

      expect(result.isError).toBeFalsy();
      expect(result.content).toBe('Selected "Gift wrap", "Card" in [6] combobox "Extras".');
    });
  });

  describe("createPanelPageTools — verify and locator tools", () => {
    function getVerifyLocatorTools(helper: HelperWorlds, debuggerSession = started().session) {
      const all = createPanelPageTools({ vfs: testVfs(), helper, debuggerSession });
      const pageVerify = all.find((t) => t.name === "page_verify");
      const pageGenerateLocator = all.find((t) => t.name === "page_generate_locator");
      if (!pageVerify || !pageGenerateLocator) throw new Error("tools not found");
      return { pageVerify, pageGenerateLocator };
    }

    it("page_verify input errors never call the helper", async () => {
      const { session } = started();
      await session.start(1);
      const call = vi.fn();
      const { pageVerify } = getVerifyLocatorTools(fakeHelper({ call }), session);

      const cases = [
        { input: { tabId: 1, kind: "element_visible" }, error: 'page_verify kind "element_visible" needs ref or role.' },
        { input: { tabId: 1, kind: "text_visible" }, error: 'page_verify kind "text_visible" needs text.' },
        { input: { tabId: 1, kind: "value" }, error: 'page_verify kind "value" needs ref.' },
        { input: { tabId: 1, kind: "value", ref: "2" }, error: 'page_verify kind "value" needs value.' },
        { input: { tabId: 1, kind: "list", role: "list" }, error: 'page_verify kind "list" needs items.' },
        { input: { tabId: 1, kind: "list", items: ["a"] }, error: 'page_verify kind "list" needs ref or role.' },
      ];

      for (const c of cases) {
        const res = await pageVerify.execute(c.input, toolCtx());
        expect(res).toEqual({ content: c.error, isError: true });
      }
      expect(call).not.toHaveBeenCalled();
    });

    it('page_verify value "" is allowed', async () => {
      const { session } = started();
      await session.start(1);
      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Coupon", desc: 'textbox "Coupon"', permission: "allow", disabled: false } }],
        verify: [{ ok: true, value: { text: 'PASS [2] textbox "Coupon" has value "".', isError: false, target: COUPON_TARGET } }],
      });
      const { pageVerify } = getVerifyLocatorTools(fakeHelper({ call }), session);

      const result = await pageVerify.execute({ tabId: 1, kind: "value", ref: "2", value: "" }, toolCtx());
      expect(result.content).toBe('PASS [2] textbox "Coupon" has value "".');
      expect(result.isError).toBeFalsy();
    });

    it("page_verify returns PASS/FAIL as normal results", async () => {
      const { session } = started();
      await session.start(1);
      const callOnDocument = callOnDocumentQueue({
        verify: [{ ok: true, value: { text: 'FAIL expected text "Enter a code" to be visible; found no matching text.', isError: false } }],
      });
      const { pageVerify } = getVerifyLocatorTools(fakeHelper({ callOnDocument }), session);

      const result = await pageVerify.execute({ tabId: 1, kind: "text_visible", text: "Enter a code" }, toolCtx());
      expect(result.content).toBe('FAIL expected text "Enter a code" to be visible; found no matching text.');
      expect(result.isError).toBeFalsy();
    });

    it("page_verify and page_generate_locator gate before debugging starts", async () => {
      const { session } = started();
      const { pageVerify, pageGenerateLocator } = getVerifyLocatorTools(fakeHelper(), session);

      const vRes = await pageVerify.execute({ tabId: 1, kind: "text_visible", text: "Apply" }, toolCtx());
      expect(vRes).toEqual({
        content: "Debugging is not started on tab #1. Call start_debugging first.",
        isError: true,
      });

      const lRes = await pageGenerateLocator.execute({ tabId: 1, ref: "3" }, toolCtx());
      expect(lRes).toEqual({
        content: "Debugging is not started on tab #1. Call start_debugging first.",
        isError: true,
      });
    });

    it("page_verify with a stale ref returns the stale-ref text", async () => {
      const { session } = started();
      await session.start(1);
      const call = callQueue({ describe: [{ ok: true, value: { connected: false } }] });
      const { pageVerify } = getVerifyLocatorTools(fakeHelper({ call }), session);

      const result = await pageVerify.execute({ tabId: 1, kind: "value", ref: "2", value: "x" }, toolCtx());
      expect(result).toEqual({ content: "Ref 2 is no longer on the page. Take a new snapshot.", isError: true });
    });

    it("page_generate_locator prints the helper's set with the frame chain", async () => {
      const { session } = started();
      await session.start(1);
      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Pay", desc: 'button "Pay"', permission: "allow", disabled: false } }],
        locator: [{ ok: true, value: { role: "button", name: "Pay", roleMatches: 1, id: "pay", css: "#pay", xpath: "//*[@id='pay']" } }],
      });
      const frameChain = vi.fn().mockResolvedValue(["#payment"]);
      const { pageGenerateLocator } = getVerifyLocatorTools(fakeHelper({ call, frameChain }), session);

      const result = await pageGenerateLocator.execute({ tabId: 1, ref: "3" }, toolCtx());
      expect(result).toEqual({
        content:
          '[3] button "Pay"\n  role+name: button "Pay" (matches 1)\n  id: pay\n  data-testid: —\n  name: —\n  css: #pay\n  xpath: //*[@id=\'pay\']\n  frames: #payment',
      });
      expect(call).toHaveBeenCalledWith(1, "3", "locator", []);
      expect(frameChain).toHaveBeenCalledWith(1, "3");
    });

    it("page_generate_locator returns the helper error", async () => {
      const { session } = started();
      await session.start(1);
      const call = callQueue({
        describe: [{ ok: true, value: { connected: true, name: "Pay", desc: 'button "Pay"', permission: "allow", disabled: false } }],
        locator: [{ ok: false, error: "boom" }],
      });
      const frameChain = vi.fn().mockResolvedValue(["#payment"]);
      const { pageGenerateLocator } = getVerifyLocatorTools(fakeHelper({ call, frameChain }), session);

      const result = await pageGenerateLocator.execute({ tabId: 1, ref: "3" }, toolCtx());
      expect(result).toEqual({ content: "boom", isError: true });
      expect(frameChain).not.toHaveBeenCalled();
    });

    it("summarize", () => {
      const { pageVerify, pageGenerateLocator } = getVerifyLocatorTools(fakeHelper());
      expect(pageVerify.summarize?.({ tabId: 3, kind: "text_visible" })).toBe("Verify text_visible in tab #3");
      expect(pageGenerateLocator.summarize?.({ tabId: 3, ref: "7" })).toBe("Locator for [7] in tab #3");
    });
  });
});

describe("createPanelPageTools — step phrases", () => {
  const PHRASED_NAMES = [
    "page_snapshot", "page_click", "page_drag", "page_fill_form", "page_select_option",
    "page_verify", "page_generate_locator", "page_network", "page_dialog",
    "start_recording", "stop_recording",
    "start_debugging", "stop_debugging", "page_hover", "page_press_key",
    "page_upload_file", "page_emulate", "page_screenshot",
  ];

  function toolsWithVision(overrides: Partial<Parameters<typeof createPanelPageTools>[0]> = {}) {
    return createPanelPageTools({ vfs: testVfs(), endpointType: "anthropic", model: "sonnet", ...overrides });
  }

  it("every page tool carries a phrase", () => {
    const tools = toolsWithVision();
    for (const name of PHRASED_NAMES) {
      const tool = tools.find((t) => t.name === name);
      expect(tool, `${name} must exist`).toBeTruthy();
      expect(typeof tool?.phrase, `${name}.phrase`).toBe("function");
      expect(typeof tool?.inProgressPhrase, `${name}.inProgressPhrase`).toBe("function");
    }
  });

  it("page_eval, page_fetch and page_console carry none", () => {
    const tools = toolsWithVision();
    for (const name of ["page_eval", "page_fetch", "page_console"]) {
      const tool = tools.find((t) => t.name === name);
      expect(tool?.phrase, `${name}.phrase`).toBeUndefined();
      expect(tool?.inProgressPhrase, `${name}.inProgressPhrase`).toBeUndefined();
    }
  });

  it("a real call fills the host map", async () => {
    const api = {
      attach: vi.fn().mockResolvedValue(undefined),
      detach: vi.fn().mockResolvedValue(undefined),
      sendCommand: vi.fn((_tabId: number, method: string) =>
        Promise.resolve(
          method === "Accessibility.getFullAXTree"
            ? { nodes: [{ nodeId: "1", role: { value: "textbox" }, name: { value: "Coupon" }, value: { value: "SAVE10" }, backendDOMNodeId: 1 }] }
            : method === "Runtime.evaluate"
              ? { result: { type: "string", value: "UA/1" } }
              : {},
        ),
      ),
      tabUrl: vi.fn().mockResolvedValue("http://localhost:10040/checkout.html"),
      onDetach: vi.fn(),
      onEvent: vi.fn(),
    };
    const session = createDebuggerSession(api);
    const tools = toolsWithVision({ debuggerSession: session });
    // page_snapshot no longer feeds the host tracker itself; only
    // start_debugging does (panel-page-tools-debugger.ts), so the real tool
    // call is what fills the map, not a direct session.start().
    const startDebugging = tools.find((t) => t.name === "start_debugging")!;
    await startDebugging.execute({ tabId: 5 }, toolCtx());
    const pageSnapshot = tools.find((t) => t.name === "page_snapshot")!;

    const reply = await pageSnapshot.execute({ tabId: 5 }, toolCtx());
    expect(reply.isError).toBeFalsy();

    const line = pageSnapshot.phrase?.({ input: { tabId: 5 }, outcomeSummary: reply.content }, "tesagent");
    expect(line).toMatch(/of localhost:10040$/);
  });

  it("before any call the host is unknown", () => {
    const tools = toolsWithVision();
    const pageSnapshot = tools.find((t) => t.name === "page_snapshot")!;

    const line = pageSnapshot.phrase?.({ input: { tabId: 5 }, outcomeSummary: "Snapshot: 1 node." }, "tesagent");
    expect(line).toMatch(/of the page$/);
  });
});
