// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import type { IncomingMessage } from "node:http";
import type { SourceInfo } from "@cuatoi/web-agent-core";
import { createApp } from "./app.js";
import { OrdersStore } from "./orders-store.js";
import { startTestServer, readJson, type TestServer } from "./test-helpers.js";

describe("createApp static & SPA serving", () => {
  let tmpDir: string;
  let testServer: TestServer;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cat-store-test-"));
    fs.writeFileSync(path.join(tmpDir, "index.html"), "<html><body>SPA Index</body></html>");
    fs.writeFileSync(path.join(tmpDir, "gallery.html"), "<html><body>Gallery Page</body></html>");
    fs.mkdirSync(path.join(tmpDir, "vendor"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "vendor", "test.css"), "body { color: red; }");
    fs.writeFileSync(path.join(tmpDir, "app.js"), "console.log('app');\n");
    fs.writeFileSync(path.join(tmpDir, "model.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));

    const app = createApp(new OrdersStore(), tmpDir);
    testServer = await startTestServer(app);
  });

  afterAll(async () => {
    await testServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("serves API routes unhindered", async () => {
    const res = await fetch(`${testServer.url}/api/orders/describe`);
    expect(res.status).toBe(200);
    const body = await readJson<SourceInfo>(res);
    expect(body.name).toBe("orders");
  });

  it("serves index.html at root", async () => {
    const res = await fetch(`${testServer.url}/`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("SPA Index");
  });

  it("serves real static HTML pages (e.g. gallery.html)", async () => {
    const res = await fetch(`${testServer.url}/gallery.html`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Gallery Page");
  });

  it("serves vendor static assets", async () => {
    const res = await fetch(`${testServer.url}/vendor/test.css`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("color: red");
  });

  it("returns 404 for unknown client paths without SPA fallback", async () => {
    const res = await fetch(`${testServer.url}/store`);
    expect(res.status).toBe(404);
  });

  it("redirects trailing slash routes to non-trailing slash", async () => {
    const res = await fetch(`${testServer.url}/orders/`, { redirect: "manual" });
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("/orders");
  });

  describe("cross-origin isolation headers", () => {
    const expectBoth = (res: Response) => {
      expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
      expect(res.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    };

    // Node's fetch adds cache-control: no-cache when a conditional header is
    // set, so express.static answers 200 instead of 304. Use node:http here.
    const httpGet = (url: string, headers: Record<string, string> = {}): Promise<IncomingMessage> =>
      new Promise((resolve, reject) => {
        http
          .get(url, { headers }, (res) => {
            res.resume();
            res.on("end", () => resolve(res));
          })
          .on("error", reject);
      });

    it("GET / has both headers", async () => {
      const res = await fetch(`${testServer.url}/`);
      expect(res.status).toBe(200);
      expectBoth(res);
    });

    it("a JavaScript file has both headers", async () => {
      const res = await fetch(`${testServer.url}/app.js`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/javascript/);
      expectBoth(res);
    });

    it("a .wasm file has both headers", async () => {
      const res = await fetch(`${testServer.url}/model.wasm`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/wasm");
      expectBoth(res);
    });

    it("/genui/frame has both headers", async () => {
      const res = await fetch(`${testServer.url}/genui/frame`);
      expect(res.status).toBe(200);
      expectBoth(res);
    });

    it("/api/orders/describe has both headers", async () => {
      const res = await fetch(`${testServer.url}/api/orders/describe`);
      expect(res.status).toBe(200);
      expectBoth(res);
    });

    it("a 404 has both headers", async () => {
      const res = await fetch(`${testServer.url}/no-such-page`);
      expect(res.status).toBe(404);
      expectBoth(res);
    });

    it("the 301 trailing-slash redirect has both headers", async () => {
      const res = await fetch(`${testServer.url}/orders/`, { redirect: "manual" });
      expect(res.status).toBe(301);
      expectBoth(res);
    });

    it("a static 304 has both headers", async () => {
      const first = await httpGet(`${testServer.url}/app.js`);
      const etag = first.headers.etag;
      expect(etag).toBeTruthy();
      const res = await httpGet(`${testServer.url}/app.js`, { "if-none-match": etag as string });
      expect(res.statusCode).toBe(304);
      expect(res.headers["cross-origin-opener-policy"]).toBe("same-origin");
      expect(res.headers["cross-origin-embedder-policy"]).toBe("require-corp");
    });

    it("an error response has both headers", async () => {
      const res = await fetch(`${testServer.url}/api/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad",
      });
      expect(res.status).toBe(400);
      expectBoth(res);
    });

    it("/mcp keeps its CORS headers and adds both isolation headers", async () => {
      const res = await fetch(`${testServer.url}/mcp`, {
        method: "OPTIONS",
        headers: { origin: "http://another-origin.test", "access-control-request-method": "POST" },
      });
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).toBe("*");
      expectBoth(res);
    });
  });
});
