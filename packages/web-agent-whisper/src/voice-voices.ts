import type { ToolOutcome } from "@cuatoi/web-agent-core";
import type { VoiceEngine, VoiceModel } from "./runtime.types.js";
import { splitPieces } from "./speech-split.js";
import type { SpeechGate, VoiceCache, VoiceCacheDeps, VoicePiece, VoiceRecord, VoiceWait } from "./voice.types.js";
import { BLOCKED_TEXT, stopResult, TIMEOUT_TEXT, VOICE_LOAD_TEXT } from "./voice-texts.js";

/** At most this many voices are loaded at once. */
export const MAX_LOADED_VOICES = 2;
/** A piece that takes longer than this fails with "Speech timed out."; the engine is disposed and loads again. */
export const PIECE_LIMIT_MS = 120_000;

function why(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The loaded voices of the page: at most two, the one unused longest goes first, never one that speaks. */
export function createVoiceCache(deps: VoiceCacheDeps): VoiceCache {
  const records = new Map<string, VoiceRecord>();
  let tick = 0;

  function disposeRecord(rec: VoiceRecord): void {
    if (records.get(rec.model.id) === rec) records.delete(rec.model.id);
    rec.disposed = true;
    try {
      rec.engine.dispose();
    } catch {
      // a dead worker is already gone
    }
  }

  function loadedOthers(except: string): VoiceRecord[] {
    return [...records.values()].filter(
      (r) => r.model.id !== except && (r.state === "ready" || r.state === "loading"),
    );
  }

  /** Makes room for one more voice: dispose the loaded voice unused longest that is not speaking. */
  function makeRoom(except: string): void {
    while (loadedOthers(except).length >= MAX_LOADED_VOICES) {
      const victim = loadedOthers(except)
        .filter((r) => !r.speaking && !r.inUse)
        .sort((a, b) => a.lastUsed - b.lastUsed)[0];
      if (!victim) break; // a speaking voice and one a `say` waits for are never removed
      disposeRecord(victim);
    }
  }

  function reportFailure(rec: VoiceRecord, e: unknown): void {
    if (rec.reported === rec.attempt) return;
    rec.reported = rec.attempt;
    console.warn(
      `[web-agent-whisper] The natural voice could not load (${why(e)}). The system voice speaks instead. `
        + "Run web-agent-whisper copy-assets to add the voice files.",
    );
    deps.onError?.({ code: "voice-load", message: VOICE_LOAD_TEXT });
  }

  function acquire(model: VoiceModel): VoiceRecord {
    const have = records.get(model.id);
    if (have) return have;
    const runtime = deps.runtimeOf(model);
    if (!runtime) throw new Error(`models.json: the voice model "${model.id}" needs the runtime "${model.runtime}"`);
    makeRoom(model.id);
    const engine: VoiceEngine = runtime.createVoice(model, deps.context(model));
    const rec: VoiceRecord = {
      model, engine, state: "idle", percent: 0, attempt: 0, reported: 0, lastUsed: 0,
      speaking: false, inUse: false, disposed: false, loading: null,
    };
    records.set(model.id, rec);
    return rec;
  }

  function load(rec: VoiceRecord, restart = false): Promise<void> {
    if (!restart && rec.state === "loading" && rec.loading) return rec.loading;
    rec.attempt += 1;
    const attempt = rec.attempt;
    const fresh = rec.state !== "ready";
    if (fresh) {
      rec.state = "loading";
      rec.percent = 0;
      deps.onChange(rec);
    }
    const p = rec.engine.load((pct) => {
      if (rec.attempt !== attempt || rec.disposed) return;
      rec.percent = pct;
      deps.onChange(rec);
    }).then(
      () => {
        // A voice the cache replaced while it loaded: its late result is ignored, not reported.
        if (rec.attempt !== attempt || rec.disposed) return;
        rec.state = "ready";
        rec.percent = 100;
        rec.loading = null;
        deps.onChange(rec);
      },
      (e: unknown) => {
        if (rec.disposed) return; // replaced while loading: silent, and no unhandled rejection
        if (rec.attempt === attempt) {
          rec.state = "failed";
          rec.loading = null;
          reportFailure(rec, e);
          deps.onChange(rec);
        }
        throw e;
      },
    );
    rec.loading = p;
    return p;
  }

  function pieceFailed(error: unknown): ToolOutcome {
    if ((error as { kind?: unknown } | null)?.kind === "timeout") return pieceTimeout();
    const message = `Speech failed: ${why(error)}.`;
    deps.onError?.({ code: "speech-failed", message });
    return { content: message, isError: true };
  }

  function pieceTimeout(): ToolOutcome {
    deps.onError?.({ code: "timeout", message: TIMEOUT_TEXT });
    return { content: TIMEOUT_TEXT, isError: true };
  }

  async function speak(rec: VoiceRecord, text: string, language: string, gate: SpeechGate): Promise<ToolOutcome> {
    const pieces = splitPieces(text, language);
    const abort = new AbortController();
    const unstop = gate.onStop(() => abort.abort());
    const ask = (piece: string): Promise<VoicePiece> => {
      const p = rec.engine.make(piece, { speed: deps.rate, signal: abort.signal });
      p.catch(() => undefined); // read below; this only stops an "unhandled rejection"
      return p;
    };
    rec.speaking = true;
    try {
      let next: Promise<VoicePiece> | null = ask(pieces[0]);
      for (let i = 0; next !== null; i++) {
        const job: Promise<VoicePiece> = next;
        let timer: ReturnType<typeof deps.setTimeout> | null = null;
        const limit = new Promise<VoiceWait>((resolve) => {
          timer = deps.setTimeout(() => resolve({ kind: "timeout" }), PIECE_LIMIT_MS);
        });
        const got: VoiceWait = await Promise.race([
          job.then(
            (piece): VoiceWait => ({ kind: "piece", piece }),
            (error: unknown): VoiceWait => ({ kind: "error", error }),
          ),
          gate.stopped.then((reason): VoiceWait => ({ kind: "stop", reason })),
          limit,
        ]);
        if (timer !== null) deps.clearTimeout(timer);
        if (got.kind === "stop") return stopResult(got.reason);
        if (got.kind === "timeout") {
          // The time limit holds for every runtime here, not in one engine: end the engine and let the
          // next sentence load it again, so a hanging worker cannot block the speech queue of the page.
          abort.abort();
          disposeRecord(rec);
          return pieceTimeout();
        }
        if (got.kind === "error") {
          const reason = gate.reason();
          return reason === undefined ? pieceFailed(got.error) : stopResult(reason);
        }
        next = i + 1 < pieces.length ? ask(pieces[i + 1]) : null;
        if (got.piece.samples.length === 0) continue; // no sound in this piece (for example punctuation only)
        const played = await deps.player().play(got.piece.samples, got.piece.sampleRate, gate.stopped);
        if (played.kind === "end") continue;
        abort.abort(); // stop making the next piece
        if (played.kind === "stop") return stopResult(played.reason);
        deps.onError?.({ code: "speech-failed", message: BLOCKED_TEXT });
        return { content: BLOCKED_TEXT, isError: true };
      }
      return { content: '{"spoken":true}' };
    } finally {
      rec.speaking = false;
      unstop();
      abort.abort();
    }
  }

  return {
    acquire,
    get: (id) => records.get(id),
    touch(rec) {
      rec.lastUsed = ++tick;
    },
    load,
    speak,
    dispose() {
      for (const rec of [...records.values()]) disposeRecord(rec);
    },
  };
}
