import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, openOptions, extensionIdFor, extensionWorker } from "./extension.fixture";

const EXTENSION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");

test("the computed extension id opens the options page and matches the service worker URL", async ({
  context,
  extensionId,
}) => {
  expect(extensionId).toBe(extensionIdFor(EXTENSION));

  const page = await context.newPage();
  await openOptions(page, extensionId);
  await expect(page.locator("#model-count")).toHaveText(/^Enabled \d+\/\d+$/);

  const worker = await extensionWorker(context);
  expect(extensionId).toBe(worker.url().split("/")[2]);
  await page.close();
});
