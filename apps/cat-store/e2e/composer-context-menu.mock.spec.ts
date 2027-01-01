import fs from 'fs';
import path from 'path';
import { test, expect } from './fixtures';
import { ARTIFACTS_DIR, chooseTheme, gotoAgentPage, openPanel } from './helpers';
import type { Page } from '@playwright/test';
import type { AgentChatPanel, AttachmentProvider, SessionPreferences } from '@cuatoi/web-agent-lit';

const PLAIN = 'agent-chat-panel .composer-controls [data-attachment-provider="test-language"]:visible';
const LIVE = 'agent-chat-panel .composer-controls [data-attachment-provider="live-mode"]:visible';
const ROWS = 'agent-chat-panel .wa-attach-menu md-menu-item:visible';

test.use({ hasTouch: true });
test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = { text: 'ok', finishReason: 'stop' };
  });
});

/** Adds the test menus to the panel that is visible now. */
async function addMenus(page: Page): Promise<void> {
  await page.evaluate(() => {
    const languages = [
      { id: 'en', label: 'English', badge: 'EN' },
      { id: 'vi', label: 'Vietnamese', badge: 'VI' },
      { id: 'www', label: 'Widest badge', badge: 'WWW' },
    ];
    const findPanel = (root: Document | ShadowRoot): AgentChatPanel | null => {
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.localName === 'agent-chat-panel' && el.getClientRects().length > 0) return el as AgentChatPanel;
        const inner = el.shadowRoot ? findPanel(el.shadowRoot) : null;
        if (inner) return inner;
      }
      return null;
    };
    const withMenu = (base: AttachmentProvider, key: string): AttachmentProvider => {
      let prefs: SessionPreferences | undefined;
      const listeners = new Set<() => void>();
      const current = () => languages.find((l) => l.id === prefs?.get(key));
      return {
        ...base,
        view: () => ({ ...base.view?.(), badge: current()?.badge, badgeLabel: current()?.label }),
        subscribe: (l) => {
          listeners.add(l);
          const un = base.subscribe?.(l);
          return () => { listeners.delete(l); un?.(); };
        },
        attachPreferences: (p) => { prefs = p; },
        contextChoices: () => languages.map((l) => ({ ...l, checked: l === current() })),
        pickContext: (id) => { prefs?.set(key, id); for (const l of listeners) l(); },
      };
    };
    const panel = findPanel(document)!;
    const plain: AttachmentProvider = {
      id: 'test-language', label: 'Language test', icon: 'edit',
      pick: () => { document.body.dataset.testPicks = String(Number(document.body.dataset.testPicks ?? 0) + 1); },
      hasPending: () => false, onUserPrompt: () => undefined,
    };
    panel.attachmentProviders = [
      withMenu(plain, 'test.language'),
      ...(panel.attachmentProviders ?? []).map((p) => (p.id === 'live-mode' ? withMenu(p, 'test.live') : p)),
    ];
  });
  await expect(page.locator(PLAIN)).toBeVisible();
}

const picks = (page: Page) => page.evaluate(() => Number(document.body.dataset.testPicks ?? 0));

