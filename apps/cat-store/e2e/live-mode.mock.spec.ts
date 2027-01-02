import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from './fixtures';
import { ARTIFACTS_DIR, openPanel, submitComposer } from './helpers';
import { installFakeSpeech } from './fake-speech';
import { routeModelsJson } from './models-json-route';
import {
  activeSessionId, installMicRecorder, installMockAgent, installMockHold, isRunning, makeClipDir,
  missingModelFiles, modelRequests, readComposerValue, releaseHold, setMicDenied, trackStates, writeClip,
} from './live-mode-helpers';

// The fake microphone reads CLIP_FILE each time the page asks for the microphone, and
// Chrome loops the file. Each test writes the clip it needs before it presses Live.
const CLIP_DIR = makeClipDir();
const CLIP_FILE = path.join(CLIP_DIR, 'clip.wav');
writeClip(CLIP_FILE, 'silence');

const LIVE = 'agent-chat-panel .composer-controls [data-attachment-provider="live-mode"]';
const SLOT = 'agent-chat-panel .wa-dictation-slot[data-attachment-slot="whisper-dictation"]';
const SPEAKER = 'agent-chat-panel .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]';
const MIC_BTN = 'agent-chat-panel .composer-controls wa-icon-button[data-attachment-provider="whisper-dictation"] > md-icon-button';
const MENU_ROWS = 'agent-chat-panel .wa-attach-menu md-menu-item:visible';
const RANGE = 'agent-chat-panel .wa-attach-menu .wa-attach-range';
const QUEUE_ROW = 'agent-chat-panel .wa-queue-item .wa-queue-text';
const USER_BUBBLE = 'agent-message-view .user .content';
const ASSISTANT_BUBBLE = 'agent-message-view .assistant .content';
const SUGGESTION = 'agent-chat-panel .suggestion';
const MESSAGES_LIST = 'agent-chat-panel .messages-list';
const LOADED = /silent|hearing/;

const missing = missingModelFiles(path.resolve(__dirname, '..'));
const skipReason = process.env.E2E_ENV !== 'mock'
  ? 'mock tier is mock-only'
  : missing.length > 0
    ? `Speech model files are missing under apps/cat-store/dist/web/web-agent-whisper: ${missing.join(', ')}. Run pnpm --filter @web-agent/cat-store copy-whisper-assets (web-agent-whisper copy-assets) to copy them. These tests never download model files.`
    : '';
test.skip(skipReason !== '', skipReason);

// These tests prove the Whisper path: the route puts whisper-base.en first, so English uses Whisper.
// cat-store itself listens in English with TinyASR (speech-below-path.mock.spec.ts).
test.beforeEach(async ({ page }) => {
  await routeModelsJson(page, { brokenVoices: true, whisperFirst: true });
});

// The Whisper worker logs this one error on purpose when models.json is missing (test 6, phase 2).
test.use({ consoleErrorExtraAllowlist: ['models.json is missing or invalid'] });

