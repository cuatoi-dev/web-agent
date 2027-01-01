import { test, expect } from './fixtures';

const SOURCE = '#/whisper/dictation-setup';
const TARGET_HASH = '#/whisper/dictation-setup#3-set-the-response-headers';

async function expectHeadingBelowHeader(
  page: import('@playwright/test').Page,
  id: string,
) {
  await expect.poll(async () => page.evaluate((sectionId) => {
    const heading = [...document.querySelectorAll('docs-app article h1,docs-app article h2,docs-app article h3,docs-app article h4,docs-app article h5,docs-app article h6')]
      .find(h => h.id === sectionId) as HTMLElement | undefined;
    if (!heading) return false;
    const hb = document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0;
    const r = heading.getBoundingClientRect();
    return r.top >= hb && r.top < window.innerHeight && r.bottom <= window.innerHeight;
  }, id)).toBe(true);
  expect(await page.evaluate((sectionId) => {
    const heading = [...document.querySelectorAll('docs-app article h1,docs-app article h2,docs-app article h3,docs-app article h4,docs-app article h5,docs-app article h6')]
      .find(h => h.id === sectionId) as HTMLElement | undefined;
    return heading?.getAttribute('tabindex');
  }, id)).toBe('-1');
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(id);
}

test('in-page step 3 click scrolls to the heading without fetching again', async ({ page }) => {
  let mdRequests = 0;
  page.on('request', req => {
    if (req.url().includes('/content/whisper/dictation-setup.md')) mdRequests += 1;
  });
  await page.goto(SOURCE, { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="dictation-setup"]')).toBeVisible();
  expect(mdRequests).toBe(1);
  await page.locator('docs-app article a[href="#/whisper/dictation-setup#3-set-the-response-headers"]').first().click();
  await expect(page).toHaveURL(new RegExp(`${TARGET_HASH}$`));
  await expectHeadingBelowHeader(page, '3-set-the-response-headers');
  expect(mdRequests).toBe(1);
  const text = await page.locator('docs-app article h2[id="3-set-the-response-headers"]').textContent();
  expect(text?.trim()).toBe('3. Set the response headers');
});

test('cross-page agent-voice link opens the dictation heading, also in a new tab', async ({ page }) => {
  await page.goto('#/whisper/agent-voice', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="agent-voice"]')).toBeVisible();
  await page.locator('docs-app article a[href="#/whisper/dictation-setup#3-set-the-response-headers"]').first().click();
  await expect(page.locator('docs-app article[data-slug="dictation-setup"]')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${TARGET_HASH}$`));
  await expectHeadingBelowHeader(page, '3-set-the-response-headers');
  const url = page.url();
  const tab = await page.context().newPage();
  try {
    await tab.goto(url, { waitUntil: 'networkidle' });
    await expect(tab.locator('docs-app article[data-slug="dictation-setup"]')).toBeVisible();
    await expect(tab).toHaveURL(new RegExp(`${TARGET_HASH}$`));
    await expectHeadingBelowHeader(tab, '3-set-the-response-headers');
  } finally {
    await tab.close();
  }
});

test('back returns to the page before', async ({ page }) => {
  await page.goto('#/whisper/agent-voice', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="agent-voice"]')).toBeVisible();
  await page.locator('docs-app article a[href="#/whisper/dictation-setup#3-set-the-response-headers"]').first().click();
  await expect(page.locator('docs-app article[data-slug="dictation-setup"]')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/whisper\/agent-voice$/);
  await expect(page.locator('docs-app article[data-slug="agent-voice"]')).toBeVisible();
});

test('a second click on the same link scrolls there again', async ({ page }) => {
  await page.goto(SOURCE, { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="dictation-setup"]')).toBeVisible();
  const link = page.locator('docs-app article a[href="#/whisper/dictation-setup#3-set-the-response-headers"]').first();
  await link.click();
  await expectHeadingBelowHeader(page, '3-set-the-response-headers');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${TARGET_HASH}$`));
  await expectHeadingBelowHeader(page, '3-set-the-response-headers');
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('equal headings get x and x-1 ids', async ({ page }) => {
  await page.goto('#/guides/showcase', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="showcase"]')).toBeVisible();
  await expect(page.locator('docs-app article #textarea')).toHaveText('Textarea');
  await expect(page.locator('docs-app article #textarea-1')).toHaveText('Textarea');
  await expect(page.locator('docs-app article #tooltip')).toHaveText('Tooltip');
  await expect(page.locator('docs-app article #tooltip-1')).toHaveText('Tooltip');

  await page.goto('#/beercss/settings', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="settings"]')).toBeVisible();
  for (const id of ['variables', 'variables-1', 'variables-2', 'variables-3', 'variables-4']) {
    await expect(page.locator(`docs-app article #${id}`)).toBeVisible();
  }
});

test('at 400 px the side menu is hidden, the drawer reaches every page, and the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await page.goto(SOURCE, { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="dictation-setup"]')).toBeVisible();
  await expect(page.locator('docs-app .side-nav')).toBeHidden();
  const noSidewaysScroll = async () => {
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  };
  await noSidewaysScroll();

  const entries = await page.evaluate(async () => {
    const res = await fetch('md-index.json');
    return (await res.json()) as Array<{ folder: string; slug: string }>;
  });
  expect(entries.length).toBeGreaterThan(0);
  await page.locator('header button.responsive-nav-trigger').click();
  const drawer = page.locator('#sidebar');
  await expect(drawer).toHaveClass(/active/);
  for (const entry of entries) {
    await expect(drawer.locator(`a[href="#/${entry.folder}/${entry.slug}"]`)).toHaveCount(1);
  }
  await drawer.locator('a[href="#/guides/theming"]').click();
  await expect(page).toHaveURL(/#\/guides\/theming$/);
  await expect(page.locator('docs-app article[data-slug="theming"]')).toBeVisible();
  await expect(drawer).not.toHaveClass(/active/);
  await noSidewaysScroll();

  await page.locator('docs-app article a[href="#/guides/theming#level-1-web-agent-design-tokens"]').first().click();
  await expectHeadingBelowHeader(page, 'level-1-web-agent-design-tokens');
  await noSidewaysScroll();
});

