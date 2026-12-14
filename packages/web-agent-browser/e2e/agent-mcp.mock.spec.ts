import { test as base, chromium, expect, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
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
const BIG = "http://localhost:10040/mcp-big";

interface Brand {
  agents: { id: string; mcp: Record<string, unknown> }[];
  options: Record<string, unknown>;
  mcp: unknown[];
}

/** A copy of the built extension whose brand has the four servers above;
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
      { name: "big", description: "Big", url: BIG, required: false },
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

const card = (page: Page, agent: string) => page.locator(`[data-agent-id="${agent}"]`);
const serversBox = (page: Page, agent: string) => page.locator(`#edit-${agent}-mcp-servers-box`);
const block = (page: Page, name: string) => page.locator(`.edit-mcp .mcp-srv[data-mcp-name="${name}"]`);
const toolsBox = (page: Page, name: string) => block(page, name).locator('[id$="-tools-box"]');
const excludeBox = (page: Page, name: string) => block(page, name).locator('[id$="-exclude-box"]');
const chipNames = (box: Locator) => box.locator(".chip").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.name));

/** Opens the server combobox, selects one server row, closes the list. */
async function pickServer(page: Page, agent: string, name: string): Promise<void> {
  await serversBox(page, agent).click();
  await page.locator(`#edit-${agent}-mcp-servers-list .ms-opt[data-name="${name}"]`).click();
  await serversBox(page, agent).click();
}

/** Removes one chip with its × button. */
async function removeChip(box: Locator, name: string): Promise<void> {
  await box.locator(`.chip[data-name="${name}"] .x`).click();
}

/** Opens a tool combobox and selects the given rows, then closes it. */
async function pickTools(page: Page, box: Locator, names: string[]): Promise<void> {
  await box.click();
  const listId = (await box.getAttribute("aria-controls"))!;
  for (const n of names) await page.locator(`#${listId} .ms-opt[data-name="${n}"]`).click();
  await box.click();
}

/** Waits until a server's tools are listed: the Tools box is enabled. */
async function waitListed(page: Page, name: string): Promise<void> {
  await expect(toolsBox(page, name)).toHaveAttribute("aria-disabled", "false");
}

test("AM1: brand agent opens with its server chip, a block with All tools, and an empty Excluded tools", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await card(page, "chromagent").locator(".card-edit-btn").click();
  expect(await chipNames(serversBox(page, "chromagent"))).toEqual(["orders"]);
  const orders = block(page, "orders");
  await expect(orders).toHaveAttribute("data-mcp-kind", "brand");
  await expect(orders.locator(".mcp-name")).toHaveText("orders");
  await expect(orders.locator(".mcp-badge")).toHaveText("Brand");

  await waitListed(page, "orders");
  expect(await chipNames(toolsBox(page, "orders"))).toEqual(["*"]);
  await expect(toolsBox(page, "orders").locator(".chip")).toContainText("All tools (*)");
  expect(await chipNames(excludeBox(page, "orders"))).toEqual([]);
  await expect(excludeBox(page, "orders")).toHaveAttribute("aria-disabled", "false");
  await expect(orders.locator(".mcp-tool-error")).toHaveCount(0);

  await expect(block(page, "catalog")).toHaveCount(0);
  await expect(block(page, "crm")).toHaveCount(0);
  await expect(block(page, "big")).toHaveCount(0);

  await serversBox(page, "chromagent").click();
  await expect(page.locator("#edit-chromagent-mcp-servers-list .ms-group")).toHaveText(["Brand"]);
  await expect(page.locator("#edit-chromagent-mcp-servers-filter")).toHaveCount(0);
  await expect(page.locator("#edit-chromagent-mcp-servers-list .ms-opt.all")).toHaveCount(0);
  const optNames = await page.locator("#edit-chromagent-mcp-servers-list .ms-opt").evaluateAll(
    (els) => els.map((e) => (e as HTMLElement).dataset.name),
  );
  expect(optNames).toEqual(["orders", "catalog", "crm", "big"]);
});