/** A real touch, sent by the browser, so its own long press runs too. */
async function touch(page: Page, selector: string, ms: number): Promise<void> {
  const box = (await page.locator(selector).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** The part of the icon that the badge covers, 0 to 1. */
const covered = (page: Page, selector: string) => page.locator(selector).evaluate((host) => {
  const style = getComputedStyle(host, '::before');
  const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
  const extra = style.boxSizing === 'border-box' ? 0 : 1;
  const width = px('width') + extra * (px('padding-left') + px('padding-right') + px('border-left-width') + px('border-right-width'));
  const height = px('height') + extra * (px('border-top-width') + px('border-bottom-width'));
  const box = host.getBoundingClientRect();
  const icon = [...host.querySelectorAll('svg')].map((s) => s.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.width < 30)[0];
  const w = Math.max(0, Math.min(icon.right, box.right) - Math.max(icon.left, box.right - width));
  const h = Math.max(0, Math.min(icon.bottom, box.bottom) - Math.max(icon.top, box.bottom - height));
  return (w * h) / (icon.width * icon.height);
});

test('the four ways open the menu; a click and a short touch do not', async ({ page }) => {
  await openPanel(page);
  await addMenus(page);
  const ways: [string, () => Promise<void>][] = [
    ['right-click', () => page.locator(PLAIN).click({ button: 'right' })],
    ['Menu key', async () => { await page.locator(`${PLAIN} md-icon-button`).focus(); await page.keyboard.press('ContextMenu'); }],
    ['Shift+F10', async () => { await page.locator(`${PLAIN} md-icon-button`).focus(); await page.keyboard.press('Shift+F10'); }],
    ['long press', () => touch(page, PLAIN, 900)],
  ];
  for (const [name, open] of ways) {
    await open();
    await expect(page.locator(ROWS), name).toHaveCount(3);
    await page.waitForTimeout(300); // a late click or focus change would close it
    await expect(page.locator(ROWS), name).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(page.locator(ROWS), name).toHaveCount(0);
    await expect(page.locator(`${PLAIN} md-icon-button`), name).toBeFocused();
  }
  expect(await picks(page)).toBe(0);

  await page.locator(PLAIN).click();
  await touch(page, PLAIN, 80);
  await expect.poll(() => picks(page)).toBe(2);
  await expect(page.locator(ROWS)).toHaveCount(0);
});

test('a choice by keyboard is saved per chat and survives a reload; nothing goes to web storage', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await openPanel(page);
  await addMenus(page);
  await page.locator(PLAIN).click({ button: 'right' });
  await expect(page.locator(ROWS).first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Language test, Vietnamese' })).toBeVisible();

  await openPanel(page); // loads the page again
  await addMenus(page);
  await expect(page.locator(PLAIN)).toHaveAttribute('data-badge', 'VI');
  await page.locator(PLAIN).click({ button: 'right' });
  await expect(page.getByRole('menuitemradio', { name: 'Vietnamese' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');

  await page.locator('agent-chat-panel wa-icon-button[icon="add_comment"]').click();
  await expect(page.locator(PLAIN)).not.toHaveAttribute('data-badge');
  const inWebStorage = await page.evaluate(() =>
    JSON.stringify({ ...localStorage }).includes('test.language') || JSON.stringify({ ...sessionStorage }).includes('test.language'));
  expect(inWebStorage).toBe(false);
});

for (const where of ['bubble', 'agent-page'] as const) {
  test(`screenshots: menu and badges, ${where}`, async ({ page }) => {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
    await openPanel(page);
    if (where === 'agent-page') await gotoAgentPage(page);
    await addMenus(page);
    for (const button of [PLAIN, LIVE]) {
      await page.locator(button).click({ button: 'right' });
      await page.locator(ROWS).nth(2).click();
      await expect(page.locator(button)).toHaveAttribute('data-badge', 'WWW');
      expect(await covered(page, button), button).toBeLessThanOrEqual(0.25);
      await page.locator(button).click({ button: 'right' });
      await page.locator(ROWS).nth(1).click();
      await expect(page.locator(button)).toHaveAttribute('data-badge', 'VI');
    }
    for (const theme of ['wa2-light', 'wa2-dark', 'wa1-dark']) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await chooseTheme(page, theme);
      // agent-page rebuilds its attachmentProviders on a theme change.
      if ((await page.locator(PLAIN).count()) === 0) await addMenus(page);
      const widths = where === 'bubble' ? [1280, 400] : [1280, 900];
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        for (const [name, button] of [['icon', PLAIN], ['live', LIVE]]) {
          await page.locator(button).click({ button: 'right' });
          await expect(page.locator(ROWS)).toHaveCount(3);
          const btnBox = (await page.locator(button).boundingBox())!;
          const panelBox = (await page.locator('agent-chat-panel:visible').boundingBox())!;
          const menuRect = await page.locator('agent-chat-panel .wa-attach-menu md-menu:visible').evaluate(async (md) => {
            const surface = md.shadowRoot!.querySelector<HTMLElement>('.menu')!;
            // Wait until the menu surface has settled and is opaque.
            for (let i = 0; i < 30; i++) {
              const s = getComputedStyle(surface);
              if (s.display !== 'none' && Number(s.opacity) === 1 && surface.getBoundingClientRect().height > 100) break;
              await new Promise((r) => requestAnimationFrame(r));
            }
            return surface.getBoundingClientRect().toJSON();
          });
          // Does not cover the button: bottom <= btn.top (above) or top >= btn.bottom (below).
          const above = menuRect.bottom <= btnBox.y + 8;
          const below = menuRect.top >= btnBox.y + btnBox.height - 8;
          expect(above || below, `${where} ${name} ${theme} ${width}: menu vertical ${JSON.stringify(menuRect)} vs btn ${JSON.stringify(btnBox)}`).toBe(true);
          // Aligned to the button's left edge or right edge (tolerance 8 px).
          const leftAligned = Math.abs(menuRect.left - btnBox.x) <= 8;
          const rightAligned = Math.abs(menuRect.right - (btnBox.x + btnBox.width)) <= 8;
          expect(leftAligned || rightAligned, `${where} ${name} ${theme} ${width}: menu horizontal ${JSON.stringify(menuRect)} vs btn ${JSON.stringify(btnBox)}`).toBe(true);
          // Check mark contrast against the menu surface must be >= 4.5:1.
          const checkMetrics = await page.locator('agent-chat-panel .wa-attach-menu md-menu:visible').evaluate((md) => {
            const parseRgb = (s: string): [number, number, number] => {
              const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
              return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
            };
            const lum = ([r, g, b]: [number, number, number]) => {
              const f = (c: number) => {
                const v = c / 255;
                return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
              };
              return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
            };
            const surface = md.shadowRoot!.querySelector<HTMLElement>('.menu')!;
            const svg = md.querySelector<SVGElement>('.wa-menu-check svg')!;
            const item = svg.closest('md-menu-item') as HTMLElement;
            const bgCandidates = [
              item.shadowRoot?.querySelector<HTMLElement>('.list-item'),
              item,
              md.shadowRoot?.querySelector<HTMLElement>('.items'),
              surface,
              md,
            ].filter(Boolean) as HTMLElement[];
            let bgStr = 'rgb(255, 255, 255)';
            for (const el of bgCandidates) {
              const c = getComputedStyle(el).backgroundColor;
              if (c && c !== 'transparent' && !c.endsWith(', 0)')) { bgStr = c; break; }
            }
            const fg = parseRgb(getComputedStyle(svg).color);
            const bg = parseRgb(bgStr);
            const l1 = Math.max(lum(fg), lum(bg));
            const l2 = Math.min(lum(fg), lum(bg));
            return {
              contrast: (l1 + 0.05) / (l2 + 0.05),
              width: svg.getBoundingClientRect().width,
              fg: getComputedStyle(svg).color,
              bg: bgStr,
            };
          });
          expect(checkMetrics.contrast, `${where} ${name} ${theme} ${width}: check contrast ${JSON.stringify(checkMetrics)}`).toBeGreaterThanOrEqual(4.5);
          expect(checkMetrics.width, `${where} ${name} ${theme} ${width}: check size ${checkMetrics.width}`).toBeGreaterThanOrEqual(18);
          for (const row of await page.locator(ROWS).all()) {
            const box = (await row.boundingBox())!;
            if (where === 'bubble' && width === 400) {
              // cat-store's bubble panel is wider than 400 px; check the menu stays inside the panel.
              expect(box.x).toBeGreaterThanOrEqual(panelBox.x);
              expect(box.x + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
            } else {
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(width);
            }
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.y + box.height).toBeLessThanOrEqual(800);
          }
          await page.screenshot({ path: path.join(ARTIFACTS_DIR, `context-menu-${where}-${name}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          await expect(page.locator(ROWS)).toHaveCount(0);
        }
      }
    }
  });
}
