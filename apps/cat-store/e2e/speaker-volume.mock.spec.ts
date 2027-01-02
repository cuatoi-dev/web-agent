import fs from 'fs';
import path from 'path';
import { test, expect } from './fixtures';
import { ARTIFACTS_DIR, chooseTheme, openPanel } from './helpers';
import { installFakeSpeech } from './fake-speech';
import { routeModelsJson } from './models-json-route';
import type { Page } from '@playwright/test';

const SPEAKER = 'agent-chat-panel .composer-controls [data-attachment-provider="agent-voice"]';
const SPEAKER_BTN = `${SPEAKER} > md-icon-button`;
const MENU = 'agent-chat-panel .wa-attach-menu';
const RANGE = `${MENU} .wa-attach-range`;
const SLIDER = `${RANGE} wa-slider`;
const PERCENT = `${RANGE} output`;
const ROWS = `${MENU} md-menu-item`;
const LIST = 'agent-chat-panel .messages-list';

test.describe.configure({ mode: 'serial' });
test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

test.beforeEach(async ({ page }) => {
  await installFakeSpeech(page);
  await routeModelsJson(page, { brokenVoices: true });
  await page.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = { text: 'ok', finishReason: 'stop' };
  });
});

/** The volume saved in the visible panel's session metadata. */
const saved = (page: Page) => page.evaluate(() => {
  const find = (root: Document | ShadowRoot): { session?: { preferences?: { get(k: string): unknown } } } | null => {
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el.localName === 'agent-chat-panel' && el.getClientRects().length > 0) return el as never;
      const inner = el.shadowRoot ? find(el.shadowRoot) : null;
      if (inner) return inner;
    }
    return null;
  };
  return find(document)?.session?.preferences?.get('voice.volume');
});

async function centre(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = (await page.locator(selector).first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A real mouse rests on the speaker until its menu opens. */
async function hoverOpen(page: Page): Promise<void> {
  const c = await centre(page, SPEAKER);
  await page.mouse.move(c.x - 40, c.y - 40);
  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(350);
  await expect(page.locator(RANGE)).toBeVisible();
}

/** The mouse moves straight from the speaker into the menu, so the menu does not close. */
async function intoMenu(page: Page): Promise<void> {
  const c = await centre(page, RANGE);
  await page.mouse.move(c.x, c.y);
}

test('S1 hover: a rest of 300 ms opens the menu without the focus; a quick pass opens nothing', async ({ page }) => {
  await openPanel(page);
  const c = await centre(page, SPEAKER);
  await page.mouse.move(c.x - 60, c.y - 60);
  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(100);
  await page.mouse.move(c.x - 60, c.y - 60);
  await page.waitForTimeout(500);
  await expect(page.locator(ROWS)).toHaveCount(0);
  await expect(page.locator(RANGE)).toBeHidden();

  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(350);
  await expect(page.locator(RANGE)).toBeVisible();
  await expect(page.locator(ROWS)).toHaveCount(3);
  await expect(page.locator(SPEAKER_BTN)).not.toBeFocused();
  expect(await page.evaluate((sel) => !!document.activeElement?.closest?.(sel) || !!(document.activeElement?.shadowRoot?.querySelector(sel)), MENU)).toBe(false);
  await expect(page.locator(SPEAKER)).not.toHaveAttribute('title', /.+/);

  await intoMenu(page);
  await page.waitForTimeout(500);
  await expect(page.locator(RANGE)).toBeVisible();

  await page.mouse.move(c.x - 300, c.y - 300);
  await page.waitForTimeout(150);
  await expect(page.locator(RANGE)).toBeVisible();
  await page.waitForTimeout(250);
  await expect(page.locator(RANGE)).toBeHidden();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', /agent voice/);
});

test('S2 wheel: 5 % a step over the menu and the button, saved once after the last step, the chat does not scroll', async ({ page }) => {
  await openPanel(page);
  await hoverOpen(page);
  const top = await page.locator(LIST).evaluate((el) => el.scrollTop);
  await intoMenu(page);
  await page.mouse.wheel(0, 100);
  await expect(page.locator(PERCENT)).toHaveText('95 %');
  expect(await saved(page)).toBeUndefined();
  await page.waitForTimeout(450);
  expect(await saved(page)).toBe(95);

  const b = await centre(page, SPEAKER);
  await page.mouse.move(b.x, b.y);
  await page.mouse.wheel(0, -100);
  await expect(page.locator(PERCENT)).toHaveText('100 %');
  await page.waitForTimeout(450); // the settle timer of the last step has run
  await intoMenu(page);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 5);
  await expect(page.locator(PERCENT)).toHaveText('95 %');
  expect(await page.locator(LIST).evaluate((el) => el.scrollTop)).toBe(top);
});

test('S3 drag: the percent follows the mouse, and the drag saves once, at its end', async ({ page }) => {
  await openPanel(page);
  await hoverOpen(page);
  const box = (await page.locator(`${SLIDER} input`).boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height - 2);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height / 2, { steps: 5 });
  const during = await page.locator(PERCENT).textContent();
  expect(during).not.toBe('100 %');
  expect(await saved(page)).toBeUndefined();
  await page.mouse.up();
  await expect.poll(() => saved(page)).toBe(parseInt(during ?? '', 10));
});

