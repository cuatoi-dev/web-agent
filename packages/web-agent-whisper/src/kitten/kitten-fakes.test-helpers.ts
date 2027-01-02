import type {
  KittenLibs, KittenModelFn, KittenRequest, KittenResponse, KittenTokenizerFn, KittenWorkerLike,
} from "./kitten.types.js";
import type { KokoroTensorLike } from "../kokoro.types.js";

/** A `.npy` file of a float32 [rows, cols] array. `fill(i)` gives element i. */
export function makeNpy(rows = 510, cols = 256, fill: (i: number) => number = (i) => i): Uint8Array {
  const header = `{'descr': '<f4', 'fortran_order': False, 'shape': (${rows}, ${cols}), }`;
  const padded = header + " ".repeat((64 - ((10 + header.length + 1) % 64)) % 64) + "\n";
  const out = new Uint8Array(10 + padded.length + rows * cols * 4);
  out.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0]);
  out[8] = padded.length & 0xff;
  out[9] = (padded.length >> 8) & 0xff;
  out.set(new TextEncoder().encode(padded), 10);
  const data = new Float32Array(out.buffer, 10 + padded.length, rows * cols);
  for (let i = 0; i < data.length; i++) data[i] = fill(i);
  return out;
}

/** A zip of the named files. `deflate(name)` puts that entry in with compression method 8. */
export async function makeZip(
  files: Record<string, Uint8Array>,
  deflate: (name: string) => Promise<Uint8Array> | null = () => null,
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const dir: { name: Uint8Array; method: number; size: number; at: number }[] = [];
  let at = 0;
  const push = (b: Uint8Array): void => {
    parts.push(b);
    at += b.length;
  };
  for (const [name, raw] of Object.entries(files)) {
    const deflated = await deflate(name);
    const data = deflated ?? raw;
    const method = deflated ? 8 : 0;
    const nameBytes = enc.encode(name);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    dir.push({ name: nameBytes, method, size: data.length, at });
    push(local);
    push(data);
  }
  const dirStart = at;
  for (const e of dir) {
    const c = new Uint8Array(46 + e.name.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, e.method, true);
    cv.setUint32(20, e.size, true);
    cv.setUint16(28, e.name.length, true);
    cv.setUint32(42, e.at, true);
    c.set(e.name, 46);
    push(c);
  }
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, dir.length, true);
  ev.setUint16(10, dir.length, true);
  ev.setUint32(12, at - dirStart, true);
  ev.setUint32(16, dirStart, true);
  push(eocd);
  const out = new Uint8Array(at);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** voices_en.npz with the two voices of these tests: serena (1) and danny (2). */
export async function voicesNpz(): Promise<Uint8Array> {
  return makeZip({
    "serena.npy": makeNpy(510, 256, () => 1),
    "danny.npy": makeNpy(510, 256, () => 2),
  });
}

export class FakeKittenWorker implements KittenWorkerLike {
  posted: KittenRequest[] = [];
  terminated = false;
  onmessage: KittenWorkerLike["onmessage"] = null;
  onerror: KittenWorkerLike["onerror"] = null;
  postMessage(m: KittenRequest): void {
    this.posted.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
  emit(m: KittenResponse): void {
    this.onmessage?.({ data: m } as MessageEvent<KittenResponse>);
  }
  speaks(): Array<Extract<KittenRequest, { type: "speak" }>> {
    return this.posted.filter((m): m is Extract<KittenRequest, { type: "speak" }> => m.type === "speak");
  }
}

export function kittenWorkerFactory(): { workers: FakeKittenWorker[]; createWorker: () => FakeKittenWorker } {
  const workers: FakeKittenWorker[] = [];
  return { workers, createWorker: () => { const w = new FakeKittenWorker(); workers.push(w); return w; } };
}

/** The libraries the handler sees: a fake tokenizer, ORT session and a KokoroTTS with the same calls as 1.2.1. */
export function fakeLibs(over: {
  inputNames?: string[];
  outputNames?: string[];
  tokenize?: (text: string) => number[];
  sampleCount?: number;
  sampleValue?: number;
  failRun?: string;
} = {}) {
  const fed: Array<Record<string, { data: unknown; dims: readonly number[] }>> = [];
  const tokened: string[] = [];
  const generated: Array<{ voice: string; speed: number }> = [];
  const libs = {
    fed,
    tokened,
    generated,
    transformers: {
      env: {
        allowRemoteModels: true, allowLocalModels: false, localModelPath: "",
        backends: { onnx: { wasm: { wasmPaths: "" } } },
      },
      AutoTokenizer: {
        from_pretrained: () => Promise.resolve((text: string) => {
          tokened.push(text);
          const ids = over.tokenize?.(text) ?? [1, 2, 3];
          return { input_ids: { type: "int64", data: BigInt64Array.from(ids, (n) => BigInt(n)), dims: [1, ids.length] } };
        }),
      },
    },
    ort: {
      env: { wasm: { wasmPaths: "" } },
      Tensor: class {
        constructor(readonly type: string, readonly data: unknown, readonly dims: readonly number[]) {}
      },
      InferenceSession: {
        create: () => Promise.resolve({
          inputNames: over.inputNames ?? ["input_ids", "style", "speed"],
          outputNames: over.outputNames ?? ["waveform"],
          run: (feeds: Record<string, unknown>) => {
            fed.push(feeds as never);
            if (over.failRun) return Promise.reject(new Error(over.failRun));
            const n = over.sampleCount ?? 4;
            return Promise.resolve({ waveform: { type: "float32", data: new Float32Array(n).fill(over.sampleValue ?? 0.5), dims: [1, n] } });
          },
          release: () => Promise.resolve(),
        }),
      },
    },
    KokoroTTS: class {
      readonly voices = {};
      constructor(readonly model: KittenModelFn, readonly tokenizer: KittenTokenizerFn) {}
      async generate(text: string, options: { voice: string; speed: number }) {
        generated.push({ voice: options.voice, speed: options.speed });
        const { input_ids } = this.tokenizer(text, { truncation: true });
        return this.generate_from_ids(input_ids, options);
      }
      async generate_from_ids(ids: KokoroTensorLike, options?: { voice?: string; speed?: number }) {
        const out = await this.model({
          input_ids: ids,
          speed: { type: "float32", data: Float32Array.from([options?.speed ?? 1]), dims: [1] },
        });
        return { audio: new Float32Array(out.waveform.data as Float32Array), sampling_rate: 24000 };
      }
    },
    inflate: (data: Uint8Array) => Promise.resolve(data),
  };
  return libs as unknown as KittenLibs & {
    fed: typeof fed; tokened: typeof tokened; generated: typeof generated;
  };
}
