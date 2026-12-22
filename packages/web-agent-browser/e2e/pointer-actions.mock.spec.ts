// Mock-tier proof for idea 141 task 001: page_click double-click and right-click.
import { test, expect, getTabId, extensionWorker } from "./extension.fixture";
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
        return { text: "Pointer actions" };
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
        const m = snap?.text.match(new RegExp(`"${escaped}"[^\\n]*\\[ref=(\\d+)\\]`));
        return m ? m[1] : "missing";
      }
      function resolveRefs(input: Record<string, unknown>): Record<string, unknown> {
        const out: Record<string, unknown> = { ...input };
        if (typeof out.ref === "string" && out.ref.startsWith("@")) out.ref = refFor(out.ref.slice(1));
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

test.describe("pointer actions mock e2e — page_click double-click and right-click", () => {
  test("single-click regression on Alice", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Alice" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Start debugging, snapshot, then click Alice once.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Clicked \[\d+\] cell "Alice"\.$/);
    expect(await sitePage.locator("#alice-status").textContent()).toBe("click: 1 · dblclick: 0");
    const phrases = await panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").allTextContents();
    expect(phrases).toContain('Tesagent clicked the cell "Alice"');

    await context.close();
  });

  test("double-click on Alice and right-click on Invoice 42 with side panel phrases", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Alice", doubleClick: true } },
      { name: "page_click", input: { ref: "@Invoice 42", button: "right" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Double-click Alice and right-click Invoice 42.", 4);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Double-clicked \[\d+\] cell "Alice"\.$/);
    expect(await sitePage.locator("#alice-status").textContent()).toBe("click: 2 · dblclick: 1");

    expect(results[3].isError).toBe(false);
    expect(results[3].text).toMatch(/^Right-clicked \[/);
    expect(results[3].text).toContain('"Invoice 42"');
    expect(await sitePage.locator("#invoice-status").textContent()).toBe("contextmenu: 1");
    await expect(sitePage.locator("#context-menu")).toBeVisible();
    await expect(sitePage.locator("#context-menu #menu-open")).toHaveText("Open");
    await expect(sitePage.locator("#context-menu #menu-delete")).toHaveText("Delete");

    const phrases = await panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").allTextContents();
    expect(phrases).toContain('Tesagent double-clicked the cell "Alice"');
    expect(phrases.some((l) => l.startsWith("Tesagent right-clicked the ") && l.includes('"Invoice 42"'))).toBe(true);

    await context.close();
  });

  test("a click on a covered target names the covering element", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const snap = await runPlan(panelPage, "Start debugging and snapshot.", 2);

    // Target the CELL, not the row: the menu opens at the click point and only
    // the cell's centre lies under the Bob cell's centre.
    const cellRef = /cell "Invoice 42"[^\n]*\[ref=(\d+)\]/.exec(snap[1].text)?.[1];
    expect(cellRef).toBeTruthy();
    const results = await appendPlan(
      panelPage,
      [{ name: "page_click", input: { ref: cellRef!, button: "right" } }],
      "Right-click the Invoice 42 cell.",
      3,
    );

    expect(results[2].isError).toBe(false);
    await expect(sitePage.locator("#context-menu")).toBeVisible();

    await panelPage.evaluate((p: PlannedCall[]) => {
      window.__PLAN__ = [...(window.__PLAN__ ?? []), ...p];
    }, [{ name: "page_click", input: { ref: "@Bob", doubleClick: true } }]);
    await sendMessage(panelPage, "Now double-click Bob.");
    await allow(panelPage);
    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 4, undefined, { timeout: 30_000 });
    const after = await panelPage.evaluate(() => window.__TOOL_RESULTS__ ?? []);
    expect(after[3].isError).toBe(false);
    expect(after[3].text).toMatch(/^Double-clicked \[\d+\] cell "Bob"\. Warning: \[\d+\] was covered by menuitem "Delete", so the click may have landed on that element instead\.$/);
    expect(await sitePage.locator("#bob-status").textContent()).toBe("dblclick: 0");

    const phrase = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent double-clicked the cell "Bob", but the menuitem "Delete" was on top' });
    await expect(phrase).toBeVisible();

    await context.close();
  });

  test("a button inside an open shadow root gets the click with no warning", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Shadow Save" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click Shadow Save.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Clicked \[\d+\] button "Shadow Save"\.$/);
    expect(results[2].text).not.toContain("was covered by");
    expect(await sitePage.locator("#shadow-status").textContent()).toBe("shadow: 1");
    const phrase = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent clicked the button "Shadow Save"' });
    await expect(phrase).toBeVisible();
    await expect(panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").filter({ hasText: "was on top" })).toHaveCount(0);

    await context.close();
  });

  test("the padded button warns about the overlay at the content-box point", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Padded" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click Padded.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(
      /^Clicked \[\d+\] button "Padded"\. Warning: \[\d+\] was covered by button "Overlay", so the click may have landed on that element instead\.$/,
    );
    const phrase = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent clicked the button "Padded", but the button "Overlay" was on top' });
    await expect(phrase).toBeVisible();

    await context.close();
  });

  test("a declined click on a name with quote marks reads declined", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const panelPage = await openPanel(context, extensionId, tabId, [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
    ]);
    const snap = await runPlan(panelPage, "Start debugging and snapshot.", 2);
    const ref = /button "Delete "draft""[^\n]*\[ref=(\d+)\]/.exec(snap[1].text)?.[1];
    expect(ref).toBeTruthy();

    await panelPage.evaluate((p: PlannedCall[]) => {
      window.__PLAN__ = [...(window.__PLAN__ ?? []), ...p];
    }, [{ name: "page_click", input: { ref: ref! } }]);
    await sendMessage(panelPage, "Click the draft delete button.");
    await reject(panelPage);
    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 3, undefined, { timeout: 30_000 });
    const results = await panelPage.evaluate(() => window.__TOOL_RESULTS__ ?? []);
    expect(results[2].text).toContain('Action "click" on [');
    expect(results[2].text).toContain('"Delete "draft"" was not confirmed');
    const phrase = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent didn\'t click "Delete "draft"" — you declined' });
    await expect(phrase).toBeVisible();

    await context.close();
  });

  test("names with a dot stay whole in click, double-click, right-click and hover rows", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Version 4.2" } },
      { name: "page_click", input: { ref: "@Version 4.2", doubleClick: true } },
      { name: "page_click", input: { ref: "@Version 4.2", button: "right" } },
      { name: "page_hover", input: { ref: "@Version 4.2" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click, double-click, right-click and hover Version 4.2.", 6);

    expect(results[2].text).toMatch(/^Clicked \[\d+\] button "Version 4.2"\.$/);
    expect(results[3].text).toMatch(/^Double-clicked \[\d+\] button "Version 4.2"\.$/);
    expect(results[4].text).toMatch(/^Right-clicked \[\d+\] button "Version 4.2"\.$/);
    expect(results[5].text).toMatch(/^Hovered \[\d+\] button "Version 4.2"\.$/);

    const phrases = await panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").allTextContents();
    expect(phrases).toContain('Tesagent clicked the button "Version 4.2"');
    expect(phrases).toContain('Tesagent double-clicked the button "Version 4.2"');
    expect(phrases).toContain('Tesagent right-clicked the button "Version 4.2"');
    expect(phrases).toContain('Tesagent hovered over the button "Version 4.2"');

    await context.close();
  });

  test("slotted text and slotted span buttons get the click with no warning", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Slotted Save" } },
      { name: "page_click", input: { ref: "@Span Save" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click Slotted Save and Span Save.", 4);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Clicked \[\d+\] button "Slotted Save"\.$/);
    expect(results[2].text).not.toContain("was covered by");
    expect(results[3].isError).toBe(false);
    expect(results[3].text).toMatch(/^Clicked \[\d+\] button "Span Save"\.$/);
    expect(results[3].text).not.toContain("was covered by");
    expect(await sitePage.locator("#slotted-status").textContent()).toBe("slotted-text: 1 · slotted-span: 1");
    const phrases = await panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").allTextContents();
    expect(phrases).toContain('Tesagent clicked the button "Slotted Save"');
    expect(phrases).toContain('Tesagent clicked the button "Span Save"');
    await expect(panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").filter({ hasText: "was on top" })).toHaveCount(0);

    await context.close();
  });

  test("a button with slotted content in a closed shadow root gets the click with no warning", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Closed Span" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click Closed Span.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(/^Clicked \[\d+\] button "Closed Span"\.$/);
    expect(results[2].text).not.toContain("was covered by");
    expect(await sitePage.locator("#closed-status").textContent()).toBe(
      "closed-slotted: 1 · closed-target: 0 · closed-cover: 0",
    );
    const phrases = await panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").allTextContents();
    expect(phrases).toContain('Tesagent clicked the button "Closed Span"');
    await expect(panelPage.locator("agent-chat-panel:not([hidden]) .tool-step-phrase").filter({ hasText: "was on top" })).toHaveCount(0);

    await context.close();
  });

  test("a button inside a closed shadow root covered by another element warns", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Closed Target" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click Closed Target.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(
      /^Clicked \[\d+\] button "Closed Target"\. Warning: \[\d+\] was covered by button "Closed Cover", so the click may have landed on that element instead\.$/,
    );
    expect(await sitePage.locator("#closed-status").textContent()).toBe(
      "closed-slotted: 0 · closed-target: 0 · closed-cover: 1",
    );
    const phrase = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent clicked the button "Closed Target", but the button "Closed Cover" was on top' });
    await expect(phrase).toBeVisible();

    await context.close();
  });

  test("a shadow-root button covered by a document overlay warns about that overlay", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Shadow Doc Target" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click Shadow Doc Target.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(
      /^Clicked \[\d+\] button "Shadow Doc Target"\. Warning: \[\d+\] was covered by button "Doc Cover", so the click may have landed on that element instead\.$/,
    );
    const phrase = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent clicked the button "Shadow Doc Target", but the button "Doc Cover" was on top' });
    await expect(phrase).toBeVisible();

    await context.close();
  });

  test("a shadow-root button covered inside its own shadow root warns about that overlay", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Shadow Inner Target" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Click Shadow Inner Target.", 3);

    expect(results[2].isError).toBe(false);
    expect(results[2].text).toMatch(
      /^Clicked \[\d+\] button "Shadow Inner Target"\. Warning: \[\d+\] was covered by button "Inner Cover", so the click may have landed on that element instead\.$/,
    );
    const phrase = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent clicked the button "Shadow Inner Target", but the button "Inner Cover" was on top' });
    await expect(phrase).toBeVisible();

    await context.close();
  });

  test("refuses doubleClick with right button and invalid middle button through the real tool path", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Alice", doubleClick: true, button: "right" } },
      { name: "page_click", input: { ref: "@Alice", button: "middle" } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    const results = await runPlan(panelPage, "Try the refused pointer inputs.", 4);

    expect(results[2]).toEqual({
      tool: "page_click",
      text: "doubleClick works with the left button only.",
      isError: true,
    });
    expect(results[3]).toEqual({
      tool: "page_click",
      text: 'button must be "left" or "right".',
      isError: true,
    });
    expect(await sitePage.locator("#alice-status").textContent()).toBe("click: 0 · dblclick: 0");
    expect(await sitePage.locator("#invoice-status").textContent()).toBe("contextmenu: 0");

    await context.close();
  });

  test("confirm dialog on Bob (ask): Cancel keeps dblclick 0, Allow makes it 1", async ({
    context,
    extensionId,
  }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const plan: PlannedCall[] = [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
      { name: "page_click", input: { ref: "@Bob", doubleClick: true } },
    ];
    const panelPage = await openPanel(context, extensionId, tabId, plan);
    await sendMessage(panelPage, "Double-click Bob.");

    const scrim = confirmScrim(panelPage);
    await expect(scrim).toBeVisible({ timeout: 15_000 });
    await expect(scrim).toContainText("double-click");
    await expect(scrim).toContainText("Bob");
    await reject(panelPage);

    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 3, undefined, { timeout: 30_000 });
    const afterCancel: ToolResult[] = await panelPage.evaluate(() => window.__TOOL_RESULTS__ ?? []);
    expect(afterCancel[2].isError).toBe(false);
    expect(afterCancel[2].text).toContain('Action "double-click" on [');
    expect(afterCancel[2].text).toContain("was not confirmed by the user; not performed.");
    expect(await sitePage.locator("#bob-status").textContent()).toBe("dblclick: 0");
    const declined = panelPage
      .locator("agent-chat-panel:not([hidden]) .tool-step-phrase")
      .filter({ hasText: 'Tesagent didn\'t double-click "Bob" — you declined' });
    await expect(declined).toBeVisible();

    await panelPage.evaluate((p: PlannedCall[]) => {
      window.__PLAN__ = [...(window.__PLAN__ ?? []), ...p];
    }, [{ name: "page_click", input: { ref: "@Bob", doubleClick: true } }]);
    await sendMessage(panelPage, "Double-click Bob again.");
    await allow(panelPage);
    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 4, undefined, { timeout: 30_000 });
    const afterAllow: ToolResult[] = await panelPage.evaluate(() => window.__TOOL_RESULTS__ ?? []);
    expect(afterAllow[3].isError).toBe(false);
    expect(afterAllow[3].text).toMatch(/^Double-clicked \[\d+\] cell "Bob"\.$/);
    expect(await sitePage.locator("#bob-status").textContent()).toBe("dblclick: 1");

    await context.close();
  });

  test("double-click while a recording runs records no step", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const panelPage = await openPanel(context, extensionId, tabId, [
      { name: "start_debugging", input: {} },
      { name: "start_recording", input: {} },
    ]);
    await sendMessage(panelPage, "Start debugging and record my actions.");
    await allow(panelPage);
    await panelPage.waitForFunction(() => (window.__TOOL_RESULTS__?.length ?? 0) >= 2, undefined, { timeout: 30_000 });

    const results = await appendPlan(
      panelPage,
      [
        { name: "page_snapshot", input: {} },
        { name: "page_click", input: { ref: "@Alice", doubleClick: true } },
      ],
      "Snapshot and double-click Alice.",
      4,
    );
    expect(results[3].isError).toBe(false);
    expect(await sitePage.locator("#alice-status").textContent()).toBe("click: 2 · dblclick: 1");

    // The user clicks Alice once while recording runs.
    await sitePage.locator("#cell-alice").click();
    await sitePage.waitForTimeout(500);
    expect(await sitePage.locator("#alice-status").textContent()).toBe("click: 3 · dblclick: 1");

    const stopped = await appendPlan(panelPage, [{ name: "stop_recording", input: {} }], "Stop recording.", 5);
    const stopText = stopped[4].text;
    const lines = stopText.split("\n").filter((l) => !l.startsWith("  "));
    expect(lines[0]).toBe("Recorded 1 step on localhost:10040:");
    expect(lines[1]).toMatch(/click/);
    expect(stopText).not.toMatch(/double-click|dblclick/i);

    await context.close();
  });

  test("unnamed pointer targets get refs that double-click and drag accept", async ({ context, extensionId }) => {
    const worker = await getWorker(context);
    const sitePage = await context.newPage();
    await sitePage.goto(FIXTURE_URL);
    const tabId = await getTabId(worker, FIXTURE_URL);

    const panelPage = await openPanel(context, extensionId, tabId, [
      { name: "start_debugging", input: {} },
      { name: "page_snapshot", input: {} },
    ]);
    const snap = (await runPlan(panelPage, "Start debugging and snapshot.", 2))[1].text;

    // A tab: its text is one level below its own line.
    const tab = /^( *)- generic \(pointer\) \[ref=(\d+)\]\n\1 {2}- StaticText "Sheet One"$/m.exec(snap);
    expect(tab).not.toBeNull();
    // The span inside Sheet Two only inherits the cursor, so nothing is between
    // the tab's line and its text.
    expect(snap).toMatch(/^( *)- generic \(pointer\) \[ref=\d+\]\n\1 {2}- StaticText "Sheet Two"$/m);
    const handle = /- group "Widget A" \[ref=\d+\]\n *- generic \(move\) \[ref=(\d+)\]/.exec(snap);
    expect(handle).not.toBeNull();
    // Below the fold of the inner scroll box.
    expect(snap).toMatch(/- StaticText "Below the fold"\n *- generic \(move\) \[ref=\d+\]/);
    // Parked at left: -9903px.
    expect(snap).toMatch(/- generic \(pointer\) \[ref=\d+\]\n *- StaticText "Parked target"/);
    expect(snap).toMatch(/- generic \(resizable\) \[ref=\d+\]\n *- StaticText "Tall box"/);

    const results = await appendPlan(
      panelPage,
      [
        { name: "page_click", input: { ref: tab![2], doubleClick: true } },
        { name: "page_drag", input: { startRef: handle![1], dx: 152 } },
      ],
      "Double-click Sheet One, then drag the handle right.",
      4,
    );
    expect(results[2]).toEqual({ tool: "page_click", text: `Double-clicked [${tab![2]}] div "Sheet One".`, isError: false });
    await expect(sitePage.locator("#sheet-one input")).toBeVisible();
    expect(results[3]).toEqual({ tool: "page_drag", text: `Dragged [${handle![1]}] div by 152, 0.`, isError: false });
    await expect(sitePage.locator("#widget-status")).toHaveText("swaps: 1");
    await expect(sitePage.locator("#widgets > .widget").first()).toHaveId("widget-b");

    await context.close();
  });
});
