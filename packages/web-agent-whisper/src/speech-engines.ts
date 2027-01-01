import type { SttEngine } from "./runtime.types.js";
import type { SpeechChoice, SpeechEngines } from "./speech.types.js";
import type { WhisperEngine } from "./types.js";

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
    return c instanceof Promise ? c.then(take) : take(c);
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
    isLoading: () => selected?.isLoading() ?? false,
    percent: () => selected?.percent() ?? 0,
    onProgress(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    transcribe(audio) {
      const e = select();
      return e instanceof Promise ? e.then((x) => x.transcribe(audio)) : e.transcribe(audio);
    },
    dispose() {
      for (const e of engines.values()) e.dispose();
      engines.clear();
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
    pct = 0;
    loading = engine.load(onPercent).then(
      () => {
        busy = false;
        loaded = true;
        loading = null;
        onPercent(100);
      },
      (e: unknown) => {
        busy = false;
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
