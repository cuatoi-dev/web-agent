import { vi } from "vitest";
import type {
  AudioBufferLike, CacheLike, CacheStorageLike, KokoroRequest, KokoroResponse, KokoroWorkerLike,
} from "./kokoro.types.js";

export class FakeKokoroWorker implements KokoroWorkerLike {
  posted: KokoroRequest[] = [];
  terminated = false;
  onmessage: KokoroWorkerLike["onmessage"] = null;
  onerror: KokoroWorkerLike["onerror"] = null;
  postMessage(m: KokoroRequest): void { this.posted.push(m); }
  terminate(): void { this.terminated = true; }
  emit(m: KokoroResponse): void { this.onmessage?.({ data: m } as MessageEvent<KokoroResponse>); }
  crash(message = "worker died"): void { this.onerror?.({ message, preventDefault() {} } as unknown as ErrorEvent); }
  speaks(): Array<Extract<KokoroRequest, { type: "speak" }>> {
    return this.posted.filter((m): m is Extract<KokoroRequest, { type: "speak" }> => m.type === "speak");
  }
  ready(voices = ["af_heart"]): void { this.emit({ type: "ready", voices }); }
  answer(id: number, length = 2400): void {
    this.emit({ type: "audio", id, samples: new Float32Array(length).fill(id / 100), sampleRate: 24000 });
  }
}

export function workerFactory(): { workers: FakeKokoroWorker[]; createWorker: () => FakeKokoroWorker } {
  const workers: FakeKokoroWorker[] = [];
  return { workers, createWorker: () => { const w = new FakeKokoroWorker(); workers.push(w); return w; } };
}

export class FakeBuffer implements AudioBufferLike {
  data: Float32Array | null = null;
  constructor(readonly length: number, readonly sampleRate: number) {}
  copyToChannel(source: Float32Array): void { this.data = source.slice(); }
}

export class FakeSource {
  buffer: FakeBuffer | null = null;
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  connected: unknown[] = [];
  connect(destination?: unknown): void { this.connected.push(destination); }
  start(): void { this.started = true; }
  stop(): void { this.stopped = true; }
  /** The sound reached its end. */
  end(): void { this.onended?.(); }
}

export class FakeGain {
  gain = {
    value: 1,
    setTargetAtTime: vi.fn((target: number) => { this.gain.value = target; }),
  };
  connected: unknown = null;
  connect(destination: unknown): void { this.connected = destination; }
}

export class FakeAudioContext {
  state = "running";
  destination = {};
  currentTime = 0;
  gains: FakeGain[] = [];
  sources: FakeSource[] = [];
  /** Set to a never-settling promise for a blocked context. */
  resumeWith: Promise<void> | null = null;
  resume = vi.fn((): Promise<void> => this.resumeWith ?? Promise.resolve().then(() => { this.state = "running"; }));
  createBuffer(_channels: number, length: number, sampleRate: number): FakeBuffer { return new FakeBuffer(length, sampleRate); }
  createBufferSource(): FakeSource { const s = new FakeSource(); this.sources.push(s); return s; }
  createGain(): FakeGain { const g = new FakeGain(); this.gains.push(g); return g; }
}

export class FakeCache implements CacheLike {
  entries = new Map<string, Uint8Array>();
  failPut = false;
  match(key: string): Promise<Response | undefined> {
    const b = this.entries.get(key);
    return Promise.resolve(b ? new Response(b.slice()) : undefined);
  }
  async put(key: string, res: Response): Promise<void> {
    if (this.failPut) throw new DOMException("quota", "QuotaExceededError");
    this.entries.set(key, new Uint8Array(await res.arrayBuffer()));
  }
  keys(): Promise<readonly Request[]> { return Promise.resolve([...this.entries.keys()].map((k) => new Request(k))); }
  delete(key: string | Request): Promise<boolean> { return Promise.resolve(this.entries.delete(typeof key === "string" ? key : key.url)); }
}

export class FakeCacheStorage implements CacheStorageLike {
  caches = new Map<string, FakeCache>();
  deleted: string[] = [];
  open(name: string): Promise<FakeCache> {
    let c = this.caches.get(name);
    if (!c) { c = new FakeCache(); this.caches.set(name, c); }
    return Promise.resolve(c);
  }
  delete(name: string): Promise<boolean> { this.deleted.push(name); return Promise.resolve(this.caches.delete(name)); }
}

/** A Response whose body arrives in `chunks` pieces; `length: false` sends no Content-Length. */
export function streamResponse(bytes: Uint8Array, chunks = 4, length = true): Response {
  const size = Math.ceil(bytes.length / chunks);
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.length) { c.close(); return; }
      c.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
  return new Response(body, { headers: length ? { "Content-Length": String(bytes.length) } : {} });
}

export const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
