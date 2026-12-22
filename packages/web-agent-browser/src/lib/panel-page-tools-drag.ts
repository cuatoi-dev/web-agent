// page_drag: drag an element onto another element (endRef) or by an offset
// (dx/dy). Kept in its own file so panel-page-tools-act-by-ref.ts stays
// under the 500-line eslint cap.
import { z } from "zod";
import type { CustomToolDef } from "@cuatoi/web-agent-core";
import { realDrag } from "./debugger-drag";
import { STALE_REF } from "./debugger-helper-world";
import type { HelperDescribe, HitTestResult } from "./helper-api";
import type { DebuggerSession } from "./debugger-tools.types";
import type { HelperWorlds } from "./debugger-helper-world.types";
import type { PanelPageToolsOptions } from "./types";

export function createPageDragTool(
  options: PanelPageToolsOptions,
  session: DebuggerSession,
  helper: HelperWorlds,
  commandFailure: (tabId: number, err: unknown) => string,
): CustomToolDef {
  return {
    name: "page_drag",
    description:
      "Drag an element in a browser tab by its ref from page_snapshot, either onto another element (endRef) or by an offset in CSS pixels (dx/dy). Works for HTML drag-and-drop and for mouse drags such as sliders and sortable lists. startAt: \"bottom-right\" with dx/dy resizes an element marked (resizable) in page_snapshot. Call read_tabs first and pass the tab ID it reports. An element with an \"ask\" interaction policy shows the user a confirm dialog first; an element with a \"block\" policy refuses. Needs start_debugging on the tab first.",
    inputSchema: z.object({
      tabId: z.number().describe("The ID of the tab. Call read_tabs first and pass the ID it reports."),
      startRef: z.string().describe("A ref from page_snapshot: the element to drag."),
      endRef: z
        .string()
        .optional()
        .describe("A ref from page_snapshot: drop on the centre of this element. Give endRef, or dx/dy."),
      dx: z
        .number()
        .optional()
        .describe("Move this many CSS pixels right (negative: left) from the start point (see startAt). Give endRef, or dx/dy."),
      dy: z
        .number()
        .optional()
        .describe("Move this many CSS pixels down (negative: up) from the start point (see startAt)."),
      startAt: z
        .enum(["center", "bottom-right"])
        .optional()
        .describe('Where the drag starts on startRef. "bottom-right" presses the bottom-right resize grip of an element with CSS resize, which page_snapshot marks (resizable). Absent means "center".'),
    }),
    summarize: (input) => {
      const tabIdText =
        typeof input.tabId === "number" || typeof input.tabId === "string" ? String(input.tabId) : "(none)";
      const startRef = typeof input.startRef === "string" ? input.startRef : "";
      const suffix = input.startAt === "bottom-right" ? " from the bottom-right corner" : "";
      if (typeof input.endRef === "string" && input.endRef !== "") {
        return `Drag [${startRef}] to [${input.endRef}]${suffix} in tab #${tabIdText}`;
      }
      const dx = typeof input.dx === "number" ? input.dx : 0;
      const dy = typeof input.dy === "number" ? input.dy : 0;
      return `Drag [${startRef}] by ${dx}, ${dy}${suffix} in tab #${tabIdText}`;
    },
    execute: async (input) => {
      const tabId = Number(input.tabId);
      const startRef = typeof input.startRef === "string" ? input.startRef : "";
      const endRef = typeof input.endRef === "string" && input.endRef !== "" ? input.endRef : undefined;
      const dx = typeof input.dx === "number" ? input.dx : undefined;
      const dy = typeof input.dy === "number" ? input.dy : undefined;
      const hasOffset = dx !== undefined || dy !== undefined;
      const startAt = input.startAt === "bottom-right" ? "bottom-right" : "center";
      const startPoint = (ref: string) =>
        startAt === "bottom-right" ? helper.corner(tabId, ref) : helper.centre(tabId, ref);

      const gate = session.gate(tabId);
      if (!gate.ok) return { content: gate.error, isError: true };

      if (!endRef && !hasOffset) return { content: "page_drag needs endRef, or dx/dy.", isError: true };
      if (endRef && hasOffset) return { content: "Give endRef or dx/dy, not both.", isError: true };

      if (endRef) {
        const ps = helper.parseRef(startRef);
        if (!ps.ok) return { content: ps.error, isError: true };
        const pe = helper.parseRef(endRef);
        if (!pe.ok) return { content: pe.error, isError: true };
        if (ps.frame !== pe.frame) {
          return { content: "startRef and endRef must be in the same frame.", isError: true };
        }
        if (startRef === endRef) {
          return { content: "startRef and endRef are the same element.", isError: true };
        }
      }

      const ds = await helper.call<HelperDescribe>(tabId, startRef, "describe", [startRef]);
      if (!ds.ok) return { content: ds.error, isError: true };
      if (!ds.value.connected) return { content: STALE_REF(startRef), isError: true };
      if (ds.value.refusal !== undefined) return { content: ds.value.refusal, isError: true };

      let dt: HelperDescribe | undefined;
      if (endRef) {
        const de = await helper.call<HelperDescribe>(tabId, endRef, "describe", [endRef]);
        if (!de.ok) return { content: de.error, isError: true };
        if (!de.value.connected) return { content: STALE_REF(endRef), isError: true };
        if (de.value.refusal !== undefined) return { content: de.value.refusal, isError: true };
        dt = de.value;
      }

      if (options.confirmInteraction && (ds.value.permission === "ask" || dt?.permission === "ask")) {
        const useDx = dx ?? 0;
        const useDy = dy ?? 0;
        const ok = await options.confirmInteraction({
          action: "drag",
          ref: startRef,
          name: ds.value.name,
          reason: ds.value.reason ?? dt?.reason,
          message: endRef
            ? `Drag "${ds.value.name}" to "${dt?.name ?? ""}"?`
            : `Drag "${ds.value.name}" by ${useDx}, ${useDy}?`,
        });
        if (!ok) {
          return {
            content: `Action "drag" on [${startRef}]${ds.value.name ? ` "${ds.value.name}"` : ""} was not confirmed by the user; not performed.`,
          };
        }
      }

      // centre()/corner() scrolls the start point into view, so each hit test
      // runs right after its own startPoint(), while that point is on screen.
      const first = await startPoint(startRef);
      if (!first.ok) return { content: first.error, isError: true };
      // A failed hit test never blocks the drag; it only omits the warning.
      const hs = await helper.call<HitTestResult>(
        tabId,
        startRef,
        "hitTest",
        startAt === "bottom-right" ? ["bottom-right"] : undefined,
      );

      let target: { x: number; y: number } | undefined;
      let ht: Awaited<ReturnType<typeof helper.call<HitTestResult>>> | undefined;
      if (endRef) {
        const c = await helper.centre(tabId, endRef);
        if (!c.ok) return { content: c.error, isError: true };
        target = { x: c.x, y: c.y };
        ht = await helper.call<HitTestResult>(tabId, endRef, "hitTest");
      }

      // Measuring endRef can scroll the source away, so measure it again.
      const again = endRef ? await startPoint(startRef) : first;
      if (!again.ok) return { content: again.error, isError: true };
      const from = { x: again.x, y: again.y };
      const to =
        endRef && target
          ? async () => {
              const c = await helper.centre(tabId, endRef);
              return c.ok ? { x: c.x, y: c.y } : target;
            }
          : { x: from.x + (dx ?? 0), y: from.y + (dy ?? 0) };

      await options.recording?.pause(tabId);
      try {
        await realDrag(session, tabId, from, to);
      } catch (err) {
        return { content: commandFailure(tabId, err), isError: true };
      } finally {
        await options.recording?.resume(tabId);
      }

      const suffix = startAt === "bottom-right" ? " from the bottom-right corner" : "";
      let text = endRef
        ? `Dragged [${startRef}] ${ds.value.desc} to [${endRef}] ${dt?.desc ?? ""}${suffix}.`
        : `Dragged [${startRef}] ${ds.value.desc} by ${dx ?? 0}, ${dy ?? 0}${suffix}.`;
      if (hs.ok && hs.value.covered) {
        text += ` Warning: [${startRef}] was covered by ${hs.value.desc}, so the drag may have started on that element instead.`;
      }
      if (ht?.ok && ht.value.covered) {
        text += ` Warning: [${endRef}] was covered by ${ht.value.desc}, so the drop may have landed on that element instead.`;
      }
      return { content: text };
    },
  };
}
