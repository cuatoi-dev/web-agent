import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from './fixtures';
import { ARTIFACTS_DIR } from './helpers';
import { installFakeSpeech } from './fake-speech';
import type { Page } from '@playwright/test';
import type { ProviderCallOptions } from '@cuatoi/web-agent-core';

// cat-store no longer uses Kokoro, so the Kokoro voice is tested on the web-agent-whisper harness page
// (packages/web-agent-whisper/harness, port 10046, started by playwright.config.ts). The page runs Kokoro
// alone (kitten=0, pocket=0) and Whisper for the read-back (tinyasr=0).
const HARNESS = 'http://localhost:10046/';
const QUERY = '?tinyasr=0&kitten=0&pocket=0&kokoro=1&agent-name=Whiskers';
const FIRST = 'agent-chat-panel:not(#panel-2)';
const SPEAKER = `${FIRST} .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]`;
const SECOND_SPEAKER = '#panel-2 .composer-controls wa-icon-button[data-attachment-provider="agent-voice"]';
const MIC = `${FIRST} .composer-controls [data-attachment-provider="whisper-dictation"]`;
const SLOT = `${FIRST} .wa-dictation-slot[data-attachment-slot="whisper-dictation"]`;

const WHISPER_DIR = path.resolve(__dirname, '../../../packages/web-agent-whisper/harness/www/web-agent-whisper');
const MODELS_JSON = path.join(WHISPER_DIR, 'models/models.json');
const CLIP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-kokoro-'));
const CLIP_FILE = path.join(CLIP_DIR, 'clip.wav');

test.skip(process.env.E2E_ENV !== 'mock', 'mock tier is mock-only');