test('a wrong section opens the page at the top with one warning', async ({ page }) => {
  const allWarnings: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'warning') allWarnings.push(msg.text());
  });
  await page.goto('#/whisper/dictation-setup#no-such-section', { waitUntil: 'networkidle' });
  await expect(page.locator('docs-app article[data-slug="dictation-setup"]')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const appWarnings = () => allWarnings.filter(w => w.includes('[docs-site]'));
  await expect.poll(() => appWarnings().length).toBe(1);
  expect(appWarnings()[0]).toContain('whisper/dictation-setup');
  expect(appWarnings()[0]).toContain('no-such-section');
});

test('two routes in quick order keep the last one', async ({ page }) => {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/content/core/tools.md', async route => {
    await gate;
    await route.continue();
  });
  await page.goto('#/core/tools');
  await page.evaluate(() => { location.hash = '#/guides/architecture'; });
  await expect(page.locator('docs-app article[data-slug="architecture"]')).toBeVisible();
  release();
  await page.waitForTimeout(500);
  await expect(page.locator('docs-app article[data-slug="architecture"]')).toBeVisible();
  const text = await page.locator('docs-app article').innerText();
  expect(text).not.toContain('The calc tool');
});

test('every section link in every page opens its heading', async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto('', { waitUntil: 'networkidle' });
  const entries = await page.evaluate(async () => {
    const res = await fetch('md-index.json');
    return (await res.json()) as Array<{ folder: string; slug: string }>;
  });
  expect(entries.length).toBeGreaterThan(0);

  let total = 0;
  let passed = 0;
  let sectionLinks = 0;

  for (const entry of entries) {
    const route = `#/${entry.folder}/${entry.slug}`;
    await page.goto(route, { waitUntil: 'networkidle' });
    await expect(page.locator(`docs-app article[data-slug="${entry.slug}"]`)).toBeVisible();

    const hrefs = await page.evaluate(() => {
      const article = document.querySelector('docs-app article');
      if (!article) return [];
      const anchors = [...article.querySelectorAll('a[href]')] as HTMLAnchorElement[];
      const bad = anchors.filter(a => {
        const href = a.getAttribute('href') ?? '';
        return href.startsWith('#') && !href.startsWith('#/');
      });
      if (bad.length > 0) {
        throw new Error(`Unrewritten in-page link(s) on ${location.hash}: ${bad.map(a => a.getAttribute('href')).join(', ')}`);
      }
      return anchors
        .map(a => a.getAttribute('href') ?? '')
        .filter(href => /^#\/[^#]+\/[^#]+#/.test(href));
    });

    for (const href of hrefs) {
      sectionLinks += 1;
      const sectionAt = href.lastIndexOf('#');
      const rawId = href.slice(sectionAt + 1);
      let id = rawId;
      try {
        id = decodeURIComponent(rawId);
      } catch {
        id = rawId;
      }

      await page.goto(route, { waitUntil: 'networkidle' });
      await expect(page.locator(`docs-app article[data-slug="${entry.slug}"]`)).toBeVisible();
      const link = page.locator(`docs-app article a[href="${href}"]`).first();
      await expect(link).toBeVisible();
      await link.click();

      total += 1;
      const ok = await expect.poll(async () => page.evaluate((sectionId) => {
        const article = document.querySelector('docs-app article');
        if (!article) return false;
        const heading = [...article.querySelectorAll('h1,h2,h3,h4,h5,h6')]
          .find(h => h.id === sectionId) as HTMLElement | undefined;
        if (!heading) return false;
        const hb = document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0;
        const r = heading.getBoundingClientRect();
        return r.top >= hb && r.top < window.innerHeight && r.bottom <= window.innerHeight;
      }, id), { message: `heading "${id}" for ${href} from ${route}` }).toBe(true).then(() => true).catch(() => false);
      if (ok) passed += 1;
      expect(ok, `heading "${id}" not below the header after clicking ${href} on ${route}`).toBe(true);
    }
  }

  console.log(`LIVE PROOF section links: ${passed}/${total}`);
  expect(sectionLinks).toBeGreaterThan(0);
  expect(total).toBe(sectionLinks);
  expect(passed).toBe(total);
});
