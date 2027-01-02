import { pageClock, watchLoad } from "./load-watchdog.js";
import type { LoadClock, LoadTry } from "./load-watchdog.types.js";
import type {
  ModelFileRef, ModelListEntry, ModelRuntime, ModelsManifest, RuntimeEngineEntry, WhisperDtype, WhisperModelSpec,
} from "./models-manifest.types.js";
import type { FetchFn, PageManifest } from "./speech.types.js";

const VALID_DTYPES = new Set<string>(["fp32", "fp16", "q8", "int8", "uint8", "q4", "q4f16"]);
/** A runtime id: "transformers", "tinyasr", or the id of a host's own runtime. */
const RUNTIME_ID = /^[a-z][a-z0-9-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** A relative path with no leading "/" and no ".." segment. */
function isSafePath(p: unknown): p is string {
  return typeof p === "string" && p.length > 0 && !p.startsWith("/") && !p.split("/").includes("..");
}

function parseWhisper(w: unknown): WhisperModelSpec | null {
  if (!w || typeof w !== "object") return null;
  const r = w as { dir?: unknown; dtype?: unknown; multilingual?: unknown };
  if (!isSafePath(r.dir)) return null;
  if (typeof r.dtype !== "string" || !VALID_DTYPES.has(r.dtype)) return null;
  if (typeof r.multilingual !== "boolean") return null;
  return { dir: r.dir, dtype: r.dtype as WhisperDtype, multilingual: r.multilingual };
}

/**
 * The fields the workers read. `vad` is required; `whisper` is optional, because `copy-assets` leaves it out
 * when it copies no Whisper model. A `whisper` field that is there but not valid makes the whole file not valid.
 */
export function parseModelsManifest(raw: unknown): ModelsManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { version?: unknown; whisper?: unknown; vad?: { file?: unknown } };
  if (r.version !== 1) return null;
  if (!r.vad || typeof r.vad.file !== "string" || r.vad.file.length === 0) return null;
  if (r.whisper === undefined) return { version: 1, vad: { file: r.vad.file } };
  const whisper = parseWhisper(r.whisper);
  if (!whisper) return null;
  return { version: 1, whisper, vad: { file: r.vad.file } };
}

/** One entry of the `stt` list, or null when it is not valid. A "transformers" entry needs dtype and multilingual. */
export function parseSttEntry(raw: unknown): ModelListEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as { id?: unknown; runtime?: unknown; dir?: unknown; languages?: unknown; files?: unknown; options?: unknown };
  if (typeof e.id !== "string" || e.id.length === 0) return null;
  if (typeof e.runtime !== "string" || !RUNTIME_ID.test(e.runtime)) return null;
  if (!isSafePath(e.dir) || e.dir.includes("/")) return null;
  if (!Array.isArray(e.languages) || !e.languages.every((l) => typeof l === "string" && LANGUAGE.test(l))) return null;
  if (!e.files || typeof e.files !== "object") return null;
  const files: Record<string, ModelFileRef> = {};
  for (const [role, f] of Object.entries(e.files as Record<string, unknown>)) {
    const ref = f as { path?: unknown; sha256?: unknown } | null;
    if (!ref || !isSafePath(ref.path) || typeof ref.sha256 !== "string" || !SHA256.test(ref.sha256)) return null;
    files[role] = { path: ref.path, sha256: ref.sha256 };
  }
  const options = e.options && typeof e.options === "object" ? (e.options as Record<string, unknown>) : undefined;
  if (e.runtime === "transformers" && !parseWhisper({ ...options, dir: e.dir })) return null;
  const entry: ModelListEntry = {
    id: e.id, runtime: e.runtime as ModelRuntime, dir: e.dir, languages: e.languages as string[], files,
  };
  if (options) entry.options = options;
  return entry;
}

function parseRuntimes(raw: unknown): Record<string, RuntimeEngineEntry> {
  const out: Record<string, RuntimeEngineEntry> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const r = v as { engine?: unknown; sha256?: unknown } | null;
    if (r && isSafePath(r.engine) && typeof r.sha256 === "string" && SHA256.test(r.sha256)) {
      out[id] = { engine: r.engine, sha256: r.sha256 };
    }
  }
  return out;
}

/**
 * An older `models.json` has a `kokoro` field and no `tts` list: one Kokoro voice model, English only.
 * Its id and folder are the field's `dir`; the file and its hash and the voices come from the same field.
 */
