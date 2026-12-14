import { test, expect, openOptions } from "./extension.fixture";
import type { BrowserContext, Page } from "@playwright/test";

const VISIBLE_PANEL = "#chat agent-chat-panel:not([hidden])";
const TESAGENT = '#agent-cards .card[data-agent-id="tesagent"]';
const NEW = '#agent-cards .card[data-agent-id="_new"]';
const SUGGESTION = `${VISIBLE_PANEL} wa-button.suggestion`;

const BRAND_TESAGENT_LABELS = [
  "Explore this site",
  "Write test cases for this page",
  "Run the test suite",
];
const BRAND_TESAGENT_PROMPT_1 =
  "Explore the app in the active tab and write a short summary of its main pages and flows.";
const BRAND_CHROMAGENT_LABELS = [
  "Summarize this page",
  "Find the main links on this page",
  "Explain what this page is for",
];
const HELP_TEXT =
  "Shown as buttons on an empty session. The prompt is sent when the user clicks; " +
  "if it is empty, the label is sent. Your list replaces the brand list for this agent. " +
  "An empty row is not shown.";

async function openAgents(page: Page, extensionId: string): Promise<void> {
  await openOptions(page, extensionId);
  await page.locator("#tab-btn-agents").click();
  await expect(page.locator("#agent-cards .card")).toHaveCount(2);
}

async function editTesagent(page: Page): Promise<void> {
  await page.locator(`${TESAGENT} .card-edit-btn`).click();
  await expect(page.locator(`${TESAGENT} .edit-body`)).toBeVisible();
}

async function saveAgent(page: Page, card = TESAGENT): Promise<void> {
  await page.locator(`${card} .save-btn`).click();
  await expect(page.locator(`${card} .edit-body`)).toHaveCount(0);
}

async function stored(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => chrome.storage.local.get(["agentEdits", "userAgents"]));
}

async function openPanelRaw(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 400, height: 700 });
  await page.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = (opts) => {
      const last = opts.messages[opts.messages.length - 1];
      const content = last?.content;
      const text = typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content.map((p) => ("text" in p && typeof p.text === "string" ? p.text : "")).join(" ")
          : "";
      if (text.includes("slow task")) return { text: "Slow task done.", delayMs: 60_000 };
      return { text: "Mock reply" };
    };
  });
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.locator("#agent-row")).toBeVisible();
  return page;
}

async function selectAgent(page: Page, agentId: string, name: string): Promise<void> {
  await page.bringToFront();
  await page.locator("#agent-combo").click();
  await expect(page.locator(`#agent-option-${agentId}`)).toBeVisible();
  await page.locator(`#agent-option-${agentId}`).click();
  await expect(page.locator(`${VISIBLE_PANEL} .header-title`)).toHaveText(name);
}

