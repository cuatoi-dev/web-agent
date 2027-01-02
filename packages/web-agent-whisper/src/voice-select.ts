import type { SessionPreferences } from "@cuatoi/web-agent-core";
import type { VoiceModel } from "./runtime.types.js";
import type { PageManifest } from "./speech.types.js";
import {
  availableLanguages, chooseLanguage, chooseModel, findLanguage, hostLanguages, voiceRuntimeHints,
} from "./speech-languages.js";
import type { VoiceSelector, VoiceSelectorOptions } from "./voice.types.js";

/** The key of the voice language in the chat's preferences. */
export const VOICE_LANGUAGE_KEY = "voice.language";

export function createVoiceSelector(o: VoiceSelectorOptions): VoiceSelector {
  const byId = new Map(o.runtimes.map((r) => [r.id, r]));
  const ids = new Set(byId.keys());
  let reading: Promise<void> | null = null;
  let manifest: PageManifest | null | undefined; // undefined: not read yet
  let usable: VoiceModel[] = [];
  let langs: string[] = [];
  let prefs: SessionPreferences | null = null;
  let picked: string | undefined; // the choice when the UI gives no preferences

  function saved(): string | undefined {
    const v = prefs ? prefs.get(VOICE_LANGUAGE_KEY) : picked;
    return typeof v === "string" ? v : undefined;
  }

  function chosen(): string | undefined {
    const s = saved();
    if (s === undefined) return undefined;
    // Before models.json is read, keep the saved choice.
    if (manifest === undefined) return s;
    // After models.json is read, a saved language with no usable voice counts as no choice;
    // the saved value stays in the chat so it counts again when the voice is back.
    return findLanguage(langs, s);
  }

  function current(): string | undefined {
    return chooseLanguage(saved(), o.language, o.documentLang(), langs);
  }

  function apply(m: PageManifest | null): void {
    manifest = m;
    const all: VoiceModel[] = m ? m.tts : [];
    usable = all.filter((x) => byId.has(x.runtime) && o.accept(x));
    langs = hostLanguages(availableLanguages(usable), o.languages, availableLanguages(all), "voice");
    if (m) for (const line of voiceRuntimeHints(all, ids)) console.warn(line);
  }

  function read(): Promise<void> {
    if (reading) return reading;
    let r: PageManifest | null | Promise<PageManifest | null>;
    try {
      r = o.readManifest(o.modelUrl);
    } catch {
      r = null;
    }
    if (r instanceof Promise) {
      const p = r.then(apply, (e: unknown) => {
        if (reading === p) reading = null;
        throw e;
      });
      reading = p;
    } else {
      apply(r);
      reading = Promise.resolve();
    }
    return reading;
  }

  return {
    read,
    isRead: () => manifest !== undefined,
    attach(p) {
      prefs = p;
    },
    models: () => (manifest === undefined ? [] : usable),
    languages: () => (langs.length >= 2 ? langs : []),
    current,
    chosen,
    set(code) {
      const entry = findLanguage(langs, code);
      if (!entry) return;
      if (prefs) prefs.set(VOICE_LANGUAGE_KEY, entry);
      else picked = entry;
    },
    model: () => chooseModel(usable, current()),
    modelById: (id) => usable.find((m) => m.id === id),
    contextOf: (m) => o.context(m),
    runtimeOf: (m) => byId.get(m.runtime),
  };
}
