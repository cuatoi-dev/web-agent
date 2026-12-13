import { test as base, chromium, expect, type BrowserContext, type Page, type Route } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import { openOptions } from "./extension.fixture";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(HERE, "../dist");
const TEMP_DIR = path.resolve(HERE, "../temp/e2e-extensions");
const MOCK = "http://localhost:10040/mcp-mock";
const BRAND_URL = `${MOCK}/orders`;
const MINE_URL = `${MOCK}/ok`;
const DENIED = "Permission to reach this endpoint was not granted.";
const LOCKED_NOTE =
  "Your organization manages the MCP servers. You can set a key, and choose servers and tools for each agent.";

interface Brand {
  agents: { id: string; mcp: Record<string, unknown> }[];
  options: Record<string, unknown>;
  mcp: unknown[];
}

/** A copy of the built extension whose brand has one MCP server, "orders",
 *  used by Chromagent. */
async function patchedExtension(name: string, options: Record<string, unknown> = {}): Promise<string> {
  const dir = path.join(TEMP_DIR, name);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.cp(EXT, dir, { recursive: true });
  const file = path.join(dir, "brand.json");
  const brand = JSON.parse(await fs.readFile(file, "utf8")) as Brand;
  brand.mcp = [{ name: "orders", description: "Orders", url: BRAND_URL, required: false, apiKey: "brand-key" }];
  brand.options = { ...brand.options, ...options };
  for (const agent of brand.agents) {
    if (agent.id === "chromagent") agent.mcp = { orders: { tools: "*", excludeTools: [] } };
  }
  await fs.writeFile(file, JSON.stringify(brand, null, 2));
  return dir;
}

interface Extension {
  context: BrowserContext;
  extensionId: string;
}

const test = base.extend<{ brandOptions: Record<string, unknown>; extension: Extension }>({
  brandOptions: [{}, { option: true }],
  extension: async ({ brandOptions }, use, testInfo) => {
    const dir = await patchedExtension(`mcp-tab-${testInfo.workerIndex}-${testInfo.testId}`, brandOptions);
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    });
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent("serviceworker");
    await use({ context, extensionId: worker.url().split("/")[2] });
    await context.close();
    await fs.rm(dir, { recursive: true, force: true });
  },
});

/** A Streamable HTTP MCP server with two tools. `/bad` answers 401. Returns the
 *  request headers of every call, newest last. */
async function mockMcp(page: Page): Promise<Record<string, string>[]> {
  const seen: Record<string, string>[] = [];
  await page.route(`${MOCK}/**`, async (route: Route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fulfill({ status: 405 });
    if (request.url().endsWith("/bad")) return route.fulfill({ status: 401, body: "Unauthorized" });
    seen.push(await request.allHeaders());
    const message = request.postDataJSON() as { id?: number; method: string; params?: { protocolVersion?: string } };
    if (message.id === undefined) return route.fulfill({ status: 202 });
    const result =
      message.method === "initialize"
        ? {
            protocolVersion: message.params?.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: "mock", version: "1" },
          }
        : {
            tools: ["place_order", "get_order"].map((name) => ({ name, inputSchema: { type: "object" } })),
          };
    return route.fulfill({ json: { jsonrpc: "2.0", id: message.id, result } });
  });
  return seen;
}

async function openMcpTab({ context, extensionId }: Extension) {
  const page = await context.newPage();
  const seen = await mockMcp(page);
  await openOptions(page, extensionId);
  await page.locator("#tab-btn-mcp").click();
  await expect(page.locator('[data-mcp-name="orders"]')).toBeVisible();
  return { page, seen };
}

const stored = (page: Page) =>
  page.evaluate(async () => {
    const got = await chrome.storage.local.get("mcpServers");
    return (got.mcpServers ?? []) as { name: string; apiKey: string; description: string }[];
  });

async function saveBrandKey(page: Page, key: string): Promise<void> {
  await page.locator('[data-mcp-name="orders"] .mcp-key-btn').click();
  const dialog = page.locator("#mcp-key-dialog");
  await expect(dialog.locator("input")).toHaveValue("");
  await expect(dialog).toContainText("Leave empty to use the brand's key.");
  await dialog.locator("input").fill(key);
  await dialog.locator(".dialog-save-btn").click();
  await expect(dialog).toHaveCount(0);
}