// The fake microphone plays the clip file that the Whisper read-back of test 1 writes.
test.use({
  launchOptions: {
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${CLIP_FILE}`,
    ],
  },
});

test.afterAll(() => {
  fs.rmSync(CLIP_DIR, { recursive: true, force: true });
});

interface KokoroEntry {
  dir: string;
  file: string;
  sha256: string;
  voices: string[];
}

interface WhisperEntry {
  dir: string;
}

interface PlayedBuffer {
  sampleRate: number;
  samples: number[];
  at: number;
  endedAt: number | null;
  stoppedAt: number | null;
}

function readModels(): { version?: number; kokoro?: Partial<KokoroEntry>; whisper?: Partial<WhisperEntry> } | null {
  try {
    return JSON.parse(fs.readFileSync(MODELS_JSON, 'utf8')) as { version?: number; kokoro?: Partial<KokoroEntry>; whisper?: Partial<WhisperEntry> };
  } catch {
    return null;
  }
}

/** The `kokoro` entry of the harness models.json, or null when it is missing or not valid. */
function kokoroEntry(): KokoroEntry | null {
  const raw = readModels();
  const k = raw?.kokoro;
  if (
    raw?.version !== 1 ||
    !k ||
    typeof k.dir !== 'string' ||
    typeof k.file !== 'string' ||
    typeof k.sha256 !== 'string' ||
    !Array.isArray(k.voices) ||
    k.voices.length === 0 ||
    k.voices.some((v) => typeof v !== 'string')
  ) {
    return null;
  }
  return { dir: k.dir, file: k.file, sha256: k.sha256, voices: k.voices };
}

/** Relative paths of the Kokoro and Whisper files the harness folder lacks. */
function missingFiles(): string[] {
  const entry = kokoroEntry();
  if (!entry) return ['models/models.json (no valid kokoro entry)'];
  const whisperDir = readModels()?.whisper?.dir;
  if (typeof whisperDir !== 'string') return ['models/models.json (no whisper entry)'];
  const base = `models/${entry.dir}`;
  const wanted = [
    `${base}/${entry.file}`,
    `${base}/tokenizer.json`,
    `${base}/tokenizer_config.json`,
    ...entry.voices.map((v) => `${base}/voices/${v}.bin`),
    `models/${whisperDir}/config.json`,
    'ort/ort-wasm-simd-threaded.wasm',
    'ort/ort-wasm-simd-threaded.mjs',
  ];
  return wanted.filter((rel) => !fs.existsSync(path.join(WHISPER_DIR, rel)));
}

const missing = missingFiles();
const skipReason = missing.length > 0
  ? `Kokoro or Whisper files are missing under packages/web-agent-whisper/harness/www/web-agent-whisper: ${missing.join(', ')}. Run node packages/web-agent-whisper/bin/copy-assets.mjs copy-assets packages/web-agent-whisper/harness/www/web-agent-whisper --stt tinyasr-en,tinyasr-vi,tinyasr-zh,whisper-base.en --tts kitten-nano-en,pocket-vi,pocket-zh,kokoro-v1.0 from projects/web-agent. These tests never download model files.`
  : '';

/** Writes a 16-bit mono 16 kHz PCM WAV file. */
function writeWav16k(file: string, samples: number[]): void {
  const rate = 16000;
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i += 1) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i]))), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

/** 2 s of silence for the fake microphone, before any test writes a real clip. */
function writeSilentClip(): void {
  writeWav16k(CLIP_FILE, new Array(16000 * 2).fill(0));
}

/** The captured Kokoro sound as 16 kHz samples for Whisper, plus 2 s of silence. */
function writeClipFromSamples(samples24k: number[], sampleRate: number): void {
  const rate = 16000;
  const ratio = sampleRate / rate;
  const speech = Math.ceil(samples24k.length / ratio);
  const frames = speech + rate * 2;
  const out = new Array<number>(frames).fill(0);
  for (let i = 0; i < speech; i += 1) {
    const pos = i * ratio;
    const a = Math.floor(pos);
    const b = Math.min(samples24k.length - 1, a + 1);
    const frac = pos - a;
    out[i] = samples24k[a] * (1 - frac) + samples24k[b] * frac;
  }
  writeWav16k(CLIP_FILE, out);
}

async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve())
      .on('error', reject);
  });
  return hash.digest('hex');
}

async function installSayMockScript(page: Page, spokenText: string, finalReply: string) {
  const sayScript = function sayScript(opts: ProviderCallOptions) {
    const cfg = (window as unknown as { __WA_SAY_CFG__: { text: string; reply: string } }).__WA_SAY_CFG__;
    let lastUserIdx = -1;
    for (let i = 0; i < opts.messages.length; i++) {
      if (opts.messages[i].role === 'user') lastUserIdx = i;
    }
    const after = opts.messages.slice(lastUserIdx + 1);
    const sawSay = after.some(
      (m) =>
        m.role === 'tool' &&
        Array.isArray(m.content) &&
        m.content.some(
          (p) => (p as { type?: string; toolName?: string }).type === 'tool-result'
            && (p as { toolName?: string }).toolName === 'say',
        ),
    );
    if (!sawSay) {
      return { toolCalls: [{ id: 'call_say_1', name: 'say', input: { text: cfg.text } }] };
    }
    return { text: cfg.reply, finishReason: 'stop' };
  };
  await page.addInitScript(
    ({ text, reply }) => {
      (window as unknown as { __WA_SAY_CFG__: { text: string; reply: string } }).__WA_SAY_CFG__ = { text, reply };
    },
    { text: spokenText, reply: finalReply },
  );
  await page.addInitScript(`window.__WA_MOCK_SCRIPT__ = ${sayScript.toString()};`);
}

/** Records every buffer the page plays: sample rate, int16 samples, start, end and stop times. */
async function installAudioTap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const records: PlayedBuffer[] = [];
    const bySource = new WeakMap<AudioBufferSourceNode, PlayedBuffer>();
    type SourceMethod = (this: AudioBufferSourceNode, ...a: number[]) => void;
    const realStart: SourceMethod = Reflect.get(AudioBufferSourceNode.prototype, 'start');
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: number[]) {
      const buffer = this.buffer;
      if (buffer) {
        const data = buffer.getChannelData(0);
        const samples = new Array<number>(data.length);
        for (let i = 0; i < data.length; i += 1) {
          samples[i] = Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767)));
        }
        const rec: PlayedBuffer = {
          sampleRate: buffer.sampleRate,
          samples,
          at: performance.now(),
          endedAt: null,
          stoppedAt: null,
        };
        records.push(rec);
        bySource.set(this, rec);
        // stop() fires `ended` too; endedAt means "the sound ended by itself".
        this.addEventListener('ended', () => { if (rec.stoppedAt === null) rec.endedAt = performance.now(); });
      }
      realStart.apply(this, args);
    };
    const realStop: SourceMethod = Reflect.get(AudioBufferSourceNode.prototype, 'stop');
    AudioBufferSourceNode.prototype.stop = function (this: AudioBufferSourceNode, ...args: number[]) {
      const rec = bySource.get(this);
      if (rec && rec.endedAt === null && rec.stoppedAt === null) rec.stoppedAt = performance.now();
      realStop.apply(this, args);
    };
    window.__WA_KOKORO_PLAYED__ = records;
  });
}

async function played(page: Page): Promise<PlayedBuffer[]> {
  return page.evaluate(() => window.__WA_KOKORO_PLAYED__ ?? []);
}

/** The largest absolute sample over all buffers. A loop, because a spread of 50,000 values can overflow the stack. */
function loudest(buffers: PlayedBuffer[]): number {
  let peak = 0;
  for (const b of buffers) {
    for (const v of b.samples) {
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

/** Opens the harness page and waits for the first panel. `extra` adds query parameters, for example "&panels=2". */
async function openHarness(page: Page, extra = ''): Promise<void> {
  await page.goto(`${HARNESS}${QUERY}${extra}`, { timeout: 30_000 });
  await page.locator(FIRST).waitFor({ state: 'visible', timeout: 15_000 });
}

async function sendChat(page: Page, text: string): Promise<void> {
  await page.locator(`${FIRST} #input`).click();
  await page.keyboard.type(text, { delay: 10 });
  await page.keyboard.press('Enter');
}

/** Waits for the turn of the first panel to start (if it has not yet) and to end. */
async function waitForTurnComplete(page: Page, timeout = 150_000): Promise<void> {
  const running = (v: boolean) => page.waitForFunction(
    ([sel, want]) => (document.querySelector(sel) as unknown as { running?: boolean } | null)?.running === want,
    [FIRST, v] as const,
    { polling: 200, timeout: v ? 8_000 : timeout },
  );
  await running(true).catch(() => {});
  await running(false);
  await page.waitForTimeout(300);
}

async function readComposerValue(page: Page): Promise<string> {
  return page.evaluate((sel) => (document.querySelector(`${sel} #input`) as unknown as { value?: string } | null)?.value ?? '', FIRST);
}

async function shotPanel(page: Page, name: string, theme: 'wa2-dark' | 'wa2-light') {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await page.waitForTimeout(150);
  await page.locator(FIRST).screenshot({ path: path.join(ARTIFACTS_DIR, name) });
}

test.describe('Kokoro voice on the harness page', () => {
  test.skip(skipReason !== '', skipReason);

  test('1. voice on shows ring and percent, becomes ready, and the sound is Kokoro; Whisper reads the words back', async ({ page }) => {
    test.setTimeout(360_000);
    writeSilentClip();

    const entry = kokoroEntry();
    expect(entry).not.toBeNull();
    expect(entry?.dir).toBe('kokoro-v1.0');
    expect(entry?.file).toBe('kokoro-v1.0.onnx');
    expect(entry?.voices[0]).toBe('af_heart');
    expect(await sha256File(path.join(WHISPER_DIR, 'models', entry?.dir ?? '', entry?.file ?? ''))).toBe(entry?.sha256);

    await installFakeSpeech(page);
    await installAudioTap(page);
    await installSayMockScript(page, 'Looking up your orders now.', 'Here are your orders.');

    // Hold the Kokoro model file so the loading state (ring and percent) is observable.
    let releaseModels: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { releaseModels = resolve; });
    await page.route('**/kokoro-v1.0.onnx', async (route) => {
      await held;
      await route.continue();
    });

    await openHarness(page);
    const speaker = page.locator(SPEAKER);
    await speaker.click();
    await expect(speaker).toHaveAttribute('title', /^Turn off agent voice\. Loading natural voice: \d+%$/);
    await expect(speaker).toHaveAttribute('data-progress', /^\d+$/);
    await shotPanel(page, 'kokoro-harness-loading-wa2-dark.png', 'wa2-dark');
    await shotPanel(page, 'kokoro-harness-loading-wa2-light.png', 'wa2-light');

    releaseModels();
    await expect(speaker).toHaveAttribute('title', 'Turn off agent voice', { timeout: 180_000 });
    expect(await speaker.getAttribute('data-progress')).toBeNull();
    await shotPanel(page, 'kokoro-harness-ready-wa2-dark.png', 'wa2-dark');
    await shotPanel(page, 'kokoro-harness-ready-wa2-light.png', 'wa2-light');

    await sendChat(page, 'Give me a spoken update.');
    await waitForTurnComplete(page, 240_000);

    const buffers = await played(page);
    expect(buffers.length).toBeGreaterThanOrEqual(1);
    expect(buffers.every((b) => b.sampleRate === 24000)).toBe(true);
    expect(loudest(buffers)).toBeGreaterThan(327);
    await expect(page.locator(`${FIRST} agent-message-view .tool-step[data-tool-status="done"]`).last())
      .toContainText('Whiskers said: "Looking up your orders now."');
    expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.spoken ?? [])).toEqual([]);

    // Whisper reads the words back: write the captured sound as a 16 kHz WAV, record it with dictation.
    const samples = buffers.flatMap((b) => b.samples);
    writeClipFromSamples(samples, 24000);
    const seconds = samples.length / 24000;
    await page.locator(MIC).click();
    const slot = page.locator(SLOT);
    await expect(slot).toHaveAttribute('data-state', 'listening');
    await page.waitForTimeout(Math.ceil(seconds * 1000) + 2500);
    await page.locator(MIC).click();
    await expect(slot).toHaveAttribute('data-state', 'idle', { timeout: 120_000 });
    const heard = (await readComposerValue(page)).toLowerCase();
    expect(heard).toContain('looking');
    expect(heard).toContain('orders');
  });

  test('2. every request stays on the page origin', async ({ page }) => {
    test.setTimeout(360_000);
    await installFakeSpeech(page);
    await installAudioTap(page);
    await installSayMockScript(page, 'Looking up your orders now.', 'Here are your orders.');
    const allowedOrigin = new URL(HARNESS).origin;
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
      await route.continue();
    });

    await openHarness(page);
    await page.locator(SPEAKER).click();
    await expect(page.locator(SPEAKER)).toHaveAttribute('title', 'Turn off agent voice', { timeout: 180_000 });
    await sendChat(page, 'Give me a spoken update.');
    await waitForTurnComplete(page, 240_000);

    expect((await played(page)).length).toBeGreaterThanOrEqual(1);
    expect(externalRequests).toEqual([]);
    for (const part of [
      'models/models.json',
      'models/kokoro-v1.0/kokoro-v1.0.onnx',
      'models/kokoro-v1.0/voices/af_heart.bin',
      'ort-wasm-simd-threaded.wasm',
      'ort-wasm-simd-threaded.mjs',
    ]) {
      expect(requestedPaths.some((p) => p.includes(part)), `a request for ${part}`).toBe(true);
    }
    for (const p of requestedPaths) expect(p).not.toMatch(/huggingface\.co|jsdelivr/i);
  });

  test('3. a 404 model file falls back to the system voice; off and on with the model back speaks with Kokoro', async ({ page }) => {
    test.setTimeout(360_000);
    const entry = kokoroEntry();
    await installFakeSpeech(page);
    await installAudioTap(page);
    await installSayMockScript(page, 'Checking your orders now.', 'Here are your orders.');
    let broken = true;
    await page.route(`**/web-agent-whisper/models/${entry?.dir ?? ''}/${entry?.file ?? ''}`, async (route) => {
      if (broken) await route.fulfill({ status: 404, body: 'missing' });
      else await route.continue();
    });

    await openHarness(page);
    const speaker = page.locator(SPEAKER);
    await speaker.click();
    await expect(speaker).toHaveAttribute('title', 'Turn off agent voice');

    await sendChat(page, 'Give me a spoken update.');
    await expect.poll(() => page.evaluate(() => window.__WA_FAKE_SPEECH__?.hasCurrent() ?? false)).toBe(true);
    await page.evaluate(() => window.__WA_FAKE_SPEECH__?.endCurrent());
    await waitForTurnComplete(page);
    expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.spoken.map((s) => s.text) ?? []))
      .toEqual(['Checking your orders now.']);
    expect((await played(page)).length).toBe(0);

    // Off, bring the model file back, on again: the next attempt loads Kokoro.
    await speaker.click();
    await expect(speaker).toHaveAttribute('title', 'Turn on agent voice');
    broken = false;
    await speaker.click();
    await expect(speaker).toHaveAttribute('title', 'Turn off agent voice', { timeout: 180_000 });

    await sendChat(page, 'Give me another update.');
    await waitForTurnComplete(page, 240_000);
    expect((await played(page)).length).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.spoken.map((s) => s.text) ?? []))
      .toEqual(['Checking your orders now.']);
  });

  test('4. turning the voice off in the middle of a sentence stops the sound and shows the voice-off text', async ({ page }) => {
    test.setTimeout(360_000);
    await installFakeSpeech(page);
    await installAudioTap(page);
    await installSayMockScript(
      page,
      'The first sentence is long enough to keep the speaker busy for a while. The second sentence gives the test time to press the button. A third sentence follows it.',
      'Stopped in text.',
    );

    await openHarness(page);
    const speaker = page.locator(SPEAKER);
    await speaker.click();
    await expect(speaker).toHaveAttribute('title', 'Turn off agent voice', { timeout: 180_000 });

    await sendChat(page, 'Give me a long spoken update.');
    await expect.poll(
      () => page.evaluate(() => (window.__WA_KOKORO_PLAYED__ ?? []).some((b) => b.at > 0 && b.endedAt === null && b.stoppedAt === null)),
      { timeout: 240_000 },
    ).toBe(true);
    const before = (await played(page)).length;
    await speaker.click();
    await expect(speaker).toHaveAttribute('title', 'Turn on agent voice');
    await waitForTurnComplete(page);

    const all = await played(page);
    const stopped = all.filter((b) => b.stoppedAt !== null);
    expect(stopped.length).toBeGreaterThanOrEqual(1);
    const first = stopped[0];
    expect(first.endedAt).toBeNull();
    const duration = (first.samples.length / first.sampleRate) * 1000;
    expect(first.stoppedAt !== null && first.stoppedAt - first.at).toBeLessThan(duration);
    expect(all.some((b) => first.stoppedAt !== null && b.at > first.stoppedAt)).toBe(false);
    expect(all.length).toBeLessThanOrEqual(before + 1);
    await expect(page.locator(`${FIRST} agent-message-view .tool-step[data-tool-status="done"]`).last())
      .toContainText('Whiskers could not speak: the agent voice is off.');
    await expect(page.locator(`${FIRST} agent-message-view .assistant .content`).last())
      .toContainText('Stopped in text.');
    expect(await page.evaluate(() => window.__WA_FAKE_SPEECH__?.spoken ?? [])).toEqual([]);
  });

  test('5. two panels request the model file once', async ({ page }) => {
    test.setTimeout(360_000);
    await installFakeSpeech(page);
    const modelRequests: string[] = [];
    page.context().on('request', (req) => { // the context also sees the workers
      if (req.url().includes('/models/kokoro-v1.0/kokoro-v1.0.onnx')) modelRequests.push(req.url());
    });

    await openHarness(page, '&panels=2');
    const firstSpeaker = page.locator(SPEAKER);
    await firstSpeaker.click();
    await expect(firstSpeaker).toHaveAttribute('title', 'Turn off agent voice', { timeout: 180_000 });

    // The second panel has its own providers and its own chat, in the same page.
    const secondSpeaker = page.locator(SECOND_SPEAKER);
    await expect(secondSpeaker).toHaveAttribute('title', 'Turn on agent voice');
    await secondSpeaker.click();
    await expect(secondSpeaker).toHaveAttribute('title', 'Turn off agent voice', { timeout: 60_000 });

    expect(modelRequests).toHaveLength(1);
  });
});