test('AM2: "Only these few" — removing All tools, choosing two tools, disables and clears Excluded tools', async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await card(page, "chromagent").locator(".card-edit-btn").click();
  await pickServer(page, "chromagent", "catalog");
  await expect(block(page, "catalog")).toBeVisible();
  await waitListed(page, "catalog");

  await removeChip(toolsBox(page, "catalog"), "*");
  await expect(excludeBox(page, "catalog")).toHaveAttribute("aria-disabled", "true");
  expect(await chipNames(excludeBox(page, "catalog"))).toEqual([]);

  await pickTools(page, toolsBox(page, "catalog"), ["search_products", "get_product"]);
  await card(page, "chromagent").locator(".save-btn").click();
  await expect(card(page, "chromagent").locator(".edit-body")).toHaveCount(0);

  const got = await getStorage(page, ["agentEdits"]);
  const edits = got.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits.chromagent.mcp.catalog).toEqual({
    tools: ["search_products", "get_product"],
    excludeTools: [],
  });
  expect(edits.chromagent.mcp.orders).toEqual({ tools: "*", excludeTools: [] });
});

test("AM3: removing All tools leaves Tools empty; Save shows the error and writes nothing", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await card(page, "chromagent").locator(".card-edit-btn").click();
  await pickServer(page, "chromagent", "catalog");
  await waitListed(page, "catalog");
  await removeChip(toolsBox(page, "catalog"), "*");
  expect(await chipNames(toolsBox(page, "catalog"))).toEqual([]);

  await card(page, "chromagent").locator(".save-btn").click();
  await expect(page.locator("#edit-chromagent-mcp-error")).toHaveText(
    "Choose at least one tool or All tools (*) for catalog.",
  );
  await expect(serversBox(page, "chromagent")).toHaveAttribute("aria-invalid", "true");
  await expect(serversBox(page, "chromagent")).toBeFocused();
  await expect(card(page, "chromagent").locator(".edit-body")).toBeVisible();
  const got = await getStorage(page, ["agentEdits"]);
  expect(got.agentEdits ?? {}).toEqual({});
});

test("AM4: unreachable server — error text, both pickers disabled with stored chips, choice kept on Save and after reload", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await card(page, "chromagent").locator(".card-edit-btn").click();
  await pickServer(page, "chromagent", "crm");
  await expect(block(page, "crm").locator(".mcp-tool-error")).toHaveText(/^Could not list tools: .*\. Your choice is kept\.$/s);
  await expect(toolsBox(page, "crm")).toHaveAttribute("aria-disabled", "true");
  expect(await chipNames(toolsBox(page, "crm"))).toEqual(["*"]);
  await expect(excludeBox(page, "crm")).toHaveAttribute("aria-disabled", "true");

  await card(page, "chromagent").locator(".save-btn").click();
  await expect(card(page, "chromagent").locator(".edit-body")).toHaveCount(0);

  const got = await getStorage(page, ["agentEdits"]);
  const edits = got.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits.chromagent.mcp.crm).toEqual({ tools: "*", excludeTools: [] });

  await page.reload();
  await page.locator("#tab-btn-agents").click();
  await card(page, "chromagent").locator(".card-edit-btn").click();
  expect(await chipNames(serversBox(page, "chromagent"))).toContain("crm");
  await expect(block(page, "crm").locator(".mcp-tool-error")).toHaveText(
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
  await serversBox(page, "notes-tester").click();
  await expect(page.locator("#edit-notes-tester-mcp-servers-list .ms-group")).toHaveText(["Brand", "Mine"]);
  await serversBox(page, "notes-tester").click();

  await pickServer(page, "notes-tester", "my-notes");
  const mine = block(page, "my-notes");
  await expect(mine).toHaveAttribute("data-mcp-kind", "user");
  await expect(mine.locator(".mcp-badge")).toHaveText("Mine");
  await waitListed(page, "my-notes");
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

test("AM7: removing the brand server chip saves empty mcp; Reset returns to brand default", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await card(page, "chromagent").locator(".card-edit-btn").click();
  await removeChip(serversBox(page, "chromagent"), "orders");
  await expect(block(page, "orders")).toHaveCount(0);
  await card(page, "chromagent").locator(".save-btn").click();
  await expect(card(page, "chromagent").locator(".edit-body")).toHaveCount(0);

  const got1 = await getStorage(page, ["agentEdits"]);
  const edits1 = got1.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits1.chromagent.mcp).toEqual({});

  await card(page, "chromagent").locator(".card-edit-btn").click();
  await card(page, "chromagent").locator(".reset-btn").click();
  await expect(card(page, "chromagent").locator(".edit-body")).toHaveCount(0);

  const got2 = await getStorage(page, ["agentEdits"]);
  expect(got2.agentEdits).toEqual({});

  await card(page, "chromagent").locator(".card-edit-btn").click();
  expect(await chipNames(serversBox(page, "chromagent"))).toEqual(["orders"]);
  await waitListed(page, "orders");
  expect(await chipNames(toolsBox(page, "orders"))).toEqual(["*"]);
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
    await serversBox(page, "chromagent").click();
    await expect(page.locator('#edit-chromagent-mcp-servers-list .ms-opt[data-name="my-notes"]')).toBeVisible();
    await expect(block(page, "my-notes")).toHaveCount(0);
  });
});

