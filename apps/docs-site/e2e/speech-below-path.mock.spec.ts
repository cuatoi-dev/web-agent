import path from 'path';
import { fileURLToPath } from 'url';
import { test, expect } from './fixtures';
import { installMockScript, openBubble, sendChat, waitForTurnComplete } from './helpers';
import type { ProviderCallOptions } from '@cuatoi/web-agent-core';

// The docs site runs below /public/web-agent-docs/, in the browser tier too. This spec proves that TinyASR
// dictation and the Kitten voice ask only for addresses below it. The context sees the workers' requests.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The test input clip of cat-store's browser tier (John F. Kennedy, 11.0 s, public domain).
const VOICE_WAV = path.resolve(__dirname, '../../cat-store/e2e/fixtures/voice-jfk.wav');
const BASE = '/public/web-agent-docs/';
const MIC = 'agent-chat-panel .composer-controls [data-attachment-provider="whisper-dictation"]';
const SLOT = 'agent-chat-panel .wa-dictation-slot[data-attachment-slot="whisper-dictation"]';
const SPEAKER = 'agent-chat-panel .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]';

test.use({
  launchOptions: {
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${VOICE_WAV}`,
    ],
  },
});

function sayScript(opts: ProviderCallOptions) {
  let lastUserIdx = -1;
  for (let i = 0; i < opts.messages.length; i++) {
    if (opts.messages[i].role === 'user') lastUserIdx = i;
  }
  const sawSay = opts.messages.slice(lastUserIdx + 1).some((m) => m.role === 'tool');
  if (!sawSay) return { toolCalls: [{ id: 'call_say_1', name: 'say', input: { text: 'The guide is open.' } }] };
  return { text: 'Done.', finishReason: 'stop' as const };
}

test('below /public/web-agent-docs/: dictation and the voice ask only for addresses below it', async ({ page }) => {
  test.setTimeout(300_000);
  const seen: string[] = [];
  page.context().on('request', (r) => { seen.push(new URL(r.url()).pathname); });
  await page.addInitScript(() => {
    Reflect.set(window, '__waPlayed', 0);
    const start: (this: AudioBufferSourceNode, ...a: number[]) => void = Reflect.get(AudioBufferSourceNode.prototype, 'start');
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: number[]) {
      Reflect.set(window, '__waPlayed', Number(Reflect.get(window, '__waPlayed')) + 1);
      start.apply(this, a);
    };
  });
  const modelCalls = await installMockScript(page, sayScript);
  await openBubble(page);

  // English with TinyASR.
  await page.locator(MIC).click();
  const slot = page.locator(SLOT);
  await expect(slot).toHaveAttribute('data-state', 'listening');
  await page.waitForTimeout(11_500);
  await page.locator(MIC).click();
  await expect(slot).toHaveAttribute('data-state', 'idle', { timeout: 120_000 });
  const input = page.locator('agent-chat-panel .wa-textarea');
  expect((await input.inputValue()).toLowerCase()).toContain('country');

  // The Kitten voice.
  await input.fill('');
  await page.locator(SPEAKER).click();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn off agent voice', { timeout: 180_000 });
  await sendChat(page, 'Read me the guide.');
  await waitForTurnComplete(page, 180_000);
  await expect.poll(() => page.evaluate(() => Number(Reflect.get(window, '__waPlayed')))).toBeGreaterThan(0);
  expect(modelCalls()).toBe(0);

  const speech = seen.filter((p) => p.includes('/web-agent-whisper/'));
  expect(speech.filter((p) => !p.startsWith(`${BASE}web-agent-whisper/`))).toEqual([]);
  for (const part of [
    'models/models.json',
    'runtimes/tinyasr/tinyasr.wasm',
    'models/tinyasr-en/',
    'models/silero-vad/',
    'models/kitten-nano-en/',
    'ort/ort-wasm-simd-threaded.wasm',
  ]) {
    expect(speech.some((p) => p.includes(part)), `a request for ${part}`).toBe(true);
  }
});
