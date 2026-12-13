import { test as base, chromium, expect, type BrowserContext, type Page, type Route } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import { openOptions } from "./extension.fixture";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(HERE, "../dist");
const TEMP_DIR = path.resolve(HERE, "../temp/e2e-extensions");
const MOCK = "http://localhost:10040/mcp-mock";
const ORDERS = `${MOCK}/orders`;
const CATALOG = `${MOCK}/catalog`;
const CRM = `${MOCK}/bad`;

interface Brand {
  agents: { id: string; mcp: Record<string, unknown> }[];
  options: Record<string, unknown>;
  mcp: unknown[];
}

/** A copy of the built extension whose brand has the three servers above;
 *  chromagent names `orders`, tesagent names nothing. */
async function patchedExtension(name: string, withServers = true): Promise<string> {
  const dir = path.join(TEMP_DIR, name);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.cp(EXT, dir, { recursive: true });
  const file = path.join(dir, "brand.json");
  const brand = JSON.parse(await fs.readFile(file, "utf8")) as Brand;
  if (withServers) {
    brand.mcp = [
      { name: "orders", description: "Orders", url: ORDERS, required: false },
      { name: "catalog", description: "Catalog", url: CATALOG, required: false },
      { name: "crm", description: "CRM", url: CRM, required: false },
    ];
    for (const agent of brand.agents) {
      if (agent.id === "chromagent") agent.mcp = { orders: { tools: "*", excludeTools: [] } };
      else agent.mcp = {};
    }
  } else {
    brand.mcp = [];
    for (const agent of brand.agents) agent.mcp = {};
  }
  await fs.writeFile(file, JSON.stringify(brand, null, 2));
  return dir;
}

interface Extension {
  context: BrowserContext;
  extensionId: string;
}

const test = base.extend<{ withServers: boolean; extension: Extension }>({
  withServers: [true, { option: true }],
  extension: async ({ withServers }, use, testInfo) => {
    const dir = await patchedExtension(`agent-mcp-${testInfo.workerIndex}-${testInfo.testId}`, withServers);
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

/** Streamable HTTP mock: tool list per URL path. `/bad` answers 401. */
async function mockMcp(page: Page): Promise<void> {
  await page.route(`${MOCK}/**`, async (route: Route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fulfill({ status: 405 });
    if (request.url().endsWith("/bad")) return route.fulfill({ status: 401, body: "Unauthorized" });
    const message = request.postDataJSON() as { id?: number; method: string; params?: { protocolVersion?: string } };
    if (message.id === undefined) return route.fulfill({ status: 202 });
    const tools = request.url().endsWith("/catalog")
      ? ["search_products", "get_product", "delete_product"]
      : ["place_order", "get_order"];
    const result = message.method === "initialize"
      ? { protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "mock", version: "1" } }
      : { tools: tools.map((toolName) => ({ name: toolName, inputSchema: { type: "object" } })) };
    return route.fulfill({ json: { jsonrpc: "2.0", id: message.id, result } });
  });
}

async function openAgentsTab({ context, extensionId }: Extension): Promise<Page> {
  const page = await context.newPage();
  await mockMcp(page);
  await openOptions(page, extensionId);
  await page.locator("#tab-btn-agents").click();
  await expect(page.locator('[data-agent-id="chromagent"]')).toBeVisible();
  return page;
}

const getStorage = (page: Page, keys: string[]) =>
  page.evaluate((k) => chrome.storage.local.get(k), keys);

test("AM1: brand agent with brand mcp opens ticked with All tools and disabled tool boxes", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  const orders = page.locator('.edit-mcp [data-mcp-name="orders"]');
  await expect(orders).toHaveAttribute("data-mcp-kind", "brand");
  await expect(orders.locator(".mcp-badge")).toHaveText("Brand");
  await expect(orders.locator(".mcp-srv-check")).toBeChecked();
  await expect(orders.locator(".mcp-all")).toBeChecked();
  await expect(orders.locator('input[data-tool="place_order"]')).toBeChecked();
  await expect(orders.locator('input[data-tool="place_order"]')).toBeDisabled();
  await expect(orders.locator('input[data-tool="get_order"]')).toBeChecked();
  await expect(orders.locator('input[data-tool="get_order"]')).toBeDisabled();

  const catalog = page.locator('.edit-mcp [data-mcp-name="catalog"]');
  await expect(catalog.locator(".mcp-srv-check")).not.toBeChecked();
  await expect(catalog.locator("input[data-tool]")).toHaveCount(0);
  await expect(page.locator('.edit-mcp [data-mcp-name="crm"] .mcp-srv-check')).not.toBeChecked();
});

test("AM2: ticking a server, turning All tools off, and keeping two tools saves exact list", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  const catalog = page.locator('.edit-mcp [data-mcp-name="catalog"]');
  await catalog.locator(".mcp-srv-check").check();
  await expect(catalog.locator('input[data-tool="delete_product"]')).toBeVisible();
  await catalog.locator(".mcp-all").uncheck();
  await expect(catalog.locator('input[data-tool="search_products"]')).toBeChecked();
  await expect(catalog.locator('input[data-tool="get_product"]')).toBeChecked();
  await expect(catalog.locator('input[data-tool="delete_product"]')).toBeChecked();
  await catalog.locator('input[data-tool="delete_product"]').uncheck();
  await page.locator('[data-agent-id="chromagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="chromagent"] .edit-body')).toHaveCount(0);

  const got = await getStorage(page, ["agentEdits"]);
  const edits = got.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits.chromagent.mcp.catalog).toEqual({
    tools: ["search_products", "get_product"],
    excludeTools: [],
  });
  expect(edits.chromagent.mcp.orders).toEqual({ tools: "*", excludeTools: [] });
});