test("AM9: layout — server blocks align with the Tools fields and their parts do not overlap", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await card(page, "chromagent").locator(".card-edit-btn").click();
  await waitListed(page, "orders");
  const metrics = await page.evaluate(() => {
    const orders = document.querySelector('.edit-mcp .mcp-srv[data-mcp-name="orders"]')!;
    const head = orders.querySelector(".mcp-srv-head")!;
    const name = orders.querySelector(".mcp-name")!.getBoundingClientRect();
    const badge = orders.querySelector(".mcp-badge")!.getBoundingClientRect();
    const servers = document.querySelector("#edit-chromagent-mcp-servers-box")!.getBoundingClientRect();
    const tools = document.querySelector("#edit-chromagent-tools-box")!.getBoundingClientRect();
    const chipInside = [...orders.querySelectorAll(".chip")].every((chip) => {
      const box = chip.closest(".ms-box")!.getBoundingClientRect();
      return chip.getBoundingClientRect().right <= box.right + 0.5;
    });
    return {
      headDisplay: getComputedStyle(head).display,
      nameToBadge: badge.left - name.right,
      serversLeft: servers.left,
      toolsLeft: tools.left,
      serversWidth: servers.width,
      toolsWidth: tools.width,
      chipInside,
    };
  });
  expect(metrics.headDisplay).toBe("flex");
  expect(metrics.nameToBadge).toBeGreaterThanOrEqual(6);
  expect(Math.abs(metrics.serversLeft - metrics.toolsLeft)).toBeLessThanOrEqual(1);
  expect(Math.abs(metrics.serversWidth - metrics.toolsWidth)).toBeLessThanOrEqual(1);
  expect(metrics.chipInside).toBe(true);
});

test("AM10: deleting a user server while a card is open removes its block, chip and option", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("my-notes");
  await dialog.locator("#mcp-url").fill(ORDERS);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await card(page, "tesagent").locator(".card-edit-btn").click();
  await pickServer(page, "tesagent", "my-notes");
  await waitListed(page, "my-notes");
  await card(page, "tesagent").locator(".save-btn").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toHaveCount(0);

  // Reopen Tesagent, then delete my-notes on the MCP tab while Tesagent is open
  await card(page, "tesagent").locator(".card-edit-btn").click();
  expect(await chipNames(serversBox(page, "tesagent"))).toContain("my-notes");
  await page.locator("#tab-btn-mcp").click();
  await page.locator('#tab-mcp [data-mcp-name="my-notes"] .mcp-delete-btn').click();
  await expect(page.locator('#tab-mcp [data-mcp-name="my-notes"]')).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toBeVisible();
  await expect(block(page, "my-notes")).toHaveCount(0);
  expect(await chipNames(serversBox(page, "tesagent"))).not.toContain("my-notes");

  await card(page, "tesagent").locator(".save-btn").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toHaveCount(0);
  const got = await getStorage(page, ["agentEdits"]);
  expect(got.agentEdits ?? {}).toEqual({});
});