test('S4 keyboard: right-click focuses the checked row, Escape returns the focus; arrows on the slider save each key', async ({ page }) => {
  await openPanel(page);
  await page.locator(SPEAKER).click({ button: 'right' });
  await expect(page.locator(ROWS).nth(0)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.locator(ROWS)).toHaveCount(0);
  await expect(page.locator(SPEAKER_BTN)).toBeFocused();

  await hoverOpen(page);
  await page.locator(`${SLIDER} input`).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(PERCENT)).toHaveText('95 %');
  await expect.poll(() => saved(page)).toBe(95);
});

test('S5 press: a click after a hover closes the menu and turns the voice on', async ({ page }) => {
  await openPanel(page);
  await hoverOpen(page);
  await page.locator(SPEAKER).click();
  await expect(page.locator(RANGE)).toBeHidden();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', /Turn off agent voice/);
});

test('S5b press: a click right after the pointer arrives opens no menu, although the pointer stays', async ({ page }) => {
  await openPanel(page);
  const c = await centre(page, SPEAKER);
  await page.mouse.move(c.x - 40, c.y - 40);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expect(page.locator(RANGE)).toBeHidden();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', /Turn off agent voice/);
});

test('S7 chats: a chat keeps its volume after a reload, a new chat has its own, nothing goes to web storage', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await openPanel(page);
  await hoverOpen(page);
  await intoMenu(page);
  await page.mouse.wheel(0, 500);
  await expect(page.locator(PERCENT)).toHaveText('75 %');
  await page.waitForTimeout(450);
  expect(await saved(page)).toBe(75);

  await page.reload();
  await openPanel(page);
  await hoverOpen(page);
  await expect(page.locator(PERCENT)).toHaveText('75 %');

  await page.locator('agent-chat-panel wa-icon-button[icon="add_comment"]').click();
  await page.waitForTimeout(400);
  await hoverOpen(page);
  await expect(page.locator(PERCENT)).toHaveText('100 %');
  const inWebStorage = await page.evaluate(() =>
    /volume/i.test(JSON.stringify({ ...localStorage })) || /volume/i.test(JSON.stringify({ ...sessionStorage })));
  expect(inWebStorage).toBe(false);
});

for (const theme of ['wa2-light', 'wa2-dark']) {
  for (const width of [1280, 768]) {
    test(`S8 picture: the volume menu, ${theme}, ${width} px`, async ({ page }) => {
      fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
      await page.setViewportSize({ width, height: 800 });
      await openPanel(page);
      await chooseTheme(page, theme);
      await hoverOpen(page);
      // The menu sits beside and above the speaker: clip a generous area around it.
      const a = (await page.locator(SPEAKER).boundingBox())!;
      const left = Math.max(0, a.x - 300);
      const topY = Math.max(0, a.y - 230);
      const right = Math.min(width, a.x + a.width + 300);
      const bottom = Math.min(800, a.y + a.height + 30);
      await page.screenshot({
        path: path.join(ARTIFACTS_DIR, `speaker-volume-${theme}-${width}.png`),
        clip: { x: left, y: topY, width: right - left, height: bottom - topY },
      });
    });
  }
}
