import { describe, it, expect, vi } from "vitest";
import type { ToolContext } from "@cuatoi/web-agent-core";
import { createPanelPageTools } from "./panel-page-tools";
import { testVfs } from "./test-vfs";
import { createDebuggerSession } from "./debugger-session";
import type { HelperWorlds, PanelPageToolsOptions } from "./types";

function toolCtx(): ToolContext {
  return { app: {}, signal: new AbortController().signal };
}

const DRAG_DATA = { items: [{ mimeType: "text/plain", data: "task-a" }], dragOperationsMask: 1 };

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

function describeReply(name: string, desc: string, extra: Record<string, unknown> = {}) {
  return { ok: true, value: { connected: true, name, desc, permission: "allow", disabled: false, ...extra } };
}

const TASK_A = describeReply("Task A", 'listitem "Task A"');
const DONE = describeReply("Done", 'list "Done"');
const SLIDER = describeReply("Volume", 'slider "Volume"');

/** A session with debugging started on tab 1. Every drag it sees is
 *  intercepted, as on an HTML5 board, unless `intercept` is false. */
async function started(intercept = true) {
  let onEvent: (tabId: number, method: string, params: unknown) => void = () => {};
  const api = {
    attach: vi.fn().mockResolvedValue(undefined),
    detach: vi.fn().mockResolvedValue(undefined),
    sendCommand: vi.fn((tabId: number, method: string, params?: Record<string, unknown>) => {
      if (intercept && method === "Input.setInterceptDrags" && params?.enabled === true) {
        onEvent(tabId, "Input.dragIntercepted", { data: DRAG_DATA });
      }
      return Promise.resolve(method === "Runtime.evaluate" ? { result: { type: "string", value: "UA/1" } } : {});
    }),
    tabUrl: vi.fn().mockResolvedValue("http://localhost:10040/pointer-actions.html"),
    onDetach: vi.fn(),
    onEvent: vi.fn((l: typeof onEvent) => { onEvent = l; }),
  };
  const session = createDebuggerSession(api);
  await session.start(1);
  api.sendCommand.mockClear();
  /** `[method, params]` of every command since the start. */
  const sent = () => api.sendCommand.mock.calls.map((c) => [c[1], c[2]] as [string, Record<string, unknown> | undefined]);
  const mouseEvents = () => sent().filter(([m]) => m === "Input.dispatchMouseEvent");
  return { api, session, sent, mouseEvents };
}

/** Like centres(), for the bottom-right corner start point. */
function corners() {
  return vi.fn<HelperWorlds["corner"]>((_tabId, ref) =>
    Promise.resolve({ ok: true as const, x: ref === "4" ? 295 : 110, y: 1195 }),
  );
}

/** Ref 4 is the source; every other ref is the drop target. */
function centres() {
  return vi.fn<HelperWorlds["centre"]>((_tabId, ref) =>
    Promise.resolve({ ok: true as const, x: ref === "4" ? 10 : 110, y: 20 }),
  );
}

function dragTool(options: Partial<PanelPageToolsOptions>) {
  return createPanelPageTools({ vfs: testVfs(), ...options }).find((t) => t.name === "page_drag")!;
}

/** The arguments of each helper call, without the tab ID. */
function helperCalls(call: ReturnType<typeof callQueue>) {
  return call.mock.calls.map((c: unknown[]) => [c[2], c[1], c[3]]);
}

async function setUp(replies: Record<string, unknown[]>, options: Partial<PanelPageToolsOptions> = {}, intercept = true) {
  const s = await started(intercept);
  const call = callQueue(replies);
  const centre = centres();
  const corner = corners();
  const tool = dragTool({
    debuggerSession: s.session,
    helper: fakeHelper({ call: call as unknown as HelperWorlds["call"], centre, corner }),
    ...options,
  });
  const run = (input: Record<string, unknown>) => tool.execute({ tabId: 1, ...input }, toolCtx());
  return { ...s, call, centre, corner, tool, run };
}