test("AM3: saving with All tools off and no tool ticked shows error and writes nothing", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  const catalog = page.locator('.edit-mcp [data-mcp-name="catalog"]');
  await catalog.locator(".mcp-srv-check").check();
  await expect(catalog.locator('input[data-tool="delete_product"]')).toBeVisible();
  await catalog.locator(".mcp-all").uncheck();
  for (const tool of ["search_products", "get_product", "delete_product"]) {
    await catalog.locator(`input[data-tool="${tool}"]`).uncheck();
  }
  await page.locator('[data-agent-id="chromagent"] .save-btn').click();
  await expect(page.locator("#edit-chromagent-mcp-error")).toHaveText(
    "Choose at least one tool or All tools (*) for catalog.",
  );
  await expect(page.locator('[data-agent-id="chromagent"] .edit-body')).toBeVisible();
  const got = await getStorage(page, ["agentEdits"]);
  expect(got.agentEdits ?? {}).toEqual({});
});

test("AM4: unreachable server shows error, keeps choice on Save, and keeps showing after reload", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  const crm = page.locator('.edit-mcp [data-mcp-name="crm"]');
  await crm.locator(".mcp-srv-check").check();
  await expect(crm.locator(".mcp-tool-error")).toHaveText(/^Could not list tools: .*\. Your choice is kept\.$/s);
  await page.locator('[data-agent-id="chromagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="chromagent"] .edit-body')).toHaveCount(0);

  const got = await getStorage(page, ["agentEdits"]);
  const edits = got.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits.chromagent.mcp.crm).toEqual({ tools: "*", excludeTools: [] });

  await page.reload();
  await page.locator("#tab-btn-agents").click();
  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  await expect(page.locator('.edit-mcp [data-mcp-name="crm"] .mcp-srv-check')).toBeChecked();
  await expect(page.locator('.edit-mcp [data-mcp-name="crm"] .mcp-tool-error')).toHaveText(
    /^Could not list tools: .*\. Your choice is kept\.$/s,
  );
});

