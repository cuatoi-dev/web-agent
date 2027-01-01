import { HIDDEN_PROMPT_TEXT_KEY } from "@cuatoi/web-agent-core";
import type { MessagePart } from "@cuatoi/web-agent-core";

/** The name of a language code in English: "vi" -> "Vietnamese". The code when Intl has no name. */
export function englishName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * The hidden text that tells the agent the user's voice language of this chat:
 *
 * ```
 * # Preferred language
 * The user prefers Vietnamese (vi).
 * Write and speak in Vietnamese, unless the user asks for another language.
 * ```
 */
export function preferredLanguageText(code: string): string {
  const name = englishName(code);
  return [
    "# Preferred language",
    `The user prefers ${name} (${code}).`,
    `Write and speak in ${name}, unless the user asks for another language.`,
  ].join("\n");
}

/**
 * The `onUserPrompt` result that adds `text` for the model only, once, under the same key as Live's text.
 * Core merges the two hidden-text lists, so a message carries each of them once.
 */
export function hiddenLanguagePrompt(text: string, parts: MessagePart[]): {
  parts: MessagePart[];
  meta: Record<string, unknown>;
} {
  return { parts: [...parts, { type: "text", text }], meta: { [HIDDEN_PROMPT_TEXT_KEY]: text } };
}
