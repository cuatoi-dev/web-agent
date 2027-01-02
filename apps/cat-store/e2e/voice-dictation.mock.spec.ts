import path from 'path';
import { test, expect } from './fixtures';
import { openPanel, attachmentIcon, shot } from './helpers';
import { routeModelsJson } from './models-json-route';
import type { ComposerInputProbe } from './dom-types';

// Public-domain speech clip: John F. Kennedy inaugural address (1961-01-20),
// 16 kHz mono 16-bit PCM WAV (11.0 s), standard Whisper test fixture.
const VOICE_WAV = path.resolve(__dirname, 'fixtures/voice-jfk.wav');

const MIC = 'agent-chat-panel .composer-controls [data-attachment-provider="whisper-dictation"]';
const SLOT = 'agent-chat-panel .wa-dictation-slot[data-attachment-slot="whisper-dictation"]';

test.describe.configure({ mode: 'serial' });
test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

test.use({
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${VOICE_WAV}`,
    ],
  },
});

async function readComposerValue(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => {
    const field = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot
      ?.querySelector('agent-chat-panel #input') as ComposerInputProbe | null;
    return field?.value ?? '';
  });
}

async function readMicButtonColor(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => {
    const btn = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot
      ?.querySelector('agent-chat-panel wa-icon-button[data-attachment-provider="whisper-dictation"] > md-icon-button');
    return btn ? getComputedStyle(btn).backgroundColor : '';
  });
}

// Test 1 proves the Whisper path: the route puts whisper-base.en first, so English uses Whisper.
// Tests 2 and 3 run the site as it ships: English with TinyASR.
test('dictate inserts transcript, sends nothing', async ({ page }, testInfo) => {
  const allowedOrigin = new URL(testInfo.project.use.baseURL ?? 'http://localhost:10030/').origin;
  const externalRequests: string[] = [];
  const requestedPaths: string[] = [];

  await routeModelsJson(page, { whisperFirst: true });
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) {
      await route.continue();
      return;
    }
    const parsed = new URL(url);
    if (parsed.origin !== allowedOrigin) {
      externalRequests.push(url);
      await route.abort();
      return;
    }
    requestedPaths.push(parsed.pathname);
    await route.fallback(); // on to routeModelsJson for models.json
  });

  await openPanel(page);
  const mic = attachmentIcon(page, 'whisper-dictation');
  await expect(mic).toBeVisible();
  await expect(mic.locator('svg')).toHaveCount(1);
  await shot(page, '004-idle.png');

  await page.locator(MIC).click();
  const slot = page.locator(SLOT);
  await expect(slot).toHaveAttribute('data-state', 'listening');
  await expect(slot.locator('.wa-dictation-time')).toHaveText(/^\d+:\d{2}$/);
  const bg = await readMicButtonColor(page);
  expect(bg).not.toBe('rgba(0, 0, 0, 0)');
  expect(bg).not.toBe('transparent');
  await shot(page, '004-listening.png');

  await page.waitForTimeout(10_500);
  await page.locator(MIC).click();

  await expect(slot).toHaveAttribute('data-state', 'idle', { timeout: 90_000 });
  const text = await readComposerValue(page);
  expect(text.toLowerCase()).toContain('country');
  expect(text.toLowerCase()).toContain('ask');
  await expect(page.locator('agent-chat-panel .messages-list agent-message-view')).toHaveCount(0);

  expect(externalRequests).toEqual([]);
  expect(requestedPaths.some((p) => p.includes('ort-wasm-simd-threaded.wasm'))).toBe(true);
  expect(requestedPaths.some((p) => p.includes('ort-wasm-simd-threaded.mjs'))).toBe(true);
  expect(requestedPaths.some((p) => p.includes('models/models.json'))).toBe(true);
  expect(requestedPaths.some((p) => p.includes('models/whisper-base.en/'))).toBe(true);
  expect(requestedPaths.some((p) => p.includes('encoder_model_quantized.onnx'))).toBe(true);
  expect(requestedPaths.some((p) => p.includes('decoder_model_merged_quantized.onnx'))).toBe(true);
  for (const p of requestedPaths) {
    expect(p).not.toMatch(/jsep|jsdelivr|huggingface\.co/i);
  }
  await shot(page, '004-inserted.png');
});

test('insert at caret keeps one space', async ({ page }, testInfo) => {
  const allowedOrigin = new URL(testInfo.project.use.baseURL ?? 'http://localhost:10030/').origin;
  const externalRequests: string[] = [];
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) {
      await route.continue();
      return;
    }
    if (new URL(url).origin !== allowedOrigin) {
      externalRequests.push(url);
      await route.abort();
      return;
    }
    await route.continue();
  });

  await openPanel(page);
  await page.locator('agent-chat-panel #input').click();
  await page.keyboard.type('Check the order status for ');
  await page.locator(MIC).click();
  const slot = page.locator(SLOT);
  await expect(slot).toHaveAttribute('data-state', 'listening');
  await page.waitForTimeout(10_500);
  await page.locator(MIC).click();
  await expect(slot).toHaveAttribute('data-state', 'idle', { timeout: 90_000 });

  const value = await readComposerValue(page);
  expect(value.startsWith('Check the order status for ')).toBe(true);
  expect(value.startsWith('Check the order status for  ')).toBe(false);
  expect(value.toLowerCase()).toContain('country');
  await expect(page.locator('agent-chat-panel .messages-list agent-message-view')).toHaveCount(0);
  expect(externalRequests).toEqual([]);
  await shot(page, '004-caret-space.png');
});

test('esc discards', async ({ page }, testInfo) => {
  const allowedOrigin = new URL(testInfo.project.use.baseURL ?? 'http://localhost:10030/').origin;
  const externalRequests: string[] = [];
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) {
      await route.continue();
      return;
    }
    if (new URL(url).origin !== allowedOrigin) {
      externalRequests.push(url);
      await route.abort();
      return;
    }
    await route.continue();
  });

  await openPanel(page);
  await page.locator('agent-chat-panel #input').click();
  await page.keyboard.type('Keep this text');
  await page.locator(MIC).click();
  const slot = page.locator(SLOT);
  await expect(slot).toHaveAttribute('data-state', 'listening');
  await page.waitForTimeout(2_000);
  await page.keyboard.press('Escape');
  await expect(slot).toHaveAttribute('data-state', 'idle');
  await page.waitForTimeout(2_000);

  expect(await readComposerValue(page)).toBe('Keep this text');
  await expect(page.locator('agent-chat-panel .messages-list agent-message-view')).toHaveCount(0);
  expect(externalRequests).toEqual([]);
  await shot(page, '004-esc-discarded.png');
});