test("AM5 & AM6: user server reaches user agent panel, and Delete cascades to storage and fresh panel", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("my-notes");
  await dialog.locator("#mcp-url").fill(ORDERS);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await page.locator("#add-agent-btn").click();
  await page.locator("#edit-_new-displayName").fill("Notes tester");
  await page.locator("#edit-_new-description").fill("d");
  await page.locator("#edit-_new-instructions").fill("i");
  await page.locator('[data-agent-id="_new"] .save-btn').click();
  await expect(page.locator('[data-agent-id="notes-tester"]')).toBeVisible();

  await page.locator('[data-agent-id="notes-tester"] .card-edit-btn').click();
  const mine = page.locator('.edit-mcp [data-mcp-name="my-notes"]');
  await expect(mine).toHaveAttribute("data-mcp-kind", "user");
  await expect(mine.locator(".mcp-badge")).toHaveText("Mine");
  await mine.locator(".mcp-srv-check").check();
  await expect(mine.locator('input[data-tool="place_order"]')).toBeVisible();
  await page.locator('[data-agent-id="notes-tester"] .save-btn').click();
  await expect(page.locator('[data-agent-id="notes-tester"] .edit-body')).toHaveCount(0);

  const gotBefore = await getStorage(page, ["userAgents"]);
  const usersBefore = gotBefore.userAgents as { mcp: Record<string, unknown> }[];
  expect(usersBefore[0].mcp).toEqual({ "my-notes": { tools: "*", excludeTools: [] } });

  const panel1 = await extension.context.newPage();
  await mockMcp(panel1);
  await panel1.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = () => ({ text: "Mock response." });
  });
  await panel1.goto(`chrome-extension://${extension.extensionId}/sidepanel.html`);
  await panel1.locator("#agent-combo").click();
  await panel1.locator("#agent-option-notes-tester").click();
  await expect.poll(async () => panel1.evaluate(async () => {
    const p = document.querySelector("#chat agent-chat-panel:not([hidden])") as unknown as
      | { session: { initPromise: Promise<void>; availableTools(): { name: string }[] } }
      | null;
    if (!p) return [];
    await p.session.initPromise;
    return p.session.availableTools().map((t) => t.name).filter((n) => n.startsWith("my_notes_")).sort();
  })).toEqual(["my_notes_get_order", "my_notes_place_order"]);
  await panel1.close();

  // AM6: Delete my-notes on MCP tab
  await page.bringToFront();
  await page.locator("#tab-btn-mcp").click();
  await page.locator('#tab-mcp [data-mcp-name="my-notes"] .mcp-delete-btn').click();
  await expect(page.locator('#tab-mcp [data-mcp-name="my-notes"]')).toHaveCount(0);

  const gotAfter = await getStorage(page, ["mcpServers", "userAgents"]);
  expect(gotAfter.mcpServers).toEqual([]);
  const usersAfter = gotAfter.userAgents as { mcp: Record<string, unknown> }[];
  expect(usersAfter[0].mcp).toEqual({});

  const panel2 = await extension.context.newPage();
  await mockMcp(panel2);
  await panel2.addInitScript(() => {
    window.__WA_MOCK_SCRIPT__ = () => ({ text: "Mock response." });
  });
  await panel2.goto(`chrome-extension://${extension.extensionId}/sidepanel.html`);
  await panel2.locator("#agent-combo").click();
  await panel2.locator("#agent-option-notes-tester").click();
  const toolsAfter = await panel2.evaluate(async () => {
    const p = document.querySelector("#chat agent-chat-panel:not([hidden])") as unknown as
      | { session: { initPromise: Promise<void>; availableTools(): { name: string }[] } }
      | null;
    if (!p) return [];
    await p.session.initPromise;
    return p.session.availableTools().map((t) => t.name).filter((n) => n.startsWith("my_notes_"));
  });
  expect(toolsAfter).toEqual([]);
});

test("AM7: unticking brand server saves empty mcp, Reset returns to brand default", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  await page.locator('.edit-mcp [data-mcp-name="orders"] .mcp-srv-check').uncheck();
  await page.locator('[data-agent-id="chromagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="chromagent"] .edit-body')).toHaveCount(0);

  const got1 = await getStorage(page, ["agentEdits"]);
  const edits1 = got1.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits1.chromagent.mcp).toEqual({});

  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  await page.locator('[data-agent-id="chromagent"] .reset-btn').click();
  await expect(page.locator('[data-agent-id="chromagent"] .edit-body')).toHaveCount(0);

  const got2 = await getStorage(page, ["agentEdits"]);
  expect(got2.agentEdits).toEqual({});

  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  await expect(page.locator('.edit-mcp [data-mcp-name="orders"] .mcp-srv-check')).toBeChecked();
  await expect(page.locator('.edit-mcp [data-mcp-name="orders"] .mcp-all')).toBeChecked();
});

