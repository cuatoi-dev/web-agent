import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';
import { test, expect } from './fixtures';
import { installDescribeCounter, waitForAgentPageSettled } from './helpers';

/**
 * Cross-origin isolation: both cat-store servers send
 *   Cross-Origin-Opener-Policy: same-origin
 *   Cross-Origin-Embedder-Policy: require-corp
 * on EVERY response. With the headers on the page only,
 * `crossOriginIsolated` is true but the speech model workers cannot load;
 * with them on every file, ONNX Runtime uses up to 4 threads instead of 1.
 *
 * The mock tier runs against the Webpack dev server (:10030). The Express
 * server is covered by src/server/app.test.ts.
 */

const COOP = 'cross-origin-opener-policy';
const COEP = 'cross-origin-embedder-policy';

test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

function expectIsolationHeaders(headers: Record<string, string>): void {
  expect(headers[COOP]).toBe('same-origin');
  expect(headers[COEP]).toBe('require-corp');
}

test('dev server: both headers on the page, a JS file, /genui/frame, /api/orders/describe and a 404', async ({ page }) => {
  const cases: Array<[string, number]> = [
    ['/', 200],
    ['/main.js', 200],
    ['/genui/frame', 200],
    ['/api/orders/describe', 200],
    ['/no-such-page-isolation-headers', 404],
  ];
  for (const [url, status] of cases) {
    const res = await page.request.get(url);
    expect(res.status(), url).toBe(status);
    expectIsolationHeaders(res.headers());
  }
});

test('dev server: both headers on a .wasm file', async ({ page }) => {
  const wasm = path.resolve(__dirname, '../dist/web/web-agent-whisper/ort/ort-wasm-simd-threaded.wasm');
  test.skip(
    !fs.existsSync(wasm),
    'Speech model files are missing under apps/cat-store/dist/web/web-agent-whisper. Run pnpm --filter @web-agent/cat-store copy-whisper-assets.',
  );
  const res = await page.request.get('/web-agent-whisper/ort/ort-wasm-simd-threaded.wasm');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('application/wasm');
  expectIsolationHeaders(res.headers());
});

test('the page is cross-origin isolated with no blocked resource on the store page, the Agent page and the gallery', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (/ERR_BLOCKED_BY_RESPONSE|Cross-Origin-(Embedder|Opener)-Policy|blocked by/i.test(text)) blocked.push(text);
  });
  page.on('requestfailed', (req) => {
    const reason = req.failure()?.errorText ?? '';
    if (/ERR_BLOCKED_BY_RESPONSE/.test(reason)) blocked.push(`${reason} ${req.url()}`);
  });

  await installDescribeCounter(page);
  await page.goto('/');
  await expect(page.locator('web-agent-bubble button#launcher')).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);

  await page.goto('/#/agent');
  await expect(page.locator('agent-page .col-side iframe.genui-frame')).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  const frame = page.frame({ url: /genui\/frame/ });
  expect(frame).not.toBeNull();
  expect(await frame!.evaluate(() => window.crossOriginIsolated)).toBe(true);
  await waitForAgentPageSettled(page);

  await page.goto('/gallery.html');
  await expect(page.locator('#gallery .strip figure').first()).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);

  expect(blocked).toEqual([]);
});

test('an MCP client on another origin can still list the tools of /mcp', async ({ page }) => {
  // A real second origin on 127.0.0.1 (different host and port from
  // http://localhost:10030). A route-fulfilled page has no network address
  // space, so Chrome treats it as public and blocks the loopback fetch.
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!DOCTYPE html><title>mcp client</title>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await page.goto(`http://127.0.0.1:${port}/`);

    const responsePromise = page.waitForResponse(
      (res) => res.url() === 'http://localhost:10030/mcp' && res.request().method() === 'POST',
    );
    const result = await page.evaluate(async () => {
      const res = await fetch('http://localhost:10030/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-11-25',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      return { status: res.status, body: await res.text() };
    });
    const response = await responsePromise;

    expect(result.status).toBe(200);
    expect(response.headers()['access-control-allow-origin']).toBe('*');
    expect(result.body).toContain('place_order');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
