// Mock-tier proof for idea 141 task 002: page_drag tool.
import { test, expect, getTabId, extensionWorker, openOptions } from "./extension.fixture";
import type { BrowserContext, Page, Worker } from "@playwright/test";

const ORIGIN = "http://localhost:10040";
const FIXTURE_URL = `${ORIGIN}/pointer-actions.html`;

async function getWorker(context: BrowserContext): Promise<Worker> {
  return extensionWorker(context);
}

async function chooseAgent(page: Page, id: string): Promise<void> {
  await page.locator("#agent-combo").click();
  await expect(page.locator("#agent-list")).toBeVisible();
  await page.locator(`#agent-option-${id}`).click();
}

async function sendMessage(page: Page, text: string): Promise<void> {
  const inputArea = page.locator("agent-chat-panel:not([hidden]) #input");
  await inputArea.click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

interface PlannedCall {
  name: string;
  input: Record<string, unknown>;
}

type ToolResult = { tool: string; text: string; isError: boolean };

async function openPanel(context: BrowserContext, extensionId: string, tabId: number, plan: PlannedCall[]): Promise<Page> {
  const panelPage = await context.newPage();
  await panelPage.addInitScript((id: number) => {
    window.__WA_MOCK_SCRIPT__ = (opts) => {
      const lastMsg = opts.messages[opts.messages.length - 1];
      const lastText = typeof lastMsg?.content === "string" ? lastMsg.content : "";
      if (lastText.includes("Summarize the following conversation as a short UI title")) {
        return { text: "Drag" };
      }
      const queue = window.__PLAN__ ?? [];
      const results = window.__TOOL_RESULTS__ ?? [];
      const seen = window.__SEEN_TOOL_IDS__ ?? new Set();
      for (const msg of opts.messages) {
        if (!Array.isArray(msg?.content)) continue;
        for (const part of msg.content) {
          if (part && typeof part === "object" && part.type === "tool-result" && !seen.has(part.toolCallId)) {
            seen.add(part.toolCallId);
            const output = part.output;
            const text =
              typeof output === "string"
                ? output
                : typeof output === "object" && output !== null && typeof output.content === "string"
                  ? output.content
                  : JSON.stringify(output);
            results.push({ tool: part.toolName, text, isError: !!part.isError });
          }
        }
      }
      window.__SEEN_TOOL_IDS__ = seen;
      window.__TOOL_RESULTS__ = results;
      function refFor(label: string): string {
        const snap = [...results].reverse().find((r) => r.tool === "page_snapshot");
        const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // A label with a quote is `role "name"`. A list item has no name of its own
        // in the snapshot: its text is the StaticText line under it.
        const line = label.includes('"') ? escaped : `"${escaped}"`;
        const m =
          snap?.text.match(new RegExp(`${line}[^\\n]*\\[ref=(\\d+)\\]`)) ??
          snap?.text.match(new RegExp(`listitem [^\\n]*\\[ref=(\\d+)\\]\\n *- StaticText ${line}`));
        return m ? m[1] : "missing";
      }
      function resolveRefs(input: Record<string, unknown>): Record<string, unknown> {
        const out: Record<string, unknown> = { ...input };
        for (const key of ["ref", "startRef", "endRef"]) {
          const v = out[key];
          if (typeof v === "string" && v.startsWith("@")) out[key] = refFor(v.slice(1));
        }
        return out;
      }
      if (results.length < queue.length) {
        const next = queue[results.length];
        return {
          toolCalls: [{ id: `tc_${results.length}`, name: next.name, input: { tabId: id, ...resolveRefs(next.input) } }],
        };
      }
      return { text: results.map((r) => r.text).join("\n") };
    };
  }, tabId);
  panelPage.on("console", (m) => console.log("PANEL LOG:", m.text()));
  panelPage.on("pageerror", (err) => console.error("PANEL ERROR:", err));
  await panelPage.setViewportSize({ width: 400, height: 700 });
  await panelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(panelPage.locator("#agent-row")).toBeVisible();
  await chooseAgent(panelPage, "tesagent");
  await panelPage.evaluate((p: PlannedCall[]) => {
    window.__PLAN__ = p;
    window.__TOOL_RESULTS__ = [];
    window.__SEEN_TOOL_IDS__ = new Set();
  }, plan);
  return panelPage;
}

async function runPlan(panelPage: Page, prompt: string, count: number): Promise<ToolResult[]> {
  await sendMessage(panelPage, prompt);
  await panelPage.waitForFunction((n: number) => (window.__TOOL_RESULTS__?.length ?? 0) >= n, count, { timeout: 30_000 });
  return panelPage.evaluate(() => window.__TOOL_RESULTS__ ?? []);
}

async function appendPlan(panelPage: Page, extra: PlannedCall[], prompt: string, count: number): Promise<ToolResult[]> {
  await panelPage.evaluate((p: PlannedCall[]) => {
    window.__PLAN__ = [...(window.__PLAN__ ?? []), ...p];
  }, extra);
  return runPlan(panelPage, prompt, count);
}

function confirmScrim(panelPage: Page) {
  return panelPage.locator("agent-chat-panel:not([hidden]) .wa-confirm-scrim");
}

async function allow(panelPage: Page): Promise<void> {
  const scrim = confirmScrim(panelPage);
  await expect(scrim).toBeVisible({ timeout: 15_000 });
  await scrim.locator("button:has-text('Allow'), md-filled-button:has-text('Allow')").first().click();
  await expect(scrim).toHaveCount(0, { timeout: 5000 });
}

async function reject(panelPage: Page): Promise<void> {
  const scrim = confirmScrim(panelPage);
  await expect(scrim).toBeVisible({ timeout: 15_000 });
  await scrim.locator("button:has-text('Reject'), md-outlined-button:has-text('Reject')").first().click();
  await expect(scrim).toHaveCount(0, { timeout: 5000 });
}

const PHRASE = "agent-chat-panel:not([hidden]) .tool-step-phrase";

const SETUP: PlannedCall[] = [
  { name: "start_debugging", input: {} },
  { name: "page_snapshot", input: {} },
];

const pageDrag = (input: Record<string, unknown>): PlannedCall => ({ name: "page_drag", input });

async function openFixture(context: BrowserContext, extensionId: string, plan: PlannedCall[]) {
  const worker = await getWorker(context);
  const sitePage = await context.newPage();
  await sitePage.goto(FIXTURE_URL);
  const tabId = await getTabId(worker, FIXTURE_URL);
  const panelPage = await openPanel(context, extensionId, tabId, plan);
  return { sitePage, panelPage };
}

async function expectUntouched(sitePage: Page): Promise<void> {
  await expect(sitePage.locator("#board-status")).toHaveText("drops: 0");
  await expect(sitePage.locator("#volume-status")).toHaveText("Volume: 20");
}

test.describe("pointer actions mock e2e — page_drag", () => {
  test("drags Task A onto the Done list with HTML5 drag events", async ({ context, extensionId }) => {
    const { sitePage, panelPage } = await openFixture(context, extensionId, [
      ...SETUP,
      pageDrag({ startRef: "@Task A", endRef: "@Done" }),
    ]);
    const results = await runPlan(panelPage, "Drag Task A to Done.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Dragged \[\d+\] listitem "Task A" to \[\d+\] list "Done"\.$/);
    await expect(sitePage.locator("#list-done #task-a")).toHaveCount(1);
    await expect(sitePage.locator("#board-status")).toHaveText("drops: 1");
    await expect(panelPage.locator(PHRASE).filter({ hasText: 'Tesagent dragged the listitem "Task A" to the list "Done"' })).toBeVisible();

    await context.close();
  });

  test("drags onto a target that is off screen", async ({ context, extensionId }) => {
    const { sitePage, panelPage } = await openFixture(context, extensionId, [
      ...SETUP,
      pageDrag({ startRef: "@Task A", endRef: "@Done" }),
    ]);
    // Push the Done list far below the fold, so reaching it scrolls Task A away.
    await sitePage.evaluate(() => {
      const done = document.getElementById("list-done")!;
      done.style.marginTop = "3000px";
      document.body.appendChild(done);
    });
    const results = await runPlan(panelPage, "Drag Task A to Done.", 3);

    expect(results[2].text).toMatch(/^Dragged \[\d+\] listitem "Task A" to \[\d+\] list "Done"\.$/);
    await expect(sitePage.locator("#list-done #task-a")).toHaveCount(1);
    await expect(sitePage.locator("#board-status")).toHaveText("drops: 1");

    await context.close();
  });

  test("drags the Volume knob by an offset", async ({ context, extensionId }) => {
    const { sitePage, panelPage } = await openFixture(context, extensionId, [
      ...SETUP,
      pageDrag({ startRef: '@slider "Volume"', dx: 120 }),
    ]);
    const results = await runPlan(panelPage, "Drag the volume knob 120 pixels right.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Dragged \[\d+\] slider "Volume" by 120, 0\.$/);
    await expect(sitePage.locator("#volume-status")).toHaveText("Volume: 80");
    await expect(sitePage.locator("#volume-knob")).toHaveAttribute("aria-valuenow", "80");
    await expect(panelPage.locator(PHRASE).filter({ hasText: 'Tesagent dragged the slider "Volume"' })).toBeVisible();

    await context.close();
  });

  test("refuses bad input without dragging", async ({ context, extensionId }) => {
    const { sitePage, panelPage } = await openFixture(context, extensionId, [
      ...SETUP,
      pageDrag({ startRef: "@Task A" }),
      pageDrag({ startRef: "@Task A", endRef: "@Done", dx: 10 }),
      pageDrag({ startRef: "f1:1", endRef: "1" }),
      pageDrag({ startRef: "4", endRef: "4" }),
    ]);
    const results = await runPlan(panelPage, "Try the refused drag inputs.", 6);

    expect(results.slice(2)).toEqual(
      [
        "page_drag needs endRef, or dx/dy.",
        "Give endRef or dx/dy, not both.",
        "startRef and endRef must be in the same frame.",
        "startRef and endRef are the same element.",
      ].map((text) => ({ tool: "page_drag", text, isError: true })),
    );
    await expectUntouched(sitePage);

    await context.close();
  });

  test("asks before a drag onto Archive: Cancel keeps the board, Allow moves the item", async ({ context, extensionId }) => {
    const call = pageDrag({ startRef: "@Task B", endRef: "@Archive" });
    const { sitePage, panelPage } = await openFixture(context, extensionId, [...SETUP, call]);
    await sendMessage(panelPage, "Drag Task B to Archive.");

    const scrim = confirmScrim(panelPage);
    await expect(scrim).toBeVisible({ timeout: 15_000 });
    await expect(scrim).toContainText('Drag "Task B" to "Archive"?');
    await expect(scrim).toContainText("Archived tasks are hidden");
    await reject(panelPage);

    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 3, undefined, { timeout: 30_000 });
    const declined: ToolResult[] = await panelPage.evaluate(() => window.__TOOL_RESULTS__ ?? []);
    expect(declined[2].isError).toBe(false);
    expect(declined[2].text).toContain('Action "drag" on [');
    expect(declined[2].text).toContain("was not confirmed by the user; not performed.");
    await expect(sitePage.locator("#list-todo #task-b")).toHaveCount(1);
    await expect(sitePage.locator("#board-status")).toHaveText("drops: 0");
    await expect(panelPage.locator(PHRASE).filter({ hasText: 'Tesagent didn\'t drag "Task B" — you declined' })).toBeVisible();

    await panelPage.evaluate((p: PlannedCall[]) => {
      window.__PLAN__ = [...(window.__PLAN__ ?? []), ...p];
    }, [call]);
    await sendMessage(panelPage, "Drag Task B to Archive again.");
    await allow(panelPage);
    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 4, undefined, { timeout: 30_000 });
    const allowed: ToolResult[] = await panelPage.evaluate(() => window.__TOOL_RESULTS__ ?? []);
    expect(allowed[3].text).toMatch(/^Dragged \[\d+\] listitem "Task B" to \[\d+\] list "Archive"\.$/);
    await expect(sitePage.locator("#list-archive #task-b")).toHaveCount(1);
    await expect(sitePage.locator("#board-status")).toHaveText("drops: 1");

    await context.close();
  });

  test("refuses a drag onto Trash with no dialog", async ({ context, extensionId }) => {
    const { sitePage, panelPage } = await openFixture(context, extensionId, [
      ...SETUP,
      pageDrag({ startRef: "@Task B", endRef: "@Trash" }),
    ]);
    const results = await runPlan(panelPage, "Drag Task B to Trash.", 3);

    expect(results[2].isError).toBe(true);
    expect(results[2].text).toMatch(
      /^Blocked by interaction policy \("block"\): not allowed to operate \[\d+\] "Trash"; ask the user to do it themselves\.$/,
    );
    await expect(confirmScrim(panelPage)).toHaveCount(0);
    await expect(sitePage.locator("#list-todo #task-b")).toHaveCount(1);
    await expect(sitePage.locator("#board-status")).toHaveText("drops: 0");

    await context.close();
  });

  test("warns when the start point is covered", async ({ context, extensionId }) => {
    const { panelPage } = await openFixture(context, extensionId, [...SETUP, pageDrag({ startRef: "@Padded", dx: 10 })]);
    const results = await runPlan(panelPage, "Drag Padded 10 pixels right.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(
      /^Dragged \[\d+\] button "Padded" by 10, 0\. Warning: \[\d+\] was covered by button "Overlay", so the drag may have started on that element instead\.$/,
    );
    await expect(
      panelPage.locator(PHRASE).filter({ hasText: 'Tesagent dragged the button "Padded", but the button "Overlay" was on top' }),
    ).toBeVisible();

    await context.close();
  });

  test("warns when the drop point is covered", async ({ context, extensionId }) => {
    const { panelPage } = await openFixture(context, extensionId, [...SETUP, pageDrag({ startRef: "@Task A", endRef: "@Padded" })]);
    const results = await runPlan(panelPage, "Drag Task A onto Padded.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(
      /^Dragged \[\d+\] listitem "Task A" to \[\d+\] button "Padded"\. Warning: \[\d+\] was covered by button "Overlay", so the drop may have landed on that element instead\.$/,
    );
    await expect(
      panelPage
        .locator(PHRASE)
        .filter({ hasText: 'Tesagent dragged the listitem "Task A" to the button "Padded", but the button "Overlay" was on top' }),
    ).toBeVisible();

    await context.close();
  });

  test("a drag starting on a closed-root slotted button has no warning", async ({ context, extensionId }) => {
    const { panelPage } = await openFixture(context, extensionId, [
      ...SETUP,
      pageDrag({ startRef: "@Closed Span", dx: 10 }),
    ]);
    const results = await runPlan(panelPage, "Drag Closed Span 10 pixels right.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Dragged \[\d+\] button "Closed Span" by 10, 0\.$/);
    expect(results[2].text).not.toContain("Warning:");
    const phrases = await panelPage.locator(PHRASE).allTextContents();
    expect(phrases).toContain('Tesagent dragged the button "Closed Span"');
    await expect(panelPage.locator(PHRASE).filter({ hasText: "was on top" })).toHaveCount(0);

    await context.close();
  });

  test("a drag while a recording runs records no step", async ({ context, extensionId }) => {
    const { sitePage, panelPage } = await openFixture(context, extensionId, [
      { name: "start_debugging", input: {} },
      { name: "start_recording", input: {} },
    ]);
    await sendMessage(panelPage, "Start debugging and record my actions.");
    await allow(panelPage);
    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 2, undefined, { timeout: 30_000 });

    await appendPlan(
      panelPage,
      [{ name: "page_snapshot", input: {} }, pageDrag({ startRef: "@Task A", endRef: "@Done" })],
      "Snapshot and drag Task A to Done.",
      4,
    );
    await expect(sitePage.locator("#list-done #task-a")).toHaveCount(1);
    await expect(sitePage.locator("#board-status")).toHaveText("drops: 1");

    // The user clicks Alice once while recording runs.
    await sitePage.locator("#cell-alice").click();
    await sitePage.waitForTimeout(500);

    const stopped = await appendPlan(panelPage, [{ name: "stop_recording", input: {} }], "Stop recording.", 5);
    const stopText = stopped[4].text;
    expect(stopText.split("\n")[0]).toBe("Recorded 1 step on localhost:10040:");
    expect(stopText).not.toMatch(/drag|Task A/i);

    await context.close();
  });

  test("drags after debugging stops, the page reloads and debugging starts again", async ({ context, extensionId }) => {
    const drag = pageDrag({ startRef: "@Task A", endRef: "@Done" });
    const { sitePage, panelPage } = await openFixture(context, extensionId, [
      ...SETUP,
      drag,
      { name: "stop_debugging", input: {} },
    ]);
    await runPlan(panelPage, "Drag Task A to Done, then stop debugging.", 4);
    await sitePage.reload();

    const results = await appendPlan(panelPage, [...SETUP, drag], "Do the same drag again.", 7);

    expect(results[6].text).toMatch(/^Dragged \[\d+\] listitem "Task A" to \[\d+\] list "Done"\.$/);
    await expect(sitePage.locator("#board-status")).toHaveText("drops: 1");

    await context.close();
  });

  test("resizes the tall resizable box from its bottom-right corner", async ({ context, extensionId }) => {
    const { sitePage, panelPage } = await openFixture(context, extensionId, [...SETUP]);
    const setup = await runPlan(panelPage, "Start debugging and take a snapshot.", 2);
    const m = /- generic \(resizable\) \[ref=(\d+)\]\n *- StaticText "Tall box"/.exec(setup[1].text);
    expect(m).not.toBeNull();
    const ref = m![1];
    const height = () =>
      sitePage.evaluate(() => document.getElementById("tall-box")!.getBoundingClientRect().height);
    const before = await height();

    const results = await appendPlan(
      panelPage,
      [pageDrag({ startRef: ref, dy: 300, startAt: "bottom-right" })],
      "Make the tall box 300 pixels taller.",
      3,
    );
    expect(results[2].isError).toBe(false);
    expect(results[2].text).toBe(`Dragged [${ref}] div "Tall box" by 0, 300 from the bottom-right corner.`);
    expect(await height()).toBeGreaterThan(before);

    await context.close();
  });

  test("page_drag is in the agent editor's Tools picker", async ({ context, extensionId }) => {
    const page = await context.newPage();
    await openOptions(page, extensionId);
    await page.locator("#tab-btn-agents").click();
    await page.locator('#agent-cards .card[data-agent-id="tesagent"] .card-edit-btn').click();
    await page.locator("#edit-tesagent-tools-box").click();
    await expect(page.locator("#edit-tesagent-tools-list")).toBeVisible();
    await page.locator("#edit-tesagent-tools-filter").fill("page_drag");
    await expect(page.locator('#edit-tesagent-tools-list [role="option"][data-name="page_drag"]')).toBeVisible();

    await context.close();
  });
});
