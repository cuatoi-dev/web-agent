import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { ChatPanelProbe, ComposerInputProbe } from './dom-types';

export type ClipName = 'A' | 'B' | 'gap' | 'silence' | 'once';

const RATE = 16000;
const bytes = (seconds: number): number => Math.round(seconds * RATE) * 2; // PCM bytes
const silence = (seconds: number): Buffer => Buffer.alloc(bytes(seconds), 0);

/** A new temporary folder for the clip file. The caller removes it. */
export function makeClipDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wa-live-'));
}

interface WavParts {
  fmt: Buffer;
  data: Buffer;
}

function readWav(file: string): WavParts {
  const buf = fs.readFileSync(file);
  let fmt: Buffer | null = null;
  let data: Buffer | null = null;
  let offset = 12; // after RIFF, size, WAVE
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = buf.subarray(offset + 8, offset + 8 + size);
    if (id === 'fmt ') fmt = body;
    if (id === 'data') data = body;
    offset += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`${file} has no fmt or data chunk`);
  return { fmt, data };
}

function writeWav(file: string, fmt: Buffer, parts: Buffer[]): void {
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + 8 + fmt.length + 8 + body.length, 4);
  header.write('WAVE', 8, 'ascii');
  const fmtHead = Buffer.alloc(8);
  fmtHead.write('fmt ', 0, 'ascii');
  fmtHead.writeUInt32LE(fmt.length, 4);
  const dataHead = Buffer.alloc(8);
  dataHead.write('data', 0, 'ascii');
  dataHead.writeUInt32LE(body.length, 4);
  fs.writeFileSync(file, Buffer.concat([header, fmtHead, fmt, dataHead, body]));
}

/**
 * Write one of the test clips to the file the fake microphone reads. The clips are
 * cut from the JFK fixture. Chrome loops the file, so a clip repeats on its own.
 */
export function writeClip(file: string, name: ClipName): void {
  const { fmt, data } = readWav(path.resolve(__dirname, 'fixtures/voice-jfk.wav'));
  if (name === 'A') writeWav(file, fmt, [data, silence(9)]);
  else if (name === 'B')
    writeWav(file, fmt, [
      data.subarray(bytes(0.10), bytes(2.10)), silence(9),
      data.subarray(bytes(8.10), bytes(10.50)), silence(9),
    ]);
  else if (name === 'gap')
    // two phrases with 1.5 s of silence between them: one message, and the model must keep both
    writeWav(file, fmt, [
      data.subarray(bytes(0.30), bytes(2.00)), silence(1.5),
      data.subarray(bytes(3.30), bytes(4.30)), silence(9),
    ]);
  else if (name === 'once') writeWav(file, fmt, [data, silence(60)]);
  else writeWav(file, fmt, [silence(12)]);
}

interface ModelsJson {
  whisper: { dir: string; dtype: string };
  vad: { file: string };
}

/** Relative paths of the speech model files that the cat-store build folder lacks. */
export function missingModelFiles(catStoreDir: string): string[] {
  const root = path.join(catStoreDir, 'dist/web/web-agent-whisper');
  let models: ModelsJson;
  try {
    models = JSON.parse(fs.readFileSync(path.join(root, 'models/models.json'), 'utf8')) as ModelsJson;
    if (!models.whisper?.dir || !models.whisper.dtype || !models.vad?.file) throw new Error('invalid');
  } catch {
    return ['models/models.json'];
  }
  const suffix = models.whisper.dtype === 'fp32' ? '' : models.whisper.dtype === 'q8' ? '_quantized' : `_${models.whisper.dtype}`;
  const dir = `models/${models.whisper.dir}`;
  const wanted = [
    `${dir}/onnx/encoder_model${suffix}.onnx`,
    `${dir}/onnx/decoder_model_merged${suffix}.onnx`,
    `${dir}/config.json`,
    `${dir}/generation_config.json`,
    `${dir}/preprocessor_config.json`,
    `${dir}/tokenizer.json`,
    `${dir}/tokenizer_config.json`,
    `models/${models.vad.file}`,
    'ort/ort-wasm-simd-threaded.wasm',
    'ort/ort-wasm-simd-threaded.mjs',
  ];
  return wanted.filter((rel) => !fs.existsSync(path.join(root, rel)));
}

