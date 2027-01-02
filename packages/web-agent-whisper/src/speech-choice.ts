import type { SessionPreferences } from "@cuatoi/web-agent-core";
import type { RuntimeContext, SttModel } from "./runtime.types.js";
import {
  availableLanguages, chooseLanguage, chooseModel, findLanguage, hostLanguages, runtimeHints, TRANSFORMERS,
} from "./speech-languages.js";
import type { PageManifest, SpeechChoice, SpeechSelector, SpeechSelectorOptions } from "./speech.types.js";

/** The key of the listening language in the chat's preferences. */
export const LANGUAGE_KEY = "speech.language";

export function createSpeechSelector(o: SpeechSelectorOptions): SpeechSelector {
  const byId = new Map(o.runtimes.map((r) => [r.id, r]));
  const ids = new Set([TRANSFORMERS, ...byId.keys()]);
  let reading: Promise<void> | null = null;
  let manifest: PageManifest | null | undefined; // undefined: not read yet
  let usable: SttModel[] = [];
  let langs: string[] = [];
  let prefs: SessionPreferences | null = null;
  let chosen: string | undefined; // the choice when the UI gives no preferences

  function saved(): string | undefined {
    const v = prefs ? prefs.get(LANGUAGE_KEY) : chosen;
    return typeof v === "string" ? v : undefined;
  }

  function current(): string | undefined {
    return chooseLanguage(saved(), o.language, o.documentLang(), langs);
  }

  function context(m: PageManifest, model: SttModel, language: string): RuntimeContext {
    const engine = model.runtime === TRANSFORMERS ? null : m.runtimes[model.runtime];
    const root = new URL("../", o.modelUrl); // runtimes/ sits next to models/
    return {
      modelUrl: o.modelUrl,
      runtimeUrl: model.runtime === TRANSFORMERS ? o.wasmUrl : engine ? new URL(engine.engine, root).href : "",
      runtimeSha256: engine ? engine.sha256 : null,
      vadUrl: m.vadFile ? o.modelUrl + m.vadFile : null,
      language,
      words: o.words,
    };
  }

  function build(): SpeechChoice {
    const base = { modelUrl: o.modelUrl, wasmUrl: o.wasmUrl };
    const language = current();
    const model = manifest ? chooseModel(usable, language) : null;
    if (!manifest || !model) return { ...base, language: o.language, model: null, runtime: null, ctx: null };
    const ctxLanguage = language ?? model.languages[0] ?? "en";
    return {
      ...base,
      language,
      model,
      runtime: model.runtime === TRANSFORMERS ? null : byId.get(model.runtime) ?? null,
      ctx: context(manifest, model, ctxLanguage),
    };
  }

  function read(): Promise<void> {
    if (!reading) {
      const p = o.readManifest(o.modelUrl).then(
        (m) => {
          manifest = m;
          usable = m ? m.stt.filter((x) => ids.has(x.runtime)) : [];
          langs = hostLanguages(availableLanguages(usable), o.languages, m ? availableLanguages(m.stt) : [], "speech");
          if (m) for (const line of runtimeHints(m.stt, ids)) console.warn(line);
        },
        (e: unknown) => {
          if (reading === p) reading = null;
          throw e;
        },
      );
      reading = p;
    }
    return reading;
  }

  return {
    read,
    attach(p) {
      prefs = p;
    },
    languages: () => (langs.length >= 2 ? langs : []),
    current,
    set(code) {
      const entry = findLanguage(langs, code);
      if (!entry) return;
      if (prefs) prefs.set(LANGUAGE_KEY, entry);
      else chosen = entry;
    },
    choose: () => (manifest !== undefined ? build() : read().then(build)),
  };
}
