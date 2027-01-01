import type { KokoroEntry } from "./kokoro.types.js";

const NO_ENTRY = "models.json has no valid kokoro entry; run web-agent-whisper copy-assets without --no-kokoro";

/** A relative path with no leading "/" and no ".." segment. */
function isSafePath(p: unknown): p is string {
  return typeof p === "string" && p.length > 0 && !p.startsWith("/") && !p.split("/").includes("..");
}

/** The `kokoro` field of models.json, or null when it is missing or not valid. Other fields are ignored. */
export function parseKokoroEntry(raw: unknown): KokoroEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { version?: unknown; kokoro?: { dir?: unknown; file?: unknown; sha256?: unknown; voices?: unknown } };
  if (r.version !== 1) return null;
  const k = r.kokoro;
  if (!k || typeof k !== "object") return null;
  if (!isSafePath(k.dir) || k.dir.includes("/")) return null;
  if (!isSafePath(k.file)) return null;
  if (typeof k.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(k.sha256)) return null;
  if (!Array.isArray(k.voices) || k.voices.length === 0) return null;
  const voices: string[] = [];
  for (const v of k.voices) {
    if (typeof v !== "string" || !/^[a-z]{2}_[a-z]+$/.test(v)) return null;
    voices.push(v);
  }
  return { dir: k.dir, file: k.file, sha256: k.sha256, voices };
}

/** Reads `<modelUrl>models.json` (never from the HTTP cache) and returns its Kokoro entry. */
export async function readKokoroEntry(
  modelUrl: string,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
): Promise<KokoroEntry> {
  let raw: unknown;
  try {
    const res = await fetchFn(`${modelUrl}models.json`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    raw = await res.json();
  } catch {
    throw new Error(NO_ENTRY);
  }
  const entry = parseKokoroEntry(raw);
  if (!entry) throw new Error(NO_ENTRY);
  return entry;
}
