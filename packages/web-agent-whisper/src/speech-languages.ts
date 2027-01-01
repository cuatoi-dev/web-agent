import type { SttModel } from "./runtime.types.js";

/** The runtime that is always there: Whisper with Transformers.js. */
export const TRANSFORMERS = "transformers";

/** "zh-Hant" -> "zh". */
function primary(code: string): string {
  return code.toLowerCase().split("-")[0];
}

/** The entry of `list` for `code`: the same code (any case), else the same primary language; else undefined. */
export function findLanguage(list: readonly string[], code: string): string | undefined {
  const lower = code.toLowerCase();
  return list.find((l) => l.toLowerCase() === lower) ?? list.find((l) => primary(l) === primary(code));
}

/** The languages of the models, in their order, each once. */
export function availableLanguages(models: readonly SttModel[]): string[] {
  const out: string[] = [];
  for (const m of models) for (const l of m.languages) if (!out.includes(l)) out.push(l);
  return out;
}

/**
 * The language to listen in. With no list: `option` (today's rule). Else, in this order: the saved choice,
 * the host's `option` (kept as given, so "zh-Hant" stays "zh-Hant"), the document language, the first language.
 */
export function chooseLanguage(
  saved: string | undefined,
  option: string | undefined,
  documentLang: string,
  languages: readonly string[],
): string | undefined {
  if (languages.length === 0) return option;
  const fromSaved = saved === undefined ? undefined : findLanguage(languages, saved);
  if (fromSaved) return fromSaved;
  if (option !== undefined && findLanguage(languages, option)) return option;
  const fromDocument = documentLang === "" ? undefined : findLanguage(languages, documentLang);
  return fromDocument ?? languages[0];
}

/** The first model that has the language; a model with no languages (a multilingual Whisper) takes any. */
export function chooseModel(models: readonly SttModel[], language: string | undefined): SttModel | null {
  const match = language === undefined ? undefined : models.find((m) => findLanguage(m.languages, language));
  return match ?? models.find((m) => m.languages.length === 0) ?? null;
}

/** EN, VI, CN for Chinese, else the upper-case primary language. */
export function badgeOf(code: string): string {
  const p = primary(code);
  return p === "zh" ? "CN" : p.toUpperCase();
}

/** The name of the language in that language: "English", "Tiếng Việt", "中文". The code when the browser has none. */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** One console line per runtime that `models.json` needs and the page does not have. */
export function runtimeHints(models: readonly SttModel[], runtimeIds: ReadonlySet<string>): string[] {
  const missing = new Map<string, string[]>();
  for (const m of models) {
    if (runtimeIds.has(m.runtime)) continue;
    const langs = missing.get(m.runtime) ?? [];
    for (const l of m.languages) if (!langs.includes(l)) langs.push(l);
    missing.set(m.runtime, langs);
  }
  return [...missing].map(([id, langs]) => {
    const what = `[web-agent-whisper] models.json has speech models for the runtime "${id}" (${langs.join(", ")}), `
      + "but whisperDictation() has no such runtime, so these languages are not offered. ";
    return id === "tinyasr"
      ? `${what}Add it: import { tinyasrRuntime } from "@cuatoi/web-agent-whisper/tinyasr"; `
        + "whisperDictation({ runtimes: [tinyasrRuntime()] })."
      : `${what}Pass a runtime with the id "${id}" in the \`runtimes\` option.`;
  });
}
