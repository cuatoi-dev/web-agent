import { test as base, chromium, expect as baseExpect, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION = path.resolve(HERE, "../dist");

/** Chrome derives an unpacked extension's ID from the SHA-256 of its absolute
 *  folder path: the first 32 hex characters, each mapped 0-f to a-p. The
 *  manifest has no `key`, so this ID is known before the service worker starts. */
export function extensionIdFor(dir: string): string {
  const hex = createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 32);
  return [...hex].map((c) => String.fromCharCode("a".charCodeAt(0) + parseInt(c, 16))).join("");
}

export const EXTENSION_ID = extensionIdFor(EXTENSION);

/** The extension's service worker. Waits at most 30 s so a worker that never
 *  starts fails with a clear message instead of using up the test timeout. */
export async function extensionWorker(context: BrowserContext): Promise<Worker> {
  const [existing] = context.serviceWorkers();
  if (existing) return existing;
  try {
    return await context.waitForEvent("serviceworker", { timeout: 30_000 });
  } catch {
    throw new Error("the extension service worker did not start within 30 s");
  }
}

/** The tab id for a URL, read from the extension's service worker. Module
 *  code, not an `evaluate` callback, so importing it is safe — only the
 *  inner arrow passed to `worker.evaluate` is serialized. */
export async function getTabId(worker: Worker, url: string): Promise<number> {
  const id = await worker.evaluate(async (u: string) => {
    const tabs = await chrome.tabs.query({ url: u });
    return tabs[0]?.id;
  }, url);
  if (typeof id !== "number") throw new Error(`no tab found for ${url}`);
  return id;
}

/** Opens the options page and waits until its async init has finished.
 *
 *  `init()` paints `#model-count` last, in the same synchronous
 *  block that fills the theme value. It runs even though the Models panel
 *  starts hidden, so "the count line has text" guarantees the whole page is
 *  populated. Without this wait a `fill()` or a value read that follows
 *  `goto()` races the init and is overwritten by it. */
export async function openOptions(page: Page, extensionId: string): Promise<void> {
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await optionsReady(page);
}

/** The same wait, for a `page.reload()` that re-runs the init. */
export async function optionsReady(page: Page): Promise<void> {
  await baseExpect(page.locator("#model-count")).toHaveText(/^Enabled \d+\/\d+$/, { timeout: 15_000 });
}

export const test = base.extend<{ context: BrowserContext; extensionId: string }>({
  context: async ({ browserName }, use) => {
    // Playwright's own fixture registration reads the first parameter's
    // source text and requires it to look like a non-empty, non-rest
    // object-destructuring pattern (verified 2026-09-01 against
    // playwright/lib/common/fixtures.js — a bare `_` and a rest element
    // (`{ ...x }`) both fail its runtime check even though both type-check).
    // `browserName` is a real built-in worker fixture this test never reads;
    // destructuring it satisfies both that check and `no-empty-pattern`.
    void browserName;
    // `channel: "chromium"` is what allows an extension to run headless.
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ browserName }, use) => {
    // `browserName` satisfies Playwright's non-empty destructuring check, the
    // same reason the context fixture above uses it.
    void browserName;
    await use(EXTENSION_ID);
  },
});

export const expect = test.expect;
