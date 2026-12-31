import { type Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openPanel, shot, waitForAssistantReply } from './helpers';

test.skip(process.env.E2E_ENV !== "mock", "mock tier is mock-only");

const MOCK_REPLY = "PROMPT-SUGGESTIONS-MOCK-7a1";
const LABELS = [
  "Show me the cheapest cat food",
  "What toys are on sale?",
  "Track my last order",
];
const ORDER_PROMPT = "Find my most recent order and tell me its status.";

test.beforeEach(async ({ page }) => {
  await page.addInitScript((reply) => {
    window.__WA_MOCK_SCRIPT__ = { text: reply, finishReason: "stop" };
  }, MOCK_REPLY);
});

const suggestions = (page: Page) => page.locator("agent-chat-panel .suggestion");
const lastUserText = (page: Page) => page.locator("agent-message-view .user .content").last();

test('empty session shows the 3 cat-store suggestions, full width, no hint text', async ({ page }) => {
  await openPanel(page);
  await expect(suggestions(page)).toHaveCount(3);
  await expect(suggestions(page)).toHaveText(LABELS);
  await expect(page.locator("agent-chat-panel .messages-list")).toHaveClass(/has-suggestions/);

  const text = await page.locator("agent-chat-panel .suggestions").innerText();
  expect(text.split("\n").map((l) => l.trim()).filter(Boolean)).toEqual(LABELS);

  const buttons = page.locator("agent-chat-panel .suggestion > md-outlined-button");
  const buttonBoxes: { x: number; width: number; height: number }[] = [];
  const spanBoxes: { x: number }[] = [];
  for (let i = 0; i < 3; i++) {
    buttonBoxes.push((await buttons.nth(i).boundingBox())!);
    spanBoxes.push((await buttons.nth(i).locator(".acme-btn-label").boundingBox())!);
  }
  for (let i = 0; i < 3; i++) {
    expect(Math.abs(buttonBoxes[i].width - buttonBoxes[0].width)).toBeLessThanOrEqual(1);
    expect(buttonBoxes[i].width).toBeGreaterThan(300);
    expect(buttonBoxes[i].height).toBeGreaterThan(30);
    const inset = spanBoxes[i].x - buttonBoxes[i].x;
    expect(inset).toBeGreaterThanOrEqual(8);
    expect(inset).toBeLessThanOrEqual(20);
  }
  await shot(page, "prompt-suggestions-empty.png");
});

test('clicking a suggestion with a prompt sends the prompt', async ({ page }) => {
  await openPanel(page);
  await suggestions(page).filter({ hasText: "Track my last order" }).click();
  await waitForAssistantReply(page);
  await expect(lastUserText(page)).toHaveText(ORDER_PROMPT);
  await expect(suggestions(page)).toHaveCount(0);
});

test('clicking a suggestion with no prompt sends its label', async ({ page }) => {
  await openPanel(page);
  await suggestions(page).filter({ hasText: "What toys are on sale?" }).click();
  await waitForAssistantReply(page);
  await expect(lastUserText(page)).toHaveText("What toys are on sale?");
  await expect(suggestions(page)).toHaveCount(0);
});

test('suggestions return after New session', async ({ page }) => {
  await openPanel(page);
  await suggestions(page).first().click();
  await waitForAssistantReply(page);
  await expect(suggestions(page)).toHaveCount(0);
  await page.locator("agent-chat-panel").getByRole("button", { name: "New session" }).click();
  await expect(suggestions(page)).toHaveCount(3);
});

test('keyboard focus reaches a suggestion and Enter sends it', async ({ page }) => {
  await openPanel(page);
  await expect(suggestions(page)).toHaveCount(3);
  // Tab from the second suggestion, so the focus ring is the keyboard one.
  await suggestions(page).nth(1).locator("md-outlined-button button").focus();
  await page.keyboard.press("Tab");
  await expect(suggestions(page).nth(2).locator("md-outlined-button button")).toBeFocused();
  await shot(page, "prompt-suggestions-focus.png");
  await page.keyboard.press("Enter");
  await waitForAssistantReply(page);
  await expect(lastUserText(page)).toHaveText(ORDER_PROMPT);
  await expect(suggestions(page)).toHaveCount(0);
});

test('typing hides the suggestions and clearing the box brings them back at the same top', async ({ page }) => {
  await openPanel(page);
  await expect(suggestions(page)).toHaveCount(3);
  const top = async () => (await suggestions(page).first().boundingBox())!.y;
  const start = await top();
  const input = page.locator('agent-chat-panel #input textarea');
  await input.focus();
  await page.keyboard.insertText('a');
  await expect(suggestions(page)).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await expect(suggestions(page)).toHaveCount(3);
  expect(await top()).toBe(start);
  await page.keyboard.insertText('l1\nl2\nl3\nl4\nl5');
  await expect(suggestions(page)).toHaveCount(0);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await expect(suggestions(page)).toHaveCount(3);
  expect(await top()).toBe(start);
});
