import { test, expect } from './fixtures';
import { openPanel } from './helpers';
test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');


// The provider buttons of the composer wrap to a second row when there is no
// room. The end group (usage ring, Send) stays whole at the right end of the
// last row. At 400 and 320 px every button of the panel header and of the
// composer is inside the window, and the element at its centre is that button.

type Report = {
  outside: string[];
  covered: string[];
  rows: number;
  endOnLastRow: boolean;
  endAtRight: boolean;
  sendWidth: number;
  count: number;
};

/** Runs in the page. `count` provider buttons; the last one has a badge and a progress ring. */
async function measure(page: import('@playwright/test').Page, count: number): Promise<Report> {
  return page.evaluate(async (n) => {
    const findPanel = (root: ParentNode): HTMLElement | null => {
      for (const el of Array.from(root.querySelectorAll('*'))) {
        if (el.localName === 'agent-chat-panel') return el as HTMLElement;
        if (el.shadowRoot) { const f = findPanel(el.shadowRoot); if (f) return f; }
      }
      return null;
    };
    const panel = findPanel(document) as HTMLElement & { attachmentProviders: unknown[]; updateComplete: Promise<unknown> };
    const providers = Array.from({ length: n }, (_, i) => ({
      id: `p${i}`, label: `Tool ${i}`, icon: 'mic', pick: () => {},
      hasPending: () => false, onUserPrompt: () => undefined,
      view: () => (i === n - 1 ? { badge: 'VI', progress: 40 } : {}),
      subscribe: () => () => {},
    }));
    (panel as unknown as { imageInput: boolean }).imageInput = false;
    panel.attachmentProviders = providers;
    await panel.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const deepAt = (x: number, y: number): Element | null => {
      let el = document.elementFromPoint(x, y);
      while (el && el.shadowRoot) {
        const inner = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el;
    };
    const belongs = (el: Element | null, btn: Element): boolean => {
      let cur: Node | null = el;
      while (cur) {
        if (cur === btn) return true;
        cur = cur.parentNode ?? (cur as ShadowRoot).host ?? null;
      }
      return false;
    };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const outside: string[] = [];
    const covered: string[] = [];
    const buttons = Array.from(panel.querySelectorAll<HTMLElement>('wa-icon-button'));
    for (const b of buttons) {
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (getComputedStyle(b).opacity === '0') continue; // shown on hover only
      const name = b.getAttribute('data-attachment-provider') ?? b.getAttribute('label') ?? (b.id || b.className || '?');
      if (r.left < 0 || r.top < 0 || r.right > vw || r.bottom > vh) outside.push(name);
      const hit = deepAt(r.left + r.width / 2, r.top + r.height / 2);
      if (!belongs(hit, b)) covered.push(`${name} -> ${hit?.localName}`);
    }
    const controls = panel.querySelector('.composer-controls') as HTMLElement;
    const end = controls.querySelector('.composer-end') as HTMLElement;
    const provs = Array.from(controls.querySelectorAll<HTMLElement>('[data-attachment-provider]'));
    const tops = new Set(provs.map((p) => Math.round(p.getBoundingClientRect().top)));
    const endRect = end.getBoundingClientRect();
    const ctrlRect = controls.getBoundingClientRect();
    const lastProvTop = Math.max(...provs.map((p) => p.getBoundingClientRect().top), -1);
    const send = end.lastElementChild as HTMLElement;
    return {
      outside, covered,
      rows: tops.size,
      endOnLastRow: endRect.bottom >= lastProvTop + 1 && endRect.top >= lastProvTop - 1,
      endAtRight: Math.abs(endRect.right - ctrlRect.right) <= 1,
      sendWidth: send.getBoundingClientRect().width,
      count: provs.length,
    };
  }, count);
}

test.describe('the composer row on a narrow panel', () => {
  for (const [width, providers] of [[480, 1], [480, 6], [360, 6], [360, 9], [280, 6], [280, 9]] as const) {
    test(`${providers} provider buttons at a panel width of ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await openPanel(page);
      await page.evaluate((w) => document.documentElement.style.setProperty('--web-agent-panel-width', `${w}px`), width);
      const r = await measure(page, providers);
      expect(r.count).toBeGreaterThanOrEqual(providers); // the image button may come in addition
      expect(r.outside).toEqual([]);
      expect(r.covered).toEqual([]);
      expect(r.endOnLastRow).toBe(true);
      expect(r.endAtRight).toBe(true);
      expect(r.sendWidth).toBeGreaterThan(20);
      if (width === 480 && providers === 1) expect(r.rows).toBe(1);
      if (width === 280 && providers === 9) expect(r.rows).toBeGreaterThan(1);
    });
  }

  for (const width of [400, 320]) {
    test(`at a window of ${width}px every button of the header and the composer is reachable`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await openPanel(page);
      const r = await measure(page, 6);
      expect(r.outside).toEqual([]);
      expect(r.covered).toEqual([]);
      expect(r.endAtRight).toBe(true);
    });
  }
});