test.describe("empty MCP state", () => {
  test.use({ withServers: false });

  test("AM8: no servers shows empty message and link switches to MCP tab", async ({ extension }) => {
    const page = await openAgentsTab(extension);
    await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
    await expect(page.locator(".edit-mcp-empty")).toHaveText("No MCP servers. Add one on the MCP tab.");
    await page.locator(".edit-mcp-open").click();
    await expect(page.locator("#tab-btn-mcp")).toHaveAttribute("aria-selected", "true");
  });

  test("AM11: adding a server after empty-state link populates the still-open card", async ({ extension }) => {
    const page = await openAgentsTab(extension);
    await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
    await expect(page.locator(".edit-mcp-empty")).toBeVisible();
    await page.locator(".edit-mcp-open").click();
    await page.locator("#add-mcp-btn").click();
    const dialog = page.locator("#mcp-server-dialog");
    await dialog.locator("#mcp-name").fill("my-notes");
    await dialog.locator("#mcp-url").fill(ORDERS);
    await dialog.locator(".mcp-save-btn").click();
    await expect(dialog).toHaveCount(0);

    await page.locator("#tab-btn-agents").click();
    await expect(page.locator('[data-agent-id="chromagent"] .edit-body')).toBeVisible();
    await expect(page.locator('.edit-mcp [data-mcp-name="my-notes"]')).toBeVisible();
  });
});

test("AM9: MCP server head and tool rows have flex layout and visible spacing", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator('[data-agent-id="chromagent"] .card-edit-btn').click();
  const orders = page.locator('.edit-mcp [data-mcp-name="orders"]');
  await expect(orders.locator(".mcp-all")).toBeVisible();
  const metrics = await orders.evaluate((row) => {
    const head = row.querySelector(".mcp-srv-head")!;
    const check = row.querySelector(".mcp-srv-check")!.getBoundingClientRect();
    const name = row.querySelector(".mcp-name")!.getBoundingClientRect();
    const badge = row.querySelector(".mcp-badge")!.getBoundingClientRect();
    const tool = row.querySelector(".mcp-tool")!;
    return {
      headDisplay: getComputedStyle(head).display,
      toolDisplay: getComputedStyle(tool).display,
      toolWeight: getComputedStyle(tool).fontWeight,
      checkToName: name.left - check.right,
      nameToBadge: badge.left - name.right,
    };
  });
  expect(metrics.headDisplay).toBe("flex");
  expect(metrics.toolDisplay).toBe("flex");
  expect(metrics.toolWeight).toBe("400");
  expect(metrics.checkToName).toBeGreaterThanOrEqual(6);
  expect(metrics.nameToBadge).toBeGreaterThanOrEqual(6);
});

test("AM10: deleting a user server while an agent card is open removes it from the card and draft", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("my-notes");
  await dialog.locator("#mcp-url").fill(ORDERS);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await page.locator('[data-agent-id="tesagent"] .card-edit-btn').click();
  await page.locator('.edit-mcp [data-mcp-name="my-notes"] .mcp-srv-check').check();
  await expect(page.locator('.edit-mcp [data-mcp-name="my-notes"] input[data-tool="place_order"]')).toBeVisible();
  await page.locator('[data-agent-id="tesagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="tesagent"] .edit-body')).toHaveCount(0);

  // Reopen Tesagent, then delete my-notes on the MCP tab while Tesagent is open
  await page.locator('[data-agent-id="tesagent"] .card-edit-btn').click();
  await expect(page.locator('.edit-mcp [data-mcp-name="my-notes"] .mcp-srv-check')).toBeChecked();
  await page.locator("#tab-btn-mcp").click();
  await page.locator('#tab-mcp [data-mcp-name="my-notes"] .mcp-delete-btn').click();
  await expect(page.locator('#tab-mcp [data-mcp-name="my-notes"]')).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await expect(page.locator('[data-agent-id="tesagent"] .edit-body')).toBeVisible();
  await expect(page.locator('.edit-mcp [data-mcp-name="my-notes"]')).toHaveCount(0);

  await page.locator('[data-agent-id="tesagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="tesagent"] .edit-body')).toHaveCount(0);
  const got = await getStorage(page, ["agentEdits"]);
  expect(got.agentEdits ?? {}).toEqual({});
});

