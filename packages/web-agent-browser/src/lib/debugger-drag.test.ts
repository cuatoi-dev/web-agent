import { describe, it, expect, vi } from "vitest";
import { realDrag } from "./debugger-drag";
import type { DebuggerSession } from "./debugger-tools.types";

const DRAG_DATA = { items: [{ mimeType: "text/plain", data: "task-a" }], dragOperationsMask: 1 };
const FROM = { x: 10, y: 20 };
const TO = { x: 110, y: 20 };
const SETTLE = "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))";

type Params = Record<string, unknown> | undefined;

/** `intercept` mimics a page that starts an HTML5 drag; `failOn` rejects one command. */
function fakeDragSession(opts: { intercept?: boolean; failOn?: (method: string, params: Params) => string | undefined } = {}) {
  const calls: [number, string, Params][] = [];
  let listener: ((data: Record<string, unknown>) => void) | undefined;
  const unsubscribe = vi.fn();
  const send = vi.fn((tabId: number, method: string, params?: Record<string, unknown>) => {
    calls.push([tabId, method, params]);
    if (opts.intercept && method === "Input.setInterceptDrags" && params?.enabled === true) listener?.(DRAG_DATA);
    const failure = opts.failOn?.(method, params);
    return failure === undefined ? Promise.resolve({}) : Promise.reject(new Error(failure));
  });
  const onDragIntercepted = vi.fn((_tabId: number, l: (data: Record<string, unknown>) => void) => {
    listener = l;
    return unsubscribe;
  });
  const session = { send, onDragIntercepted } as unknown as DebuggerSession;
  return { session, calls, unsubscribe, onDragIntercepted };
}

const mouse = (params: Record<string, unknown>): [number, string, Params] => [1, "Input.dispatchMouseEvent", params];
const drag = (type: string): [number, string, Params] => [1, "Input.dispatchDragEvent", { type, x: 110, y: 20, data: DRAG_DATA }];
const released = mouse({ type: "mouseReleased", x: 110, y: 20, button: "left", clickCount: 1 });
const interceptOff: [number, string, Params] = [1, "Input.setInterceptDrags", { enabled: false }];
const settle: [number, string, Params] = [1, "Runtime.evaluate", { expression: SETTLE, awaitPromise: true }];
const start: [number, string, Params][] = [
  mouse({ type: "mouseMoved", x: 10, y: 20 }),
  mouse({ type: "mousePressed", x: 10, y: 20, button: "left", clickCount: 1, buttons: 1 }),
  [1, "Input.setInterceptDrags", { enabled: true }],
  ...Array.from({ length: 10 }, (_, i) => mouse({ type: "mouseMoved", x: 10 + 10 * (i + 1), y: 20, button: "left", buttons: 1 })),
];

describe("realDrag", () => {
  it("sends the HTML5 drag events in order when the drag is intercepted", async () => {
    const { session, calls, unsubscribe, onDragIntercepted } = fakeDragSession({ intercept: true });
    await realDrag(session, 1, FROM, TO);
    expect(calls).toEqual([...start, drag("dragEnter"), drag("dragOver"), drag("drop"), released, interceptOff, settle]);
    expect(onDragIntercepted).toHaveBeenCalledWith(1, expect.any(Function));
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("releases the mouse at the end point when nothing is intercepted", async () => {
    const { session, calls, unsubscribe } = fakeDragSession();
    await realDrag(session, 1, FROM, TO);
    expect(calls).toEqual([...start, released, interceptOff, settle]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("moves a little, then asks for the end point, when given a function", async () => {
    const { session, calls } = fakeDragSession();
    let sentBefore: string[] = [];
    await realDrag(session, 1, FROM, () => {
      sentBefore = calls.map(([, m]) => m);
      return Promise.resolve(TO);
    });
    expect(sentBefore).toEqual([
      "Input.dispatchMouseEvent",
      "Input.dispatchMouseEvent",
      "Input.setInterceptDrags",
      "Input.dispatchMouseEvent",
    ]);
    const nudge = mouse({ type: "mouseMoved", x: 18, y: 20, button: "left", buttons: 1 });
    expect(calls).toEqual([...start.slice(0, 3), nudge, ...start.slice(3), released, interceptOff, settle]);
  });

  it("cancels the drag when a command fails after interception", async () => {
    const { session, calls, unsubscribe } = fakeDragSession({
      intercept: true,
      failOn: (_m, p) => (p?.type === "dragEnter" ? "boom" : undefined),
    });
    await expect(realDrag(session, 1, FROM, TO)).rejects.toThrow("boom");
    expect(calls).toEqual([...start, drag("dragEnter"), drag("dragCancel"), interceptOff]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("sends no dragCancel when a command fails before interception", async () => {
    const { session, calls, unsubscribe } = fakeDragSession({
      failOn: (m) => (m === "Input.dispatchMouseEvent" ? "early" : undefined),
    });
    await expect(realDrag(session, 1, FROM, TO)).rejects.toThrow("early");
    expect(calls.some(([, m]) => m === "Input.dispatchDragEvent")).toBe(false);
    expect(calls).toContainEqual(interceptOff);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
