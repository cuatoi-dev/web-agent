import { test, expect } from './fixtures';
import { openBubble } from './helpers';

test.describe('panel geometry comes from its container', () => {
  test('default bubble box is 480 x min(660, 80vh)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openBubble(page);
    const box = await page.locator('agent-chat-panel').boundingBox();
    expect(box).not.toBeNull();
    expect(Math.round(box!.width)).toBe(480);
    expect(Math.round(box!.height)).toBe(Math.round(Math.min(660, 0.8 * 768)));
  });

  test('a host resizes the box with the two custom properties', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openBubble(page);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--web-agent-panel-width', '600px');
      document.documentElement.style.setProperty('--web-agent-panel-height', '400px');
    });
    const panel = page.locator('agent-chat-panel');
    const box = await panel.boundingBox();
    expect(Math.round(box!.width)).toBe(600);
    expect(Math.round(box!.height)).toBe(400);
    expect((await panel.getAttribute('style')) ?? '').not.toMatch(/position|width|height/);
  });

  for (const width of [400, 320]) {
    test(`at ${width}px the whole panel and its resize handle are inside the window`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await openBubble(page);
      const box = await page.locator('agent-chat-panel').boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(Math.round(box!.width)).toBe(width - 40);
      const grip = await page.evaluate(() => {
        const find = (root: ParentNode): Element | null => {
          for (const el of Array.from(root.querySelectorAll('*'))) {
            if (el.classList.contains('wa-resize-grip')) return el;
            if (el.shadowRoot) { const f = find(el.shadowRoot); if (f) return f; }
          }
          return null;
        };
        const r = find(document)?.getBoundingClientRect();
        return r ? { x: r.x, right: r.right } : null;
      });
      if (grip) {
        expect(grip.x).toBeGreaterThanOrEqual(0);
        expect(grip.right).toBeLessThanOrEqual(width);
      }
    });
  }
});