test("AM12: Used by updates after Save and Reset", async ({ extension }) => {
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
  await card(page, "tesagent").locator(".card-edit-btn").click();
  await pickServer(page, "tesagent", "my-notes");
  await waitListed(page, "my-notes");
  await card(page, "tesagent").locator(".save-btn").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toHaveCount(0);

  await page.locator("#tab-btn-mcp").click();
  await expect(row).toContainText("Used by: Tesagent");

  await page.locator("#tab-btn-agents").click();
  await card(page, "tesagent").locator(".card-edit-btn").click();
  await removeChip(serversBox(page, "tesagent"), "my-notes");
  await card(page, "tesagent").locator(".save-btn").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toHaveCount(0);

  await page.locator("#tab-btn-mcp").click();
  await expect(row).toContainText("Used by: no agent yet");
});

test("AM13: renaming a user server", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("catstore2");
  await dialog.locator("#mcp-url").fill(ORDERS);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await card(page, "tesagent").locator(".card-edit-btn").click();
  await pickServer(page, "tesagent", "catstore2");
  await waitListed(page, "catstore2");
  await card(page, "tesagent").locator(".save-btn").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toHaveCount(0);

  // Reopen Tesagent while renaming catstore2 -> shop on the MCP tab
  await card(page, "tesagent").locator(".card-edit-btn").click();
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

  // Open card dropped catstore2 and does not have shop selected
  await page.locator("#tab-btn-agents").click();
  await expect(block(page, "catstore2")).toHaveCount(0);
  const selected = await chipNames(serversBox(page, "tesagent"));
  expect(selected).not.toContain("shop");
  expect(selected).not.toContain("catstore2");
  await card(page, "tesagent").locator(".save-btn").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toHaveCount(0);

  // Adding a new server named catstore2 is not used by any agent
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  await dialog.locator("#mcp-name").fill("catstore2");
  await dialog.locator("#mcp-url").fill(CATALOG);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#tab-mcp [data-mcp-name="catstore2"]')).toContainText("Used by: no agent yet");
});

test('AM14: 200-tool server — filter shows 20 rows in a 260px list; "All tools except a few" saves', async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await card(page, "chromagent").locator(".card-edit-btn").click();
  await pickServer(page, "chromagent", "big");
  await waitListed(page, "big");

  const excludeList = page.locator("#edit-chromagent-mcp-3-exclude-list");
  await expect(excludeList).toBeHidden();

  await excludeBox(page, "big").click();
  await expect(excludeList.locator(".ms-opt")).toHaveCount(200);
  const dims = await excludeList.evaluate((el) => ({
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
  }));
  expect(dims.clientHeight).toBeLessThanOrEqual(260);
  expect(dims.scrollHeight).toBeGreaterThan(dims.clientHeight);

  await page.locator("#edit-chromagent-mcp-3-exclude-filter").fill("delete");
  const visibleOpts = excludeList.locator(".ms-opt:not([hidden])");
  await expect(visibleOpts).toHaveCount(20);
  const visibleNames = await visibleOpts.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.name ?? ""));
  expect(visibleNames.every((n) => n.startsWith("delete_"))).toBe(true);

  await excludeList.locator('.ms-opt[data-name="delete_repo"]').click();
  await excludeList.locator('.ms-opt[data-name="delete_branch"]').click();
  await excludeList.locator('.ms-opt[data-name="delete_release"]').click();
  await excludeBox(page, "big").click();
  expect(await chipNames(excludeBox(page, "big"))).toEqual(["delete_repo", "delete_branch", "delete_release"]);

  await card(page, "chromagent").locator(".save-btn").click();
  await expect(card(page, "chromagent").locator(".edit-body")).toHaveCount(0);
  const got = await getStorage(page, ["agentEdits"]);
  const edits = got.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits.chromagent.mcp.big).toEqual({
    tools: "*",
    excludeTools: ["delete_repo", "delete_branch", "delete_release"],
  });
});

