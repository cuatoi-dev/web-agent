import fs from 'fs';
import path from 'path';
import { test, expect } from './fixtures';
import { ARTIFACTS_DIR, installMockScript, openBubble } from './helpers';
import type { Page } from '@playwright/test';

// The docs site uses the default <wa-menu>, not Material's. Its panel lives in the bubble's shadow root.
const SPEAKER = 'agent-chat-panel .composer-controls [data-attachment-provider="agent-voice"]';
const SPEAKER_BTN = `${SPEAKER} button`;
const MENU = 'agent-chat-panel .wa-attach-menu';
const RANGE = `${MENU} .wa-attach-range`;
const SLIDER = `${RANGE} wa-slider`;
const PERCENT = `${RANGE} output`;
const LIST = 'agent-chat-panel .messages-list';

test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

test.beforeEach(async ({ page }) => {
  await installMockScript(page, () => ({ text: 'ok', finishReason: 'stop' as const }));
});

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

async function hoverOpen(page: Page): Promise<void> {
  const c = await centre(page, SPEAKER);
  await page.mouse.move(c.x - 40, c.y - 40);
  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(350);
  await expect(page.locator(RANGE)).toBeVisible();
}

async function intoMenu(page: Page): Promise<void> {
  const c = await centre(page, RANGE);
  await page.mouse.move(c.x, c.y);
}

test('S1 hover: a rest of 300 ms opens the menu without the focus; a quick pass opens nothing', async ({ page }) => {
  await openBubble(page);
  const c = await centre(page, SPEAKER);
  await page.mouse.move(c.x - 60, c.y - 60);
  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(100);
  await page.mouse.move(c.x - 60, c.y - 60);
  await page.waitForTimeout(500);
  await expect(page.locator(RANGE)).toBeHidden();

  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(350);
  await expect(page.locator(RANGE)).toBeVisible();
  await expect(page.locator(SPEAKER_BTN)).not.toBeFocused();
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

test('S2 wheel: 5 % a step over the menu and the button, the chat and the page do not scroll; the page scrolls elsewhere', async ({ page }) => {
  await openBubble(page);
  await hoverOpen(page);
  const top = await page.locator(LIST).evaluate((el) => el.scrollTop);
  const pageY = await page.evaluate(() => window.scrollY);
  await intoMenu(page);
  await page.mouse.wheel(0, 100);
  await expect(page.locator(PERCENT)).toHaveText('95 %');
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
  expect(await page.evaluate(() => window.scrollY)).toBe(pageY);

  // Over the page, at the left of the panel, the wheel scrolls it as before. The page may scroll
  // in the window or in an inner container, so measure the first scrollable element under the mouse.
  const scrollTopAt = (x: number, y: number) => page.evaluate(([px, py]) => {
    let el: Element | null = document.elementFromPoint(px, py);
    while (el) {
      const st = getComputedStyle(el);
      if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight) return el.scrollTop;
      el = el.parentElement;
    }
    return window.scrollY;
  }, [x, y]);
  const before = await scrollTopAt(60, 400);
  await page.mouse.move(60, 400);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => scrollTopAt(60, 400)).toBeGreaterThan(before);
});

test('S3 drag: the percent follows the mouse, and the drag saves once, at its end', async ({ page }) => {
  await openBubble(page);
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

test('S4 keyboard: right-click opens the menu, Escape returns the focus; arrows on the slider save each key', async ({ page }) => {
  await openBubble(page);
  await page.locator(SPEAKER).click({ button: 'right' });
  await expect(page.locator(RANGE)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator(RANGE)).toBeHidden();
  await expect(page.locator(SPEAKER_BTN)).toBeFocused();

  await hoverOpen(page);
  await page.locator(`${SLIDER} input`).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(PERCENT)).toHaveText('95 %');
  await expect.poll(() => saved(page)).toBe(95);
});

test('S5 press: a click right after the pointer arrives opens no menu, although the pointer stays', async ({ page }) => {
  await openBubble(page);
  const c = await centre(page, SPEAKER);
  await page.mouse.move(c.x - 40, c.y - 40);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expect(page.locator(RANGE)).toBeHidden();
});

for (const theme of ['wa2-light', 'wa2-dark']) {
  for (const width of [1280, 768]) {
    test(`S8 picture: the volume menu, ${theme}, ${width} px`, async ({ page }) => {
      fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
      await page.setViewportSize({ width, height: 800 });
      await openBubble(page);
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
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