function kokoroEntry(raw: unknown): ModelListEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const k = raw as { dir?: unknown; file?: unknown; sha256?: unknown; voices?: unknown };
  if (!isSafePath(k.dir) || k.dir.includes("/")) return null;
  if (!isSafePath(k.file) || typeof k.sha256 !== "string" || !SHA256.test(k.sha256)) return null;
  if (!Array.isArray(k.voices) || k.voices.length === 0) return null;
  if (!k.voices.every((v): v is string => typeof v === "string" && v.length > 0)) return null;
  return {
    id: k.dir, runtime: "kokoro", dir: k.dir, languages: ["en"],
    files: { model: { path: k.file, sha256: k.sha256 } },
    options: { voices: [...k.voices] },
  };
}

/**
 * The speech model an older `models.json` names in `whisper`, as an `stt` entry. No languages: no menu, and the
 * host's `language` reaches the worker as today (an English-only model ignores it with one warning).
 */
function whisperEntry(w: WhisperModelSpec): ModelListEntry {
  return {
    id: w.dir, runtime: "transformers", dir: w.dir, languages: [], files: {},
    options: { dtype: w.dtype, multilingual: w.multilingual },
  };
}

/** What the page reads from `models.json`. The `stt` list wins; `whisper` counts only when there is no list. */
export function parsePageManifest(raw: unknown): PageManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as {
    version?: unknown; whisper?: unknown; vad?: { file?: unknown }; stt?: unknown; tts?: unknown; kokoro?: unknown;
    runtimes?: unknown;
  };
  if (r.version !== 1) return null;
  const whisper = r.whisper === undefined ? null : parseWhisper(r.whisper);
  const list = Array.isArray(r.stt)
    ? r.stt.map(parseSttEntry).filter((e): e is ModelListEntry => e !== null)
    : null;
  const stt = list ?? (whisper ? [whisperEntry(whisper)] : []);
  const ttsList = Array.isArray(r.tts)
    ? r.tts.map(parseSttEntry).filter((e): e is ModelListEntry => e !== null)
    : null;
  // With a `tts` list the `kokoro` field does not count; without one, an older folder keeps its Kokoro voice.
  const legacy = ttsList ? null : kokoroEntry(r.kokoro);
  const tts = ttsList ?? (legacy ? [legacy] : []);
  const vadFile = r.vad && isSafePath(r.vad.file) ? r.vad.file : null;
  return { stt, tts, vadFile, runtimes: parseRuntimes(r.runtimes) };
}

/** The Whisper model of a "transformers" entry, for the worker's load message; undefined for any other entry. */
export function whisperSpecOf(model: ModelListEntry | null): WhisperModelSpec | undefined {
  if (!model || model.runtime !== "transformers") return undefined;
  return parseWhisper({ ...model.options, dir: model.dir }) ?? undefined;
}

const manifestReads = new Map<string, Promise<unknown>>();

/**
 * The JSON of `<modelUrl>models.json`, fetched once per page and folder.
 * A missing or non-JSON file resolves to `null` and is kept. A stalled fetch is retried once after 20 s;
 * a rejected read (stall or network error) is not kept, so the next call fetches again.
 */
export function readManifestJson(
  modelUrl: string,
  fetchFn: FetchFn = (input, init) => fetch(input, init),
  clock: LoadClock = pageClock,
): Promise<unknown> {
  const existing = manifestReads.get(modelUrl);
  if (existing) return existing;
  let value: unknown = null;
  const watched = watchLoad((): LoadTry => {
    const ctrl = new AbortController();
    let ended = false;
    const done = Promise.resolve()
      .then(() => fetchFn(`${modelUrl}models.json`, { cache: "no-store", signal: ctrl.signal }))
      .then(async (res) => {
        if (ended) return;
        if (!res.ok) {
          value = null;
          return;
        }
        try {
          const json: unknown = await res.json();
          if (!ended) value = json;
        } catch {
          if (!ended) value = null;
        }
      });
    return {
      done,
      end() {
        ended = true;
        ctrl.abort();
      },
      visibility() {
        // page-side watchLoad already pauses and restarts the timer on visibility changes
      },
    };
  }, clock);
  const read = watched.promise.then(
    () => value,
    (e: unknown) => {
      if (manifestReads.get(modelUrl) === read) manifestReads.delete(modelUrl);
      throw e;
    },
  );
  manifestReads.set(modelUrl, read);
  return read;
}

/** What the page reads from `<modelUrl>models.json`; null when it is missing or not valid. No message. */
export function readPageManifest(modelUrl: string, fetchFn?: FetchFn, clock?: LoadClock): Promise<PageManifest | null> {
  return readManifestJson(modelUrl, fetchFn, clock).then(parsePageManifest);
}