test("AM12: Used by on MCP tab updates immediately after Save and Reset without reload", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("my-notes");
  await dialog.locator("#mcp-url").fill(ORDERS);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);
  const row = page.locator('#tab-mcp [data-mcp-name="my-notes"]');
  await expect(row).toContainText("Used by: no agent yet");

  await page.locator("#tab-btn-agents").click();
  await page.locator('[data-agent-id="tesagent"] .card-edit-btn').click();
  await page.locator('.edit-mcp [data-mcp-name="my-notes"] .mcp-srv-check').check();
  await expect(page.locator('.edit-mcp [data-mcp-name="my-notes"] input[data-tool="place_order"]')).toBeVisible();
  await page.locator('[data-agent-id="tesagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="tesagent"] .edit-body')).toHaveCount(0);

  await page.locator("#tab-btn-mcp").click();
  await expect(row).toContainText("Used by: Tesagent");

  await page.locator("#tab-btn-agents").click();
  await page.locator('[data-agent-id="tesagent"] .card-edit-btn').click();
  await page.locator('.edit-mcp [data-mcp-name="my-notes"] .mcp-srv-check').uncheck();
  await page.locator('[data-agent-id="tesagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="tesagent"] .edit-body')).toHaveCount(0);

  await page.locator("#tab-btn-mcp").click();
  await expect(row).toContainText("Used by: no agent yet");
});

test("AM13: renaming a user server detaches it from every agent and drops the old name from open cards", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("catstore2");
  await dialog.locator("#mcp-url").fill(ORDERS);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await page.locator('[data-agent-id="tesagent"] .card-edit-btn').click();
  await page.locator('.edit-mcp [data-mcp-name="catstore2"] .mcp-srv-check').check();
  await expect(page.locator('.edit-mcp [data-mcp-name="catstore2"] input[data-tool="place_order"]')).toBeVisible();
  await page.locator('[data-agent-id="tesagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="tesagent"] .edit-body')).toHaveCount(0);

  // Reopen Tesagent while renaming catstore2 -> shop on the MCP tab
  await page.locator('[data-agent-id="tesagent"] .card-edit-btn').click();
  await page.locator("#tab-btn-mcp").click();
  await page.locator('#tab-mcp [data-mcp-name="catstore2"] .mcp-edit-btn').click();
  await dialog.locator("#mcp-name").fill("shop");
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);

  const shopRow = page.locator('#tab-mcp [data-mcp-name="shop"]');
  await expect(shopRow).toContainText("Used by: no agent yet");

  const got = await getStorage(page, ["agentEdits"]);
  const edits = got.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits.tesagent.mcp).toEqual({});

  // Open card dropped catstore2 and lists shop unticked
  await page.locator("#tab-btn-agents").click();
  await expect(page.locator('.edit-mcp [data-mcp-name="catstore2"]')).toHaveCount(0);
  await expect(page.locator('.edit-mcp [data-mcp-name="shop"] .mcp-srv-check')).not.toBeChecked();
  await page.locator('[data-agent-id="tesagent"] .save-btn').click();
  await expect(page.locator('[data-agent-id="tesagent"] .edit-body')).toHaveCount(0);

  // Adding a new server named catstore2 is not used by any agent
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  await dialog.locator("#mcp-name").fill("catstore2");
  await dialog.locator("#mcp-url").fill(CATALOG);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#tab-mcp [data-mcp-name="catstore2"]')).toContainText("Used by: no agent yet");
});
