import { test, expect } from './fixtures';
import { clickAt } from './helpers';
import type { Page } from '@playwright/test';

const SIZES = [
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
];

async function openDrawer(page: Page) {
  const trigger = page.locator('header button.responsive-nav-trigger');
  await clickAt(page, trigger);
  const dialog = page.locator('#sidebar');
  await expect(dialog).toBeVisible();
  await expect.poll(async () => Math.round((await dialog.boundingBox())?.x ?? -1000)).toBe(0);
  return { trigger, dialog };
}

for (const size of SIZES) {
  test(`at ${size.width} px the menu button opens a 320 px column, the wheel reaches the last page and a mouse click opens it`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto('#/guides/architecture', { waitUntil: 'networkidle' });
    await expect(page.locator('docs-app article[data-slug="architecture"]')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 200));
    const scrollBefore = await page.evaluate(() => window.scrollY);

    const { dialog } = await openDrawer(page);
    const panel = (await dialog.boundingBox())!;
    expect(Math.round(panel.x)).toBe(0);
    expect(Math.round(panel.y)).toBe(0);
    expect(Math.round(panel.width)).toBe(320);
    expect(Math.round(panel.height)).toBe(size.height);

    // One column, at least 8 entries fully inside the window.
    const visible = await page.evaluate(() => {
      const links = [...document.querySelectorAll('#sidebar .drawer-nav a.nav-link')] as HTMLElement[];
      return links.map(l => {
        const r = l.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }).filter(r => r.right > 0 && r.bottom > 0 && r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight);
    });
    expect(visible.length).toBeGreaterThanOrEqual(8);
    const byTop = [...visible].sort((a, b) => a.top - b.top);
    for (let i = 0; i < byTop.length; i++) {
      const r = byTop[i];
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(320);
      if (i > 0) expect(r.top).toBeGreaterThanOrEqual(byTop[i - 1].bottom - 1);
    }

    // The mouse wheel scrolls the list, not the page behind.
    const nav = (await dialog.locator('.drawer-nav').boundingBox())!;
    await page.mouse.move(nav.x + nav.width / 2, nav.y + nav.height / 2);
    let atEnd = false;
    for (let i = 0; i < 40 && !atEnd; i++) {
      await page.mouse.wheel(0, 1200);
      atEnd = await page.evaluate(() => {
        const el = document.querySelector('#sidebar .drawer-nav')!;
        return Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 1;
      });
    }
    expect(atEnd).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

    // The last entry is fully inside the window; a mouse click on it opens its page.
    const last = dialog.locator('a[href^="#/"]').last();
    const href = (await last.getAttribute('href'))!;
    const r = (await last.boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(size.width);
    expect(r.y + r.height).toBeLessThanOrEqual(size.height);
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await expect(page).toHaveURL(new RegExp(`${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    const slug = href.split('/').pop()!;
    await expect(page.locator(`docs-app article[data-slug="${slug}"]`)).toBeVisible();
    await expect(dialog).toBeHidden();
  });
}

test('opened on a far-down page, its entry is in view and marked, and the drawer matches the side menu', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('#/beercss/typography', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="typography"]')).toBeVisible();
  const { dialog } = await openDrawer(page);

  const active = dialog.locator('.nav-link.active');
  await expect(active).toHaveCount(1);
  await expect(active).toContainText('Typography');
  const rect = (await active.boundingBox())!;
  expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.y + rect.height).toBeLessThanOrEqual(1024);
  expect(await dialog.locator('.drawer-nav').evaluate(el => el.scrollTop)).toBeGreaterThan(0);

  const current = await page.evaluate(() => {
    const menuInfo = (root: ParentNode) => {
      const links = [...root.querySelectorAll('a.nav-link')];
      const marked = links.filter(a => a.getAttribute('aria-current') === 'page');
      const active = marked[0] as HTMLElement;
      // Typography is the last entry, so use the previous entry as its neighbour.
      const neighbour = (active.nextElementSibling?.matches('a.nav-link')
        ? active.nextElementSibling
        : active.previousElementSibling) as HTMLElement;
      return {
        count: marked.length,
        activeBg: getComputedStyle(active).backgroundColor,
        neighbourBg: getComputedStyle(neighbour).backgroundColor,
      };
    };
    return {
      side: menuInfo(document.querySelector('docs-app .side-nav')!),
      drawer: menuInfo(document.querySelector('#sidebar .drawer-nav')!),
    };
  });
  expect(current.side.count).toBe(1);
  expect(current.drawer.count).toBe(1);
  expect(current.side.activeBg).not.toBe(current.side.neighbourBg);
  expect(current.drawer.activeBg).not.toBe(current.drawer.neighbourBg);

  const list = await page.evaluate(() => {
    const read = (root: ParentNode) => [...root.querySelectorAll('a.nav-link')].map(a => ({
      href: a.getAttribute('href'),
      icon: a.querySelector('i')?.textContent,
      title: a.querySelector('span')?.textContent,
      active: a.classList.contains('active'),
    }));
    return {
      side: read(document.querySelector('docs-app .side-nav')!),
      drawer: read(document.querySelector('#sidebar .drawer-nav')!),
    };
  });
  expect(list.drawer).toEqual(list.side);
});

test('Tab and Shift+Tab never reach the page behind, Escape, the dimmed page and the close button close the drawer, and focus returns to the menu button', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('#/guides/theming', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="theming"]')).toBeVisible();
  const { trigger, dialog } = await openDrawer(page);

  const state = () => page.evaluate(() => {
    const d = document.querySelector('#sidebar')!;
    const a = document.activeElement;
    return { inDialog: d.contains(a), isBody: a === document.body || a === null };
  });
  expect((await state()).inDialog).toBe(true);

  const controls = await dialog.locator('a[href], button, summary').count();
  const press = async (key: string) => {
    let sawBody = false;
    let backInDialog = false;
    for (let i = 0; i < controls + 4; i++) {
      await page.keyboard.press(key);
      const s = await state();
      expect(s.inDialog || s.isBody, `${key} ${i + 1} reached a control behind the drawer`).toBe(true);
      if (sawBody && s.inDialog) backInDialog = true;
      if (s.isBody) sawBody = true;
    }
    expect(backInDialog || !sawBody, `${key} did not come back into the drawer`).toBe(true);
  };

  await press('Tab');
  await dialog.locator('.drawer-head button').evaluate(el => (el as HTMLElement).focus());
  await press('Shift+Tab');

  await dialog.locator('.nav-link.active').evaluate(el => (el as HTMLElement).focus());
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await openDrawer(page);
  await page.mouse.click(600, 400);
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await openDrawer(page);
  await clickAt(page, dialog.locator('.drawer-head button'));
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // A route change to a section closes the drawer and keeps focus on the heading.
  await openDrawer(page);
  await page.evaluate(() => { location.hash = '#/guides/theming#level-1-web-agent-design-tokens'; });
  await expect(dialog).toBeHidden();
  await expect.poll(async () => page.evaluate(() => document.activeElement?.id)).toBe('level-1-web-agent-design-tokens');
});

test('a screen reader gets the button names, the dialog name and the open or closed state', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('#/guides/index', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="index"]')).toBeVisible();

  const trigger = page.getByRole('button', { name: 'Open navigation' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toHaveAttribute('aria-controls', 'sidebar');
  await clickAt(page, trigger);
  const dialog = page.getByRole('dialog', { name: 'Navigation' });
  await expect(dialog).toBeVisible();
  await expect.poll(async () => Math.round((await dialog.boundingBox())?.x ?? -1000)).toBe(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const close = page.getByRole('button', { name: 'Close navigation' });
  await expect(close).toBeVisible();
  await clickAt(page, close);
  await expect(dialog).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});
