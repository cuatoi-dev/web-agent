import { readManifestJson } from "./models-manifest.js";

const warned = new Set<string>();

/** True when `models.json` names a Kokoro voice: the field `kokoro`, or a `tts` entry with the runtime "kokoro". */
export function hasKokoroModel(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as { kokoro?: unknown; tts?: unknown };
  if (typeof r.kokoro === "object" && r.kokoro !== null) return true;
  return Array.isArray(r.tts) && r.tts.some((e) => (e as { runtime?: unknown } | null)?.runtime === "kokoro");
}

/** One console line per model folder when `models.json` has a Kokoro voice and agentVoice() has no Kokoro runtime. */
export function warnMissingKokoro(modelUrl: string): Promise<void> {
  return readManifestJson(modelUrl).then((raw) => {
    if (!hasKokoroModel(raw) || warned.has(modelUrl)) return;
    warned.add(modelUrl);
    console.warn(
      "[web-agent-whisper] models.json has a Kokoro voice, but agentVoice() has no Kokoro runtime, so the system "
        + 'voice speaks. Install it with "npm install kokoro-js@1.2.1" and add it: import { kokoroRuntime } from '
        + '"@cuatoi/web-agent-whisper/kokoro"; agentVoice({ runtimes: [kokoroRuntime()] }).',
    );
  });
}