describe("page_drag", () => {
  it("is registered right after page_click and says it needs start_debugging", () => {
    const tools = createPanelPageTools({ vfs: testVfs() });
    const names = tools.map((t) => t.name);
    expect(names[names.indexOf("page_click") + 1]).toBe("page_drag");
    const description = dragTool({}).description;
    expect(description.endsWith("Needs start_debugging on the tab first.")).toBe(true);
    expect(description).not.toContain("activated");
  });

  it("checks the debugger gate first", async () => {
    const call = vi.fn();
    const tool = dragTool({ helper: fakeHelper({ call: call as unknown as HelperWorlds["call"] }) });
    expect(await tool.execute({ tabId: 1, startRef: "4", endRef: "5" }, toolCtx())).toEqual({
      content: "Debugging is not started on tab #1. Call start_debugging first.",
      isError: true,
    });
    expect(call).not.toHaveBeenCalled();
  });

  it.each([
    [{ startRef: "4" }, "page_drag needs endRef, or dx/dy."],
    [{ startRef: "4", endRef: "5", dx: 10 }, "Give endRef or dx/dy, not both."],
    [{ startRef: "f1:1", endRef: "1" }, "startRef and endRef must be in the same frame."],
    [{ startRef: "4", endRef: "4" }, "startRef and endRef are the same element."],
  ])("refuses %j before any helper call or mouse event", async (input, message) => {
    const s = await started();
    const call = vi.fn();
    const parseRef: HelperWorlds["parseRef"] = (ref) => {
      const m = /^(f\d+)?:?(\d+)$/.exec(ref)!;
      return { ok: true, frame: m[1] ?? "", backendNodeId: Number(m[2]) };
    };
    const tool = dragTool({
      debuggerSession: s.session,
      helper: fakeHelper({ parseRef, call: call as unknown as HelperWorlds["call"] }),
    });
    expect(await tool.execute({ tabId: 1, ...input }, toolCtx())).toEqual({ content: message, isError: true });
    expect(call).not.toHaveBeenCalled();
    expect(s.mouseEvents()).toEqual([]);
  });

  it("drags onto endRef with the HTML5 drag events", async () => {
    const confirmInteraction = vi.fn();
    const t = await setUp({ describe: [TASK_A, DONE] }, { confirmInteraction });
    expect(await t.run({ startRef: "4", endRef: "9" })).toEqual({
      content: 'Dragged [4] listitem "Task A" to [9] list "Done".',
    });
    expect(helperCalls(t.call)).toEqual([
      ["describe", "4", ["4"]],
      ["describe", "9", ["9"]],
      ["hitTest", "4", undefined],
      ["hitTest", "9", undefined],
    ]);
    // Source and target, then the source again, then the target with the mouse down.
    expect(t.centre.mock.calls).toEqual([[1, "4"], [1, "9"], [1, "4"], [1, "9"]]);
    expect(confirmInteraction).not.toHaveBeenCalled();
    expect(t.sent().map(([m, p]) => (typeof p?.type === "string" ? p.type : m))).toEqual([
      "mouseMoved",
      "mousePressed",
      "Input.setInterceptDrags",
      // One small move before the target is measured, then the 10 steps.
      ...Array<string>(11).fill("mouseMoved"),
      "dragEnter",
      "dragOver",
      "drop",
      "mouseReleased",
      "Input.setInterceptDrags",
      "Runtime.evaluate",
    ]);
  });

  it("drags by an offset from the start centre", async () => {
    const t = await setUp({ describe: [SLIDER] });
    expect(await t.run({ startRef: "4", dx: 120 })).toEqual({ content: 'Dragged [4] slider "Volume" by 120, 0.' });
    expect(helperCalls(t.call).map((c) => c[0])).toEqual(["describe", "hitTest"]);
    const events = t.sent().map(([, p]) => p);
    const atEnd = events.filter((p) => ["dragEnter", "dragOver", "drop", "mouseReleased"].includes(String(p?.type)));
    expect(atEnd).toHaveLength(4);
    for (const p of atEnd) expect(p).toMatchObject({ x: 130, y: 20 });
  });

  it.each([
    ["source", [describeReply("Trash", 'list "Trash"', { permission: "block", refusal: "refused [4]" })], "refused [4]"],
    ["target", [TASK_A, describeReply("Trash", 'list "Trash"', { permission: "block", refusal: "refused [7]" })], "refused [7]"],
  ])("refuses a blocked %s with no dialog", async (_which, replies, refusal) => {
    const confirmInteraction = vi.fn();
    const t = await setUp({ describe: replies }, { confirmInteraction });
    expect(await t.run({ startRef: "4", endRef: "7" })).toEqual({ content: refusal, isError: true });
    expect(confirmInteraction).not.toHaveBeenCalled();
    expect(t.mouseEvents()).toEqual([]);
  });

  it("asks once, naming both elements, and does nothing on a decline", async () => {
    const confirmInteraction = vi.fn().mockResolvedValue(false);
    const t = await setUp(
      {
        describe: [
          describeReply("Task B", 'listitem "Task B"', { permission: "ask" }),
          describeReply("Archive", 'list "Archive"', { permission: "ask", reason: "Archived tasks are hidden" }),
        ],
      },
      { confirmInteraction },
    );
    expect(await t.run({ startRef: "5", endRef: "7" })).toEqual({
      content: 'Action "drag" on [5] "Task B" was not confirmed by the user; not performed.',
    });
    expect(confirmInteraction.mock.calls).toEqual([
      [{ action: "drag", ref: "5", name: "Task B", reason: "Archived tasks are hidden", message: 'Drag "Task B" to "Archive"?' }],
    ]);
    expect(t.centre).not.toHaveBeenCalled();
    expect(t.mouseEvents()).toEqual([]);
  });

  it("asks only about the source for an offset drag", async () => {
    const confirmInteraction = vi.fn().mockResolvedValue(false);
    const t = await setUp(
      { describe: [describeReply("Volume", 'slider "Volume"', { permission: "ask", reason: "Turns the volume up" })] },
      { confirmInteraction },
    );
    expect(await t.run({ startRef: "4", dx: 120 })).toEqual({
      content: 'Action "drag" on [4] "Volume" was not confirmed by the user; not performed.',
    });
    expect(confirmInteraction.mock.calls).toEqual([
      [{ action: "drag", ref: "4", name: "Volume", reason: "Turns the volume up", message: 'Drag "Volume" by 120, 0?' }],
    ]);
  });

  it("still drags a covered start and drop, and warns", async () => {
    const covered = { ok: true, value: { covered: true, desc: 'button "Overlay"' } };
    const t = await setUp({ describe: [TASK_A, DONE], hitTest: [covered, covered] });
    expect(await t.run({ startRef: "4", endRef: "9" })).toEqual({
      content:
        'Dragged [4] listitem "Task A" to [9] list "Done". Warning: [4] was covered by button "Overlay", so the drag may have started on that element instead. Warning: [9] was covered by button "Overlay", so the drop may have landed on that element instead.',
    });
    expect(t.sent().map(([, p]) => p?.type)).toEqual(expect.arrayContaining(["mousePressed", "drop"]));
  });

  it("adds no warning when the hit test fails", async () => {
    const t = await setUp({ describe: [TASK_A, DONE], hitTest: [{ ok: false, error: "hit test failed" }] });
    expect(await t.run({ startRef: "4", endRef: "9" })).toEqual({
      content: 'Dragged [4] listitem "Task A" to [9] list "Done".',
    });
    expect(t.mouseEvents().length).toBeGreaterThan(0);
  });

  it("pauses the recording around the drag and resumes it after an error", async () => {
    const recording = { pause: vi.fn(() => Promise.resolve()), resume: vi.fn(() => Promise.resolve()) };
    const t = await setUp({ describe: [SLIDER, SLIDER] }, { recording });
    await t.run({ startRef: "4", dx: 1 });
    expect(recording.pause).toHaveBeenCalledWith(1);
    expect(recording.resume).toHaveBeenCalledWith(1);

    recording.resume.mockClear();
    t.api.sendCommand.mockImplementation((_tabId: number, method: string) =>
      method === "Input.dispatchMouseEvent" ? Promise.reject(new Error("boom")) : Promise.resolve({}),
    );
    expect(await t.run({ startRef: "4", dx: 1 })).toEqual({ content: "boom", isError: true });
    expect(recording.resume).toHaveBeenCalledWith(1);
  });

  it("drags by an offset from the bottom-right corner when startAt is bottom-right", async () => {
    const t = await setUp({ describe: [SLIDER] });
    expect(await t.run({ startRef: "4", dy: 300, startAt: "bottom-right" })).toEqual({
      content: 'Dragged [4] slider "Volume" by 0, 300 from the bottom-right corner.',
    });
    expect(t.centre).not.toHaveBeenCalled();
    expect(t.corner.mock.calls).toEqual([[1, "4"]]);
    expect(helperCalls(t.call)).toEqual([
      ["describe", "4", ["4"]],
      ["hitTest", "4", ["bottom-right"]],
    ]);
    const press = t.mouseEvents().map(([, p]) => p).find((p) => p?.type === "mousePressed");
    const release = t.mouseEvents().map(([, p]) => p).find((p) => p?.type === "mouseReleased");
    expect(press).toMatchObject({ x: 295, y: 1195 });
    expect(release).toMatchObject({ x: 295, y: 1495 });
  });

  it("drags onto endRef from the bottom-right corner and re-measures it", async () => {
    const t = await setUp({ describe: [TASK_A, DONE] });
    expect(await t.run({ startRef: "4", endRef: "9", startAt: "bottom-right" })).toEqual({
      content: 'Dragged [4] listitem "Task A" to [9] list "Done" from the bottom-right corner.',
    });
    expect(helperCalls(t.call)).toEqual([
      ["describe", "4", ["4"]],
      ["describe", "9", ["9"]],
      ["hitTest", "4", ["bottom-right"]],
      ["hitTest", "9", undefined],
    ]);
    expect(t.corner.mock.calls).toEqual([[1, "4"], [1, "4"]]);
    expect(t.centre.mock.calls).toEqual([[1, "9"], [1, "9"]]);
  });

  it("without startAt starts from centre() and never calls corner()", async () => {
    const t = await setUp({ describe: [SLIDER] });
    expect(await t.run({ startRef: "4", dx: 120 })).toEqual({ content: 'Dragged [4] slider "Volume" by 120, 0.' });
    expect(t.centre.mock.calls).toEqual([[1, "4"]]);
    expect(t.corner).not.toHaveBeenCalled();
    expect(helperCalls(t.call)).toEqual([
      ["describe", "4", ["4"]],
      ["hitTest", "4", undefined],
    ]);
  });

  it("treats an unknown startAt as center", async () => {
    const t = await setUp({ describe: [SLIDER] });
    expect(await t.run({ startRef: "4", dx: 120, startAt: "top-left" })).toEqual({
      content: 'Dragged [4] slider "Volume" by 120, 0.',
    });
    expect(t.corner).not.toHaveBeenCalled();
  });

  it("returns a corner() failure as an error, with no mouse events", async () => {
    const t = await setUp({ describe: [SLIDER] });
    t.corner.mockResolvedValueOnce({ ok: false, error: "Ref 4 is no longer on the page. Take a new snapshot." });
    expect(await t.run({ startRef: "4", dy: 300, startAt: "bottom-right" })).toEqual({
      content: "Ref 4 is no longer on the page. Take a new snapshot.",
      isError: true,
    });
    expect(t.mouseEvents()).toEqual([]);
  });

  it("summarizes both forms", () => {
    const tool = dragTool({});
    expect(tool.summarize?.({ tabId: 3, startRef: "4", endRef: "9" })).toBe("Drag [4] to [9] in tab #3");
    expect(tool.summarize?.({ tabId: 3, startRef: "4", dx: 120 })).toBe("Drag [4] by 120, 0 in tab #3");
    expect(tool.summarize?.({ tabId: 3, startRef: "4", dy: -30 })).toBe("Drag [4] by 0, -30 in tab #3");
    expect(tool.summarize?.({ tabId: 3, startRef: "4", dx: 120, startAt: "bottom-right" })).toBe(
      "Drag [4] by 120, 0 from the bottom-right corner in tab #3",
    );
    expect(tool.summarize?.({ tabId: 3, startRef: "4", endRef: "9", startAt: "bottom-right" })).toBe(
      "Drag [4] to [9] from the bottom-right corner in tab #3",
    );
  });
});