test("AM15: stale names — unknown server dropped at open (Cancel keeps storage), stale tools dropped on Save, failed server kept", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.evaluate(() => chrome.storage.local.set({
    agentEdits: {
      chromagent: {
        description: "Edited",
        instructions: "Edited",
        model: null,
        tools: "*",
        excludeTools: [],
        skills: "*",
        excludeSkills: [],
        mcp: {
          ghost: { tools: "*", excludeTools: [] },
          catalog: { tools: ["search_products", "old_tool"], excludeTools: [] },
          orders: { tools: "*", excludeTools: ["get_order", "gone_tool"] },
          crm: { tools: ["x"], excludeTools: [] },
        },
      },
    },
  }));
  await page.reload();
  await page.locator("#tab-btn-agents").click();

  await card(page, "chromagent").locator(".card-edit-btn").click();
  expect(await chipNames(serversBox(page, "chromagent"))).toEqual(["orders", "catalog", "crm"]);
  await card(page, "chromagent").locator(".cancel-btn").click();
  const gotAfterCancel = await getStorage(page, ["agentEdits"]);
  const editsAfterCancel = gotAfterCancel.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(editsAfterCancel.chromagent.mcp.ghost).toEqual({ tools: "*", excludeTools: [] });

  await card(page, "chromagent").locator(".card-edit-btn").click();
  await waitListed(page, "catalog");
  await waitListed(page, "orders");
  await expect(block(page, "crm").locator(".mcp-tool-error")).toHaveText(/^Could not list tools: .*\. Your choice is kept\.$/s);
  expect(await chipNames(toolsBox(page, "catalog"))).toEqual(["search_products", "old_tool"]);

  await card(page, "chromagent").locator(".save-btn").click();
  await expect(card(page, "chromagent").locator(".edit-body")).toHaveCount(0);
  const gotAfterSave = await getStorage(page, ["agentEdits"]);
  const editsAfterSave = gotAfterSave.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(editsAfterSave.chromagent.mcp).toEqual({
    catalog: { tools: ["search_products"], excludeTools: [] },
    orders: { tools: "*", excludeTools: ["get_order"] },
    crm: { tools: ["x"], excludeTools: [] },
  });
});

test("AM16: two servers — blocks in server order with independent values", async ({ extension }) => {
  const page = await openAgentsTab(extension);
  await page.locator("#tab-btn-mcp").click();
  await page.locator("#add-mcp-btn").click();
  const dialog = page.locator("#mcp-server-dialog");
  await dialog.locator("#mcp-name").fill("my-notes");
  await dialog.locator("#mcp-url").fill(ORDERS);
  await dialog.locator(".mcp-save-btn").click();
  await expect(dialog).toHaveCount(0);

  await page.locator("#tab-btn-agents").click();
  await card(page, "tesagent").locator(".card-edit-btn").click();
  await pickServer(page, "tesagent", "my-notes");
  await pickServer(page, "tesagent", "catalog");

  const blockNames = await page.locator(".edit-mcp .mcp-srv").evaluateAll(
    (els) => els.map((e) => (e as HTMLElement).dataset.mcpName),
  );
  expect(blockNames).toEqual(["catalog", "my-notes"]);

  await waitListed(page, "catalog");
  await waitListed(page, "my-notes");
  await removeChip(toolsBox(page, "catalog"), "*");
  await pickTools(page, toolsBox(page, "catalog"), ["get_product"]);
  expect(await chipNames(toolsBox(page, "my-notes"))).toEqual(["*"]);

  await card(page, "tesagent").locator(".save-btn").click();
  await expect(card(page, "tesagent").locator(".edit-body")).toHaveCount(0);
  const got = await getStorage(page, ["agentEdits"]);
  const edits = got.agentEdits as Record<string, { mcp: Record<string, unknown> }>;
  expect(edits.tesagent.mcp).toEqual({
    catalog: { tools: ["get_product"], excludeTools: [] },
    "my-notes": { tools: "*", excludeTools: [] },
  });
});