test.describe("Prompt suggestions", () => {
  test("PS1: brand suggestions in side panel and click sends prompt", async ({ context, extensionId }) => {
    const panel = await openPanelRaw(context, extensionId);

    // Default agent is Chromagent: its 3 label-only brand suggestions.
    await expect(panel.locator(SUGGESTION)).toHaveCount(3);
    expect(await panel.locator(SUGGESTION).allTextContents()).toEqual(BRAND_CHROMAGENT_LABELS);

    // Switch to Tesagent: its 3 brand suggestions.
    await selectAgent(panel, "tesagent", "Tesagent");
    await expect(panel.locator(SUGGESTION)).toHaveCount(3);
    expect(await panel.locator(SUGGESTION).allTextContents()).toEqual(BRAND_TESAGENT_LABELS);

    // Click the first button: sends its prompt, not its label; buttons disappear.
    await panel.locator(SUGGESTION).first().click();
    await expect(panel.locator(`${VISIBLE_PANEL} .message-row.user .content`).first()).toContainText(
      BRAND_TESAGENT_PROMPT_1,
    );
    await expect(panel.locator(`${VISIBLE_PANEL} .message-row.assistant .content`).last()).toContainText(
      "Mock reply",
    );
    await expect(panel.locator(SUGGESTION)).toHaveCount(0);
    await panel.close();
  });

  test("PS2: editor section placement, alignment, hover-only tooltip, screenshots", async ({ context, extensionId }, testInfo) => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 900, height: 1200 });
    await openAgents(page, extensionId);
    await editTesagent(page);

    const section = page.locator("#edit-tesagent-suggestions");
    await expect(section).toBeVisible();
    // Immediately after the Instructions .field in DOM order.
    const nextId = await page.evaluate(() => {
      const inst = document.getElementById("edit-tesagent-instructions")?.closest(".field");
      return inst?.nextElementSibling?.id ?? "";
    });
    expect(nextId).toBe("edit-tesagent-suggestions");
    await expect(section.locator("h3")).toHaveText("Prompt suggestions");

    const rows = section.locator(".sug-row");
    await expect(rows).toHaveCount(3);
    await expect(page.locator("#edit-tesagent-sug-1-label")).toHaveValue("Explore this site");
    await expect(page.locator("#edit-tesagent-sug-1-prompt")).toHaveValue(BRAND_TESAGENT_PROMPT_1);
    await expect(page.locator("#edit-tesagent-sug-3-label")).toHaveValue("Run the test suite");
    await expect(page.locator("#edit-tesagent-sug-3-prompt")).toHaveValue("");
    await expect(section.locator(".hint")).toHaveCount(0);
    await expect(section.locator(".sug-reset")).toBeVisible();

    // Rule 0001: each row's two inputs share a top edge and height.
    for (const i of [1, 2, 3]) {
      const labelBox = await page.locator(`#edit-tesagent-sug-${i}-label`).boundingBox();
      const promptBox = await page.locator(`#edit-tesagent-sug-${i}-prompt`).boundingBox();
      expect(labelBox, `row ${i} label box`).not.toBeNull();
      expect(promptBox, `row ${i} prompt box`).not.toBeNull();
      expect(Math.abs(labelBox!.y - promptBox!.y), `row ${i} top edge`).toBeLessThanOrEqual(1);
      expect(Math.abs(labelBox!.height - promptBox!.height), `row ${i} height`).toBeLessThanOrEqual(1);
    }

    // Rule 0002: tooltip is hidden without hover, including after tabbing through inputs.
    const tip = section.locator(".sug-help .sug-tip");
    await expect(tip).toBeHidden();
    await page.locator("#edit-tesagent-sug-1-label").focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
    await expect(tip).toBeHidden();

    // Hover the "?" icon: the tooltip shows with the exact help text.
    await section.locator(".sug-help").hover();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(HELP_TEXT);

    await page.screenshot({ path: testInfo.outputPath("01-editor-hover-light.png"), fullPage: true });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: testInfo.outputPath("02-editor-hover-dark.png"), fullPage: true });
    await page.emulateMedia({ colorScheme: "light" });
  });

  test("PS3: override, empty-all, brand-equal save, and Reset to brand suggestions", async ({ context, extensionId }) => {
    const page = await context.newPage();
    await openAgents(page, extensionId);

    // Override row 2, empty row 3, save.
    await editTesagent(page);
    await page.locator("#edit-tesagent-sug-2-label").fill("Write test cases for login");
    await page.locator("#edit-tesagent-sug-2-prompt").fill("Write login BDD cases.");
    await page.locator("#edit-tesagent-sug-3-label").fill("");
    await saveAgent(page);
    const afterOverride = await stored(page);
    expect(
      (afterOverride.agentEdits as Record<string, { suggestions?: unknown }>).tesagent.suggestions,
    ).toEqual([
      { label: "Explore this site", prompt: BRAND_TESAGENT_PROMPT_1 },
      { label: "Write test cases for login", prompt: "Write login BDD cases." },
    ]);

    const panel1 = await openPanelRaw(context, extensionId);
    await selectAgent(panel1, "tesagent", "Tesagent");
    await expect(panel1.locator(SUGGESTION)).toHaveCount(2);
    expect(await panel1.locator(SUGGESTION).allTextContents()).toEqual([
      "Explore this site",
      "Write test cases for login",
    ]);
    await panel1.close();

    // Empty all 3 labels, save: no buttons.
    await page.bringToFront();
    await editTesagent(page);
    for (const i of [1, 2, 3]) await page.locator(`#edit-tesagent-sug-${i}-label`).fill("");
    await saveAgent(page);
    const afterEmpty = await stored(page);
    expect(
      (afterEmpty.agentEdits as Record<string, { suggestions?: unknown }>).tesagent.suggestions,
    ).toEqual([]);

    const panel2 = await openPanelRaw(context, extensionId);
    await selectAgent(panel2, "tesagent", "Tesagent");
    await expect(panel2.locator(SUGGESTION)).toHaveCount(0);
    await panel2.close();

    // Reset to brand suggestions: rows refill immediately, storage unchanged until Save.
    await page.bringToFront();
    await editTesagent(page);
    await page.locator(`${TESAGENT} .sug-reset`).click();
    await expect(page.locator("#edit-tesagent-sug-1-label")).toHaveValue("Explore this site");
    await expect(page.locator("#edit-tesagent-sug-1-prompt")).toHaveValue(BRAND_TESAGENT_PROMPT_1);
    await expect(page.locator("#edit-tesagent-sug-2-label")).toHaveValue("Write test cases for this page");
    await expect(page.locator("#edit-tesagent-sug-3-label")).toHaveValue("Run the test suite");
    const beforeResetSave = await stored(page);
    expect(
      (beforeResetSave.agentEdits as Record<string, { suggestions?: unknown }>).tesagent.suggestions,
    ).toEqual([]);
    await saveAgent(page);
    const afterResetSave = await stored(page);
    const tesagentAfterReset = (afterResetSave.agentEdits as Record<string, unknown>).tesagent as
      | Record<string, unknown>
      | undefined;
    expect(tesagentAfterReset === undefined || !("suggestions" in tesagentAfterReset)).toBe(true);

    const panel3 = await openPanelRaw(context, extensionId);
    await selectAgent(panel3, "tesagent", "Tesagent");
    await expect(panel3.locator(SUGGESTION)).toHaveCount(3);
    expect(await panel3.locator(SUGGESTION).allTextContents()).toEqual(BRAND_TESAGENT_LABELS);
    await panel3.close();

    // Change description only, leaving suggestions equal to brand: no suggestions key stored.
    await page.bringToFront();
    await editTesagent(page);
    await page.locator("#edit-tesagent-description").fill("Custom description");
    await saveAgent(page);
    const afterDesc = await stored(page);
    const descEdit = (afterDesc.agentEdits as Record<string, Record<string, unknown>>).tesagent;
    expect(descEdit).toBeDefined();
    expect(descEdit.description).toBe("Custom description");
    expect("suggestions" in descEdit).toBe(false);
  });

  test("PS4: user-created agent shows 3 empty rows, no Reset link, and saves suggestions", async ({ context, extensionId }) => {
    const page = await context.newPage();
    await openAgents(page, extensionId);
    await page.locator("#add-agent-btn").click();

    const section = page.locator("#edit-_new-suggestions");
    await expect(section).toBeVisible();
    await expect(section.locator(".sug-row")).toHaveCount(3);
    for (const i of [1, 2, 3]) {
      await expect(page.locator(`#edit-_new-sug-${i}-label`)).toHaveValue("");
      await expect(page.locator(`#edit-_new-sug-${i}-prompt`)).toHaveValue("");
    }
    await expect(section.locator(".sug-reset")).toHaveCount(0);

    await page.locator("#edit-_new-displayName").fill("Helper");
    await page.locator("#edit-_new-description").fill("Helps");
    await page.locator("#edit-_new-instructions").fill("Be helpful.");
    await page.locator("#edit-_new-sug-1-label").fill("Check links");
    await page.locator("#edit-_new-sug-1-prompt").fill("List broken links on this page.");
    await saveAgent(page, NEW);
    await expect(page.locator('#agent-cards .card[data-agent-id="helper"]')).toBeVisible();

    const panel = await openPanelRaw(context, extensionId);
    await selectAgent(panel, "helper", "Helper");
    await expect(panel.locator(SUGGESTION)).toHaveCount(1);
    expect(await panel.locator(SUGGESTION).allTextContents()).toEqual(["Check links"]);
    await panel.close();
  });

  test("PS5: New chat in the open panel shows a list saved in the options page", async ({ context, extensionId }) => {
    const panel = await openPanelRaw(context, extensionId);
    await selectAgent(panel, "tesagent", "Tesagent");
    await expect(panel.locator(SUGGESTION)).toHaveCount(3);
    expect(await panel.locator(SUGGESTION).allTextContents()).toEqual(BRAND_TESAGENT_LABELS);

    // Save a changed list in another tab while the panel stays open.
    const options = await context.newPage();
    await openAgents(options, extensionId);
    await editTesagent(options);
    await options.locator("#edit-tesagent-sug-2-label").fill("Write login test cases");
    await options.locator("#edit-tesagent-sug-2-prompt").fill("Write BDD test cases for login.");
    await options.locator("#edit-tesagent-sug-3-label").fill("");
    await saveAgent(options);

    // "New session" in the still-open panel starts a new chat and re-reads the list.
    await panel.bringToFront();
    await panel.locator(VISIBLE_PANEL).getByRole("button", { name: "New session", exact: true }).click();
    await expect(panel.locator(SUGGESTION)).toHaveCount(2);
    expect(await panel.locator(SUGGESTION).allTextContents()).toEqual([
      "Explore this site",
      "Write login test cases",
    ]);
    await panel.close();
  });

  test("PS6: New chat clears the Turn was aborted banner", async ({ context, extensionId }) => {
    const panel = await openPanelRaw(context, extensionId);
    await selectAgent(panel, "tesagent", "Tesagent");

    const input = panel.locator(`${VISIBLE_PANEL} #input`);
    await input.click();
    await panel.keyboard.type("Run the slow task");
    await panel.keyboard.press("Enter");
    const stop = panel.locator(VISIBLE_PANEL).getByRole("button", { name: "Stop", exact: true });
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(panel.locator(`${VISIBLE_PANEL} .wa-notice-msg`)).toContainText("Turn was aborted.");

    await panel.locator(VISIBLE_PANEL).getByRole("button", { name: "New session", exact: true }).click();
    await expect(panel.locator(`${VISIBLE_PANEL} .wa-notice`)).toHaveCount(0);
    await expect(panel.locator(SUGGESTION)).toHaveCount(3);
    await panel.close();
  });
});
