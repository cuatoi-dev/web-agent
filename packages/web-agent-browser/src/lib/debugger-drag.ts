// The drag sequence for page_drag: mouse down, turn on drag interception,
// find the end point, move in 10 steps, then either HTML5 drag events (when Chrome reports
// Input.dragIntercepted) or a plain mouse release. Kept out of
// debugger-session.ts, which is at its 500-line eslint cap.
import type { DebuggerSession } from "./debugger-tools.types";

const STEPS = 10;
const WAIT_INTERCEPT_MS = 250;
const NUDGE_PX = 8;

export async function realDrag(
  session: DebuggerSession,
  tabId: number,
  from: { x: number; y: number },
  // A function is called after the mouse is down, so it can scroll the drop
  // target into view without moving the press off the source.
  to: { x: number; y: number } | (() => Promise<{ x: number; y: number }>),
): Promise<void> {
  let end = from;
  let intercepted: Record<string, unknown> | null = null;
  let resolveIntercept: () => void = () => {};
  const interceptedPromise = new Promise<void>((resolve) => { resolveIntercept = resolve; });
  const unsubscribe = session.onDragIntercepted(tabId, (data) => {
    intercepted = data;
    resolveIntercept();
  });
  let dropped = false;
  try {
    await session.send(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y: from.y });
    await session.send(tabId, "Input.dispatchMouseEvent", {
      type: "mousePressed", x: from.x, y: from.y, button: "left", clickCount: 1, buttons: 1,
    });
    await session.send(tabId, "Input.setInterceptDrags", { enabled: true });
    if (typeof to === "function") {
      // Chrome starts no drag if the page scrolls between the press and the
      // first move, so move a little before looking for the end point.
      await session.send(tabId, "Input.dispatchMouseEvent", {
        type: "mouseMoved", x: from.x + NUDGE_PX, y: from.y, button: "left", buttons: 1,
      });
      end = await to();
    } else {
      end = to;
    }
    for (let i = 1; i <= STEPS; i++) {
      const x = from.x + ((end.x - from.x) * i) / STEPS;
      const y = from.y + ((end.y - from.y) * i) / STEPS;
      await session.send(tabId, "Input.dispatchMouseEvent", {
        type: "mouseMoved", x, y, button: "left", buttons: 1,
      });
    }
    let timer: ReturnType<typeof setTimeout> | undefined = undefined;
    await Promise.race([
      interceptedPromise,
      new Promise<void>((resolve) => { timer = setTimeout(resolve, WAIT_INTERCEPT_MS); }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    if (intercepted !== null) {
      for (const type of ["dragEnter", "dragOver", "drop"] as const) {
        await session.send(tabId, "Input.dispatchDragEvent", { type, x: end.x, y: end.y, data: intercepted });
      }
      dropped = true;
    }
    await session.send(tabId, "Input.dispatchMouseEvent", {
      type: "mouseReleased", x: end.x, y: end.y, button: "left", clickCount: 1,
    });
  } catch (err) {
    if (intercepted !== null && !dropped) {
      await session
        .send(tabId, "Input.dispatchDragEvent", { type: "dragCancel", x: end.x, y: end.y, data: intercepted })
        .catch(() => {});
    }
    throw err;
  } finally {
    await session.send(tabId, "Input.setInterceptDrags", { enabled: false }).catch(() => {});
    unsubscribe();
  }
  await session
    .send(tabId, "Runtime.evaluate", {
      expression: "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))",
      awaitPromise: true,
    })
    .catch(() => {});
}