test.use({
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${CLIP_FILE}`,
    ],
  },
});

test.afterAll(() => {
  fs.rmSync(CLIP_DIR, { recursive: true, force: true });
});

test('1. idle: spoken words go in the box and one message is sent', async ({ page }) => {
  test.setTimeout(180_000);
  writeClip(CLIP_FILE, 'A');
  await installMockAgent(page);
  await openPanel(page);
  await expect(page.locator(SUGGESTION)).toHaveCount(3);

  const live = page.locator(LIVE);
  await live.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });

  await expect(page.locator(SUGGESTION)).toHaveCount(0);
  await expect(page.locator(MESSAGES_LIST)).not.toHaveClass(/has-suggestions/);
  await expect(page.locator(MIC_BTN)).toHaveAttribute('disabled', '');
  await expect(live).toHaveAttribute('title', /^Live: (listening|hearing you)/);

  // The text shows in the box first and is sent about 2 s later: catch it in the box or in the bubble.
  await expect.poll(async () => {
    const box = (await readComposerValue(page)).toLowerCase();
    const bubbles = await page.locator(USER_BUBBLE).allInnerTexts();
    return `${box}\n${bubbles.join('\n').toLowerCase()}`;
  }, { timeout: 60_000 }).toContain('ask not');

  await expect(page.locator(USER_BUBBLE)).toHaveCount(1, { timeout: 60_000 });
  const text = (await page.locator(USER_BUBBLE).first().innerText()).toLowerCase();
  expect(text).toContain('ask not');
  expect(text).toContain('your country');

  // Stop before the looping clip speaks again.
  await live.click();
  await expect(live).toHaveAttribute('data-state', 'off');
  expect(await readComposerValue(page)).toBe('');
  await expect(page.locator(USER_BUBBLE)).toHaveCount(1);
});

/** Hold the first turn, queue one typed message, start Live and wait for the two spoken rows. */
async function queueBehindTypedMessage(page: import('@playwright/test').Page): Promise<string[]> {
  await installMockHold(page);
  await openPanel(page);
  await submitComposer(page, 'First turn');
  await expect.poll(() => isRunning(page), { timeout: 20_000 }).toBe(true);

  await submitComposer(page, 'Hand typed message');
  await expect(page.locator(QUEUE_ROW)).toHaveCount(1);
  expect((await page.locator(QUEUE_ROW).first().innerText()).trim()).toBe('Hand typed message');

  const live = page.locator(LIVE);
  await live.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });
  await expect(page.locator(QUEUE_ROW)).toHaveCount(3, { timeout: 120_000 });
  const queued = (await page.locator(QUEUE_ROW).allTextContents()).map((t) => t.trim());
  await live.click();
  await expect(live).toHaveAttribute('data-state', 'off');
  return queued;
}

test('2. busy: two spoken messages queue behind the typed one', async ({ page }) => {
  test.setTimeout(240_000);
  writeClip(CLIP_FILE, 'B');
  const queued = await queueBehindTypedMessage(page);

  expect(queued[0]).toBe('Hand typed message');
  expect(queued[1].toLowerCase()).toContain('america');
  expect(queued[2].toLowerCase()).toContain('country');
  for (const row of queued) expect(row).not.toContain('# Live conversation');

  await releaseHold(page);
  await expect(page.locator(QUEUE_ROW)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator(ASSISTANT_BUBBLE)).toHaveCount(2, { timeout: 60_000 });

  const bubbles = (await page.locator(USER_BUBBLE).allTextContents()).map((t) => t.trim());
  expect(bubbles).toHaveLength(2);
  expect(bubbles[0]).toBe('First turn');
  const joined = bubbles[1].toLowerCase();
  const typedAt = joined.indexOf('hand typed message');
  const americaAt = joined.indexOf('america');
  const countryAt = joined.indexOf('country');
  expect(typedAt).toBeGreaterThanOrEqual(0);
  expect(americaAt).toBeGreaterThan(typedAt);
  expect(countryAt).toBeGreaterThan(americaAt);
});

test('3. hidden: the request has the instructions; the transcript and the queue do not', async ({ page }) => {
  test.setTimeout(240_000);
  writeClip(CLIP_FILE, 'B');
  const queued = await queueBehindTypedMessage(page);

  for (const row of queued) {
    expect(row).not.toContain('# Live conversation');
    expect(row).not.toContain('Talk like a helpful person on the phone');
  }

  await releaseHold(page);
  await expect(page.locator(QUEUE_ROW)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator(ASSISTANT_BUBBLE)).toHaveCount(2, { timeout: 60_000 });

  for (const bubble of await page.locator(USER_BUBBLE).allTextContents()) {
    expect(bubble).not.toContain('# Live conversation');
    expect(bubble).not.toContain('Talk like a helpful person on the phone');
  }

  const lastUser = (req: Array<{ role: string; text: string }>): string =>
    [...req].reverse().find((m) => m.role === 'user')?.text ?? '';
  const reqs = await modelRequests(page);
  const spoken = reqs.find((req) => lastUser(req).toLowerCase().includes('america'));
  expect(spoken).toBeDefined();
  const spokenText = lastUser(spoken!);
  expect(spokenText).toContain('# Live conversation');
  expect(spokenText).toContain('Talk like a helpful person on the phone');
  expect(spokenText).toContain('Hand typed message');

  // With Live off, a typed message carries no instructions.
  await submitComposer(page, 'After live');
  await expect(page.locator(ASSISTANT_BUBBLE)).toHaveCount(3, { timeout: 60_000 });
  const later = await modelRequests(page);
  const lastReq = lastUser(later[later.length - 1]);
  expect(lastReq).toContain('After live');
  expect(lastReq).not.toContain('# Live conversation');
});

test('4. stop paths end the microphone track and restore the speaker', async ({ page }) => {
  test.setTimeout(180_000);
  writeClip(CLIP_FILE, 'silence');
  page.on('dialog', (d) => d.accept());
  await installFakeSpeech(page);
  await installMicRecorder(page);
  await installMockAgent(page);
  await openPanel(page);

  const live = page.locator(LIVE);
  const speaker = page.locator(SPEAKER);
  const chat1 = await activeSessionId(page);
  expect(chat1).not.toBe('');
  await page.locator('agent-chat-panel wa-icon-button[icon="add_comment"]').click();
  await expect.poll(() => activeSessionId(page)).not.toBe(chat1);
  const chat2 = await activeSessionId(page);

  const allEnded = async (): Promise<void> => {
    const states = await trackStates(page);
    expect(states.length).toBeGreaterThanOrEqual(1);
    for (const s of states) expect(s).toBe('ended');
  };

  // (a) press
  await live.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });
  await expect(speaker).toHaveAttribute('title', 'Turn off agent voice');
  // During Live the speaker's menu opens with the volume column only: no language rows.
  await speaker.click({ button: 'right' });
  await expect(page.locator(MENU_ROWS)).toHaveCount(0);
  await expect(page.locator(RANGE)).toBeVisible();
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'speaker-volume-live-only.png') });
  await page.keyboard.press('Escape');
  await live.click();
  await expect(live).toHaveAttribute('data-state', 'off');
  await allEnded();
  await expect(speaker).toHaveAttribute('title', 'Turn on agent voice');
  await speaker.click({ button: 'right' });
  await expect(page.locator(MENU_ROWS)).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.locator(MENU_ROWS)).toHaveCount(0);

  // (b) chat switch
  await live.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });
  await page.locator('#history-anchor').click();
  await page.locator(`.wa-history-row[data-session-id="${chat1}"]`).click();
  await expect.poll(() => activeSessionId(page)).toBe(chat1);
  await expect(live).toHaveAttribute('data-state', 'off');
  await allEnded();
  await page.locator('#history-anchor').click();
  await page.locator(`.wa-history-row[data-session-id="${chat2}"]`).click();
  await expect.poll(() => activeSessionId(page)).toBe(chat2);
  await expect(speaker).toHaveAttribute('title', 'Turn on agent voice');

  // (c) bubble close
  await live.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });
  await expect(speaker).toHaveAttribute('title', 'Turn off agent voice');
  await page.locator('web-agent-bubble button#launcher').click();
  await expect(page.locator('agent-chat-panel')).toBeHidden();
  await allEnded();
  await page.locator('web-agent-bubble button#launcher').click();
  await expect(page.locator('agent-chat-panel')).toBeVisible();
  await expect(live).toHaveAttribute('data-state', 'off');
  await expect(speaker).toHaveAttribute('title', 'Turn on agent voice');
});

test('5. cold: speech spoken while the models load is transcribed', async ({ page }) => {
  test.setTimeout(180_000);
  writeClip(CLIP_FILE, 'once');
  await installMockAgent(page);
  await page.route('**/web-agent-whisper/models/models.json', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 12_000));
    await route.fallback();
  });
  await openPanel(page);

  const live = page.locator(LIVE);
  await live.click();
  await expect(live).toHaveAttribute('data-state', 'loading', { timeout: 15_000 });
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });
  await expect(page.locator(USER_BUBBLE)).toHaveCount(1, { timeout: 90_000 });
  const text = (await page.locator(USER_BUBBLE).first().innerText()).toLowerCase();
  expect(text).toContain('ask not');
  expect(text).toContain('your country');

  await live.click();
  await expect(live).toHaveAttribute('data-state', 'off');
});

test('6. failure: microphone denied, then model files missing and Retry works', async ({ page }) => {
  test.setTimeout(180_000);
  writeClip(CLIP_FILE, 'A');
  await installMicRecorder(page, true);
  await installMockAgent(page);
  let blocked = true;
  await page.route('**/web-agent-whisper/models/models.json', async (route) => {
    if (blocked) await route.fulfill({ status: 404, body: 'missing' });
    else await route.fallback();
  });
  await openPanel(page);

  const live = page.locator(LIVE);
  const slot = page.locator(SLOT);

  await live.click();
  await expect(slot).toContainText('Microphone access is blocked.');
  await expect(live).toHaveAttribute('data-state', 'off');

  await setMicDenied(page, false);
  await live.click();
  await expect(slot).toContainText('Speech model failed to load.', { timeout: 60_000 });
  await expect(live).toHaveAttribute('data-state', 'off');
  const retry = slot.locator('wa-button.wa-dictation-retry');
  await expect(retry).toBeVisible();

  blocked = false;
  await retry.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });
  await expect(slot).not.toContainText('Speech model failed to load.');

  await live.click();
  await expect(live).toHaveAttribute('data-state', 'off');
});

test('8. a silence of 1.5 s inside a message keeps the words of both phrases in one message', async ({ page }) => {
  test.setTimeout(180_000);
  writeClip(CLIP_FILE, 'gap');
  await installMockAgent(page);
  await openPanel(page);

  const live = page.locator(LIVE);
  await live.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });

  await expect(page.locator(USER_BUBBLE)).toHaveCount(1, { timeout: 90_000 });
  const text = (await page.locator(USER_BUBBLE).first().innerText()).toLowerCase();
  expect(text).toContain('fellow'); // first phrase
  expect(text).toContain('ask not'); // the words after the silence: the model can drop them without the fix
  await expect(page.locator(USER_BUBBLE)).toHaveCount(1);

  await live.click();
  await expect(live).toHaveAttribute('data-state', 'off');
});

test('7. offline: every request stays on the origin and test 1 passes', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  writeClip(CLIP_FILE, 'A');
  await installMockAgent(page);
  const allowedOrigin = new URL(testInfo.project.use.baseURL ?? 'http://localhost:10030/').origin;
  const externalRequests: string[] = [];
  const requestedPaths: string[] = [];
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
    await route.fallback();
  });
  await openPanel(page);

  const live = page.locator(LIVE);
  await live.click();
  await expect(live).toHaveAttribute('data-state', LOADED, { timeout: 90_000 });
  await expect(page.locator(USER_BUBBLE)).toHaveCount(1, { timeout: 90_000 });
  const text = (await page.locator(USER_BUBBLE).first().innerText()).toLowerCase();
  expect(text).toContain('ask not');
  expect(text).toContain('your country');

  await live.click();
  await expect(live).toHaveAttribute('data-state', 'off');

  expect(externalRequests).toEqual([]);
  for (const part of [
    'models/models.json',
    'models/whisper-base.en/',
    'encoder_model_quantized.onnx',
    'decoder_model_merged_quantized.onnx',
    'ort-wasm-simd-threaded.wasm',
    'ort-wasm-simd-threaded.mjs',
  ]) {
    expect(requestedPaths.some((p) => p.includes(part)), `a request for ${part}`).toBe(true);
  }
  for (const p of requestedPaths) {
    expect(p).not.toMatch(/jsep|jsdelivr|huggingface\.co/i);
  }
});
