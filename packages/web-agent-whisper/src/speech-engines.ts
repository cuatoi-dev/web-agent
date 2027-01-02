import type { SttEngine } from "./runtime.types.js";
import type { SpeechChoice, SpeechEngines } from "./speech.types.js";
import type { WhisperEngine } from "./types.js";

/** Live's limit for one transcription of a loaded model: 30 s plus three times the audio (16 kHz samples). */
export function liveTranscribeLimitMs(audio: Float32Array): number {
  return 30_000 + Math.ceil((audio.length / 16_000) * 3 * 1000);
}

/**
 * One engine per model and language. `choose` may answer at once (models.json already read) or later.
 * An engine that is no longer chosen is disposed when the chosen one has loaded, not before: a failed
 * load keeps the old one, and speech during the load is kept by the caller.
 */
export function createSpeechEngines(
  choose: () => SpeechChoice | Promise<SpeechChoice>,
  create: (choice: SpeechChoice) => WhisperEngine,
): SpeechEngines {
  const engines = new Map<string, WhisperEngine>();
  const listeners = new Set<(pct: number) => void>();
  let selected: WhisperEngine | null = null;
  let selecting = 0;
  const running = new Map<WhisperEngine, number>(); // transcriptions in work, per engine

  /** Ends one engine: its worker and every call in it. The next call makes a new engine (the cache makes it fast). */
  function end(engine: WhisperEngine): void {
    for (const [key, e] of engines) if (e === engine) engines.delete(key);
    running.delete(engine);
    if (selected === engine) selected = null;
    engine.dispose();
  }

  async function transcribeIn(engine: WhisperEngine, audio: Float32Array, limitMs?: number): Promise<string> {
    if (limitMs !== undefined) await engine.ensureLoaded(); // the load has its own limit; this one starts after it
    running.set(engine, (running.get(engine) ?? 0) + 1);
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const job = engine.transcribe(audio);
      if (limitMs === undefined) return await job;
      return await Promise.race([
        job,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            end(engine); // no answer: the worker may be dead without an event
            reject(new Error(`the transcription took longer than ${Math.round(limitMs / 1000)} s`));
          }, limitMs);
        }),
      ]);
    } finally {
      if (timer !== null) clearTimeout(timer);
      const n = (running.get(engine) ?? 1) - 1;
      if (n > 0) running.set(engine, n);
      else running.delete(engine);
    }
  }

  function take(c: SpeechChoice): WhisperEngine {
    if (selected) return selected; // another call chose while this one waited
    const key = `${c.model?.id ?? ""}|${c.language ?? ""}`;
    let engine = engines.get(key);
    if (!engine) {
      const made = create(c);
      made.onProgress((pct) => {
        if (selected === made) for (const l of listeners) l(pct);
      });
      engines.set(key, made);
      engine = made;
    }
    selected = engine;
    return engine;
  }

  function select(): WhisperEngine | Promise<WhisperEngine> {
    if (selected) return selected;
    const c = choose();
    if (!(c instanceof Promise)) return take(c);
    selecting += 1;
    return c.then(
      (choice) => {
        selecting -= 1;
        return take(choice);
      },
      (e: unknown) => {
        selecting -= 1;
        throw e;
      },
    );
  }

  async function load(engine: WhisperEngine): Promise<void> {
    await engine.ensureLoaded();
    if (selected !== engine) return;
    for (const [key, other] of engines) {
      if (other === engine) continue;
      other.dispose();
      engines.delete(key);
    }
  }

  return {
    reselect() {
      selected = null;
    },
    ensureLoaded() {
      const e = select();
      return e instanceof Promise ? e.then(load) : load(e);
    },
    isLoading: () => (selected?.isLoading() ?? false) || selecting > 0,
    isStarting: () => selected?.isStarting() ?? false,
    percent: () => selected?.percent() ?? 0,
    onProgress(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    transcribe(audio, limitMs) {
      const e = select();
      return e instanceof Promise ? e.then((x) => transcribeIn(x, audio, limitMs)) : transcribeIn(e, audio, limitMs);
    },
    cancelTranscription() {
      const e = selected;
      if (e && !e.isLoading() && (running.get(e) ?? 0) > 0) end(e);
    },
    dispose() {
      for (const e of engines.values()) e.dispose();
      engines.clear();
      running.clear();
      selected = null;
      listeners.clear();
    },
  };
}

/** A runtime's engine in the shape that dictation and Live use. A failed call loads again at the next one. */
export function engineFromRuntime(engine: SttEngine): WhisperEngine {
  let loading: Promise<void> | null = null;
  let loaded = false;
  let busy = false;
  let starting = false;
  let pct = 0;
  const listeners = new Set<(pct: number) => void>();

  function onPercent(p: number): void {
    pct = p;
    for (const l of listeners) l(p);
  }

  function ensureLoaded(): Promise<void> {
    if (loaded) return Promise.resolve();
    if (loading) return loading;
    busy = true;
    starting = false;
    pct = 0;
    loading = engine.load(onPercent, () => {
      if (starting) return;
      starting = true;
      for (const l of listeners) l(pct); // the status line says that the model starts
    }).then(
      () => {
        busy = false;
        starting = false;
        loaded = true;
        loading = null;
        onPercent(100);
      },
      (e: unknown) => {
        busy = false;
        starting = false;
        loading = null;
        for (const l of listeners) l(pct); // the status line leaves the load state
        throw e;
      },
    );
    return loading;
  }

  return {
    ensureLoaded,
    isLoading: () => busy,
    isStarting: () => busy && starting,
    percent: () => pct,
    onProgress(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async transcribe(audio) {
      await ensureLoaded();
      try {
        return await engine.transcribe(audio);
      } catch (e) {
        loaded = false; // an engine trap ends its worker: the next call loads again
        throw e;
      }
    },
    dispose() {
      listeners.clear();
      loaded = false;
      loading = null;
      engine.dispose();
    },
  };
}
