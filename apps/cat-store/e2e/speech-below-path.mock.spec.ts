import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { test, expect } from './fixtures';
import { sendChat, waitForTurnComplete } from './helpers';
import { readComposerValue } from './live-mode-helpers';
import type { Page } from '@playwright/test';
import type { ProviderCallOptions } from '@cuatoi/web-agent-core';

// The deployed cat-store runs below /cat-store/, but the browser tier serves it at the root. This spec
// puts a small proxy in front of the dev server (:10030) that serves the app below /sub/cat-store/ and
// strips the prefix, as Caddy's handle_path does. It proves that TinyASR dictation and the Kitten voice
// ask only for addresses below that path. The proxy sees every request, the workers' too.
const PREFIX = '/sub/cat-store';
const DEV = { host: 'localhost', port: 10030 };
const VOICE_WAV = path.resolve(__dirname, 'fixtures/voice-jfk.wav');
const MIC = 'agent-chat-panel .composer-controls [data-attachment-provider="whisper-dictation"]';
const SLOT = 'agent-chat-panel .wa-dictation-slot[data-attachment-slot="whisper-dictation"]';
const SPEAKER = 'agent-chat-panel .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]';

test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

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

const seen: string[] = [];
let server: http.Server;
let base = '';

function upstreamPath(url: string): string {
  return url === PREFIX || url.startsWith(`${PREFIX}/`) ? url.slice(PREFIX.length) || '/' : url;
}

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    seen.push(url.split('?')[0]);
    const up = http.request(
      { ...DEV, path: upstreamPath(url), method: req.method, headers: { ...req.headers, host: `${DEV.host}:${DEV.port}` } },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on('error', () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(up);
  });
  // The dev server's live-reload WebSocket: pass it through, or the page logs a connection error.
  server.on('upgrade', (req, socket, head) => {
    const up = net.connect(DEV.port, DEV.host, () => {
      const lines = [`${req.method} ${upstreamPath(req.url ?? '/')} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        lines.push(`${name}: ${name.toLowerCase() === 'host' ? `${DEV.host}:${DEV.port}` : req.rawHeaders[i + 1]}`);
      }
      up.write(`${lines.join('\r\n')}\r\n\r\n`);
      up.write(head);
      socket.pipe(up).pipe(socket);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  base = `http://localhost:${(server.address() as net.AddressInfo).port}${PREFIX}/`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function installSayMockScript(page: Page): Promise<void> {
  const sayScript = function sayScript(opts: ProviderCallOptions) {
    let lastUserIdx = -1;
    for (let i = 0; i < opts.messages.length; i++) {
      if (opts.messages[i].role === 'user') lastUserIdx = i;
    }
    const sawSay = opts.messages.slice(lastUserIdx + 1).some((m) => m.role === 'tool');
    if (!sawSay) return { toolCalls: [{ id: 'call_say_1', name: 'say', input: { text: 'Your order is on its way.' } }] };
    return { text: 'Done.', finishReason: 'stop' };
  };
  await page.addInitScript(`window.__WA_MOCK_SCRIPT__ = ${sayScript.toString()};`);
  await page.addInitScript(() => {
    Reflect.set(window, '__waPlayed', 0);
    const start: (this: AudioBufferSourceNode, ...a: number[]) => void = Reflect.get(AudioBufferSourceNode.prototype, 'start');
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: number[]) {
      Reflect.set(window, '__waPlayed', Number(Reflect.get(window, '__waPlayed')) + 1);
      start.apply(this, a);
    };
  });
}

test('below /sub/cat-store/: dictation and the voice ask only for addresses below it', async ({ page }) => {
  test.setTimeout(300_000);
  await installSayMockScript(page);
  await page.goto(base, { timeout: 30_000 });
  await page.locator('web-agent-bubble button#launcher').click();
  await page.waitForSelector('agent-chat-panel', { state: 'visible', timeout: 15_000 });

  // English with TinyASR, the site's default.
  await page.locator(MIC).click();
  const slot = page.locator(SLOT);
  await expect(slot).toHaveAttribute('data-state', 'listening');
  await page.waitForTimeout(11_500);
  await page.locator(MIC).click();
  await expect(slot).toHaveAttribute('data-state', 'idle', { timeout: 120_000 });
  expect((await readComposerValue(page)).toLowerCase()).toContain('country');

  // The Kitten voice.
  await page.locator('agent-chat-panel #input').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await page.locator(SPEAKER).click();
  await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn off agent voice', { timeout: 180_000 });
  await sendChat(page, 'Tell me about my order.');
  await waitForTurnComplete(page, 180_000);
  await expect.poll(() => page.evaluate(() => Number(Reflect.get(window, '__waPlayed')))).toBeGreaterThan(0);

  const speech = seen.filter((p) => p.includes('/web-agent-whisper/'));
  expect(speech.filter((p) => !p.startsWith(`${PREFIX}/web-agent-whisper/`))).toEqual([]);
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
  expect(speech.some((p) => p.includes('models/whisper-base.en/')), 'English uses TinyASR, not Whisper').toBe(false);
});
