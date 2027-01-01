import type { SessionPreferences } from "@cuatoi/web-agent-core";
import type { RuntimeContext, SttModel } from "./runtime.types.js";
import {
  availableLanguages, chooseLanguage, chooseModel, findLanguage, runtimeHints, TRANSFORMERS,
} from "./speech-languages.js";
import type { PageManifest, SpeechChoice, SpeechSelector, SpeechSelectorOptions } from "./speech.types.js";

/** The key of the listening language in the chat's preferences. */
export const LANGUAGE_KEY = "speech.language";

/** The host's languages, in its order, as far as the models have them. A code that `models.json` has no model for is warned about; none left: all. */
function hostLanguages(available: string[], wanted: string[] | undefined, listed: string[]): string[] {
  if (!wanted || wanted.length === 0) return available;
  const out: string[] = [];
  const unknown: string[] = [];
  for (const code of wanted) {
    const entry = findLanguage(available, code);
    if (!entry) { if (!findLanguage(listed, code)) unknown.push(code); } // a listed language without a runtime has its own line
    else if (!out.includes(entry)) out.push(entry);
  }
  for (const code of unknown) {
    console.warn(`[web-agent-whisper] The option \`languages\` names "${code}", but no speech model with a runtime on this page has it, so it is not offered.`);
  }
  return out.length > 0 ? out : available;
}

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
    reading ??= o.readManifest(o.modelUrl).then((m) => {
      manifest = m;
      usable = m ? m.stt.filter((x) => ids.has(x.runtime)) : [];
      langs = hostLanguages(availableLanguages(usable), o.languages, m ? availableLanguages(m.stt) : []);
      if (m) for (const line of runtimeHints(m.stt, ids)) console.warn(line);
    });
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