/** Record every audio track getUserMedia returns, and let a test refuse the microphone. */
export async function installMicRecorder(page: Page, deny = false): Promise<void> {
  await page.addInitScript((denyAtStart) => {
    window.__WA_LIVE_TRACKS__ = [];
    window.__WA_DENY_MIC__ = denyAtStart;
    const md = navigator.mediaDevices;
    const original = md.getUserMedia.bind(md);
    md.getUserMedia = async (constraints?: MediaStreamConstraints) => {
      if (window.__WA_DENY_MIC__) throw new DOMException('Permission denied', 'NotAllowedError');
      const stream = await original(constraints);
      window.__WA_LIVE_TRACKS__!.push(...stream.getAudioTracks());
      return stream;
    };
  }, deny);
}

export async function setMicDenied(page: Page, deny: boolean): Promise<void> {
  await page.evaluate((value) => {
    window.__WA_DENY_MIC__ = value;
  }, deny);
}

export async function trackStates(page: Page): Promise<string[]> {
  return page.evaluate(() => (window.__WA_LIVE_TRACKS__ ?? []).map((t) => t.readyState));
}

/** A mock agent that answers every turn with the same short text. */
export async function installMockAgent(page: Page, reply = 'ok'): Promise<void> {
  await page.addInitScript((r) => {
    window.__WA_MOCK_SCRIPT__ = { text: r, finishReason: 'stop' };
  }, reply);
}

const HOLD_MS = 777000;

/**
 * A mock agent that holds its first turn. The mock provider waits with setTimeout, so
 * a timer for exactly HOLD_MS is kept aside until releaseHold() runs it. Every call is
 * recorded in window.__WA_LIVE_REQS__.
 */
export async function installMockHold(page: Page): Promise<void> {
  await page.addInitScript((holdMs) => {
    window.__WA_HELD_TIMERS__ = [];
    const realSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (ms === holdMs && typeof fn === 'function') {
        window.__WA_HELD_TIMERS__!.push(fn as () => void);
        return 0;
      }
      return realSetTimeout(fn, ms, ...args);
    }) as typeof window.setTimeout;
  }, HOLD_MS);

  const liveMock = function liveMock(opts: { messages: Array<{ role: string; content: unknown }> }) {
    const flatten = (m: { role: string; content: unknown }) => {
      let text = '';
      if (typeof m.content === 'string') text = m.content;
      else if (Array.isArray(m.content)) {
        text = m.content
          .filter((p) => (p as { type?: string }).type === 'text')
          .map((p) => (p as { text: string }).text)
          .join('\n');
      }
      return { role: m.role, text };
    };
    window.__WA_LIVE_REQS__ = window.__WA_LIVE_REQS__ ?? [];
    window.__WA_LIVE_REQS__.push(opts.messages.map(flatten));
    if (!window.__WA_LIVE_RELEASED__) return { text: 'Holding the turn.', finishReason: 'stop', delayMs: 777000 };
    return { text: `Reply number ${window.__WA_LIVE_REQS__.length}.`, finishReason: 'stop' };
  };
  await page.addInitScript(`window.__WA_MOCK_SCRIPT__ = ${liveMock.toString()};`);
}

/** Let the held turn finish, and make every later turn answer at once. */
export async function releaseHold(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__WA_LIVE_RELEASED__ = true;
    const held = window.__WA_HELD_TIMERS__ ?? [];
    window.__WA_HELD_TIMERS__ = [];
    for (const fn of held) fn();
  });
}

export async function modelRequests(page: Page): Promise<Array<Array<{ role: string; text: string }>>> {
  return page.evaluate(() => window.__WA_LIVE_REQS__ ?? []);
}

export async function readComposerValue(page: Page): Promise<string> {
  return page.evaluate(() => {
    const field = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot
      ?.querySelector('agent-chat-panel #input') as ComposerInputProbe | null;
    return field?.value ?? '';
  });
}

export async function activeSessionId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot
      ?.querySelector('agent-chat-panel') as ChatPanelProbe | null;
    return panel?._state?.activeSessionId ?? '';
  });
}

export async function isRunning(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const panel = (document.querySelector('cat-agent-widget')?.shadowRoot ?? document)
      .querySelector('web-agent-bubble')?.shadowRoot
      ?.querySelector('agent-chat-panel') as ChatPanelProbe | null;
    return panel?.running === true;
  });
}
