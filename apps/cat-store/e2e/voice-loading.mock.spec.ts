import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from './fixtures';
import { openPanel, sendChat, waitForTurnComplete } from './helpers';
import { installFakeSpeech } from './fake-speech';

// Tests 6 and 7 of the former kokoro-voice.mock.spec.ts. They test the cat-store page, not the Kokoro
// engine: Kitten uses the same kokoro-js code (and its eSpeak part) as Kokoro did.
const SPEAKER = 'agent-chat-panel .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]';
const DIST_WEB = path.resolve(__dirname, '../dist/web');

test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

test('6. voice off: the page loads no file with eSpeak code; the kokoro-js chunk has it', async ({ page }) => {
  const espeak = /\bespeak\b|espeak-ng/i;
  const jsFiles = fs.readdirSync(DIST_WEB).filter((f) => f.endsWith('.js'));
  const contents = new Map(jsFiles.map((f) => [f, fs.readFileSync(path.join(DIST_WEB, f), 'utf8')]));
  const withEspeak = jsFiles.filter((f) => espeak.test(contents.get(f) ?? ''));
  // Counter check: the eSpeak code is in the built kokoro-js chunk, which the Kitten worker loads.
  expect(withEspeak).toContain('kokoro-lib.js');

  const requested = new Set<string>();
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return;
    requested.add(path.basename(new URL(url).pathname));
  });
  await openPanel(page);
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn on agent voice');
  await page.waitForTimeout(1000);

  const loaded = jsFiles.filter((f) => requested.has(f));
  expect(loaded).toContain('vendors.js');
  for (const f of loaded) expect(espeak.test(contents.get(f) ?? ''), `${f} has eSpeak code`).toBe(false);
  for (const f of ['kokoro-lib.js', 'transformers-lib.js', 'onnxruntime-lib.js']) {
    expect(loaded, `${f} must not load while the voice is off`).not.toContain(f);
  }
});

test('7. a hanging models.json does not block the chat', async ({ page }) => {
  await installFakeSpeech(page);
  await page.addInitScript(() => {
    (window as unknown as { __WA_MOCK_SCRIPT__?: unknown }).__WA_MOCK_SCRIPT__ = () => ({
      text: 'Answer arrived.',
      finishReason: 'stop',
    });
  });
  await page.route('**/web-agent-whisper/models/models.json', async () => {
    // Deliberately never fulfill or abort.
  });
  await openPanel(page);
  await sendChat(page, 'Hello while models.json hangs');
  await waitForTurnComplete(page, 20_000);
  await expect(page.locator('agent-message-view .assistant .content').last()).toContainText('Answer arrived.');
});