test("M1: brand and user rows, Test, validation, Add, sealed key, Edit, Delete", async ({ extension }) => {
  const { page, seen } = await openMcpTab(extension);
  const brandRow = page.locator('[data-mcp-name="orders"]');
  await expect(brandRow.locator(".pill")).toHaveText("Brand");
  await expect(brandRow).toContainText(`${BRAND_URL} · Key: brand default`);
  await expect(brandRow).toContainText("Used by: Chromagent");
  await expect(brandRow.locator("button")).toHaveText(["Test", "Key"]);
  await brandRow.locator(".mcp-test-row-btn").click();
  await expect(brandRow.locator(".mcp-result.ok")).toHaveText("Connected: 2 tools (place_order, get_order)");

  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-url").fill("ftp://bad");
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog.locator("#mcp-name-error")).toHaveText("Enter a name.");
  await expect(dialog.locator("#mcp-url-error")).toHaveText("Enter a URL that starts with http:// or https://.");
  await dialog.locator("#mcp-name").fill("orders");
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog.locator("#mcp-name-error")).toHaveText("A server with this name already exists.");
  expect(await stored(page)).toEqual([]);

  await dialog.locator("#mcp-name").fill("my-notes");
  await dialog.locator("#mcp-url").fill(`${MOCK}/bad`);
  await dialog.locator(".mcp-test-btn").click();
  await expect(dialog.locator(".mcp-result.fail")).toHaveText(/^Could not connect: .*Check the URL and the key\.$/s);

  await dialog.locator("#mcp-url").fill(MINE_URL);
  await dialog.locator("#mcp-api-key").fill("secret-key");
  await dialog.locator(".mcp-add-header-btn").click();
  await dialog.locator(".mcp-header-name").fill("X-Team");
  await dialog.locator(".mcp-header-value").fill("qa");
  await dialog.locator(".mcp-test-btn").click();
  await expect(dialog.locator(".mcp-result.ok")).toHaveText("Connected: 2 tools (place_order, get_order)");
  expect(seen.at(-1)).toMatchObject({ authorization: "Bearer secret-key", "x-team": "qa" });
  await dialog.locator(".mcp-save-btn").click();

  const mine = page.locator('[data-mcp-name="my-notes"]');
  await expect(mine.locator(".pill")).toHaveText("Mine");
  await expect(mine).toContainText("Key: set by you");
  await expect(mine).toContainText("Used by: no agent yet");
  await expect(mine.locator("button")).toHaveText(["Test", "Edit", "Delete"]);
  expect((await stored(page))[0].apiKey).toMatch(/^enc:v1:/);

  await mine.locator(".mcp-edit-btn").click();
  await expect(dialog.locator("#mcp-api-key")).toHaveValue("secret-key");
  await dialog.locator("#mcp-desc").fill("Team notes");
  await dialog.locator("#mcp-url").fill(`${MOCK}/ok2`);
  await dialog.locator(".mcp-save-btn").click();
  await expect(mine).toContainText(`${MOCK}/ok2`);
  await page.reload();
  await page.locator("#tab-btn-mcp").click();
  await expect(mine).toContainText(`${MOCK}/ok2`);
  expect((await stored(page))[0].description).toBe("Team notes");

  await mine.locator(".mcp-delete-btn").click();
  await expect(mine).toHaveCount(0);
  expect(await stored(page)).toEqual([]);
});

test("M2: a denied permission shows the error and saves nothing", async ({ extension }) => {
  const { page } = await openMcpTab(extension);
  await page.evaluate(() => {
    chrome.permissions.request = () => Promise.resolve(false);
  });
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("my-notes");
  await dialog.locator("#mcp-url").fill(MINE_URL);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog.locator("#mcp-url-error")).toHaveText(DENIED);
  await expect(dialog).toBeVisible();
  expect(await stored(page)).toEqual([]);
});

test("M3: the side panel sends the user's key for a brand server", async ({ extension }) => {
  const { page } = await openMcpTab(extension);
  const row = page.locator('[data-mcp-name="orders"]');
  await saveBrandKey(page, "override-key");
  await expect(row).toContainText("Key: set by you");

  const panel = await extension.context.newPage();
  const seen = await mockMcp(panel);
  await panel.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = () => ({ text: "Mock response." });
  });
  await panel.goto(`chrome-extension://${extension.extensionId}/sidepanel.html`);
  const input = panel.locator("agent-chat-panel #input");
  await input.click();
  await panel.keyboard.type("hello");
  await panel.keyboard.press("Enter");
  await expect.poll(() => seen.at(-1)?.authorization).toBe("Bearer override-key");

  await page.bringToFront();
  await saveBrandKey(page, "");
  await expect(row).toContainText("Key: brand default");
});

test.describe("lockMcp", () => {
  test.use({ brandOptions: { lockMcp: true } });

  test("M4: Add is disabled, the note shows, Key still works", async ({ extension }) => {
    const { page } = await openMcpTab(extension);
    await expect(page.locator("#add-mcp-btn")).toBeDisabled();
    await expect(page.locator("#add-mcp-btn")).toHaveAttribute("title", "Your organization manages MCP servers");
    await expect(page.locator("#mcp-note")).toHaveText(LOCKED_NOTE);
    await saveBrandKey(page, "locked-key");
    await expect(page.locator('[data-mcp-name="orders"]')).toContainText("Key: set by you");
  });
});
