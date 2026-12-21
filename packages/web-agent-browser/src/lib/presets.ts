import { ANTHROPIC_BASE, GEMINI_BASE, OPENAI_BASE } from "./constants";
import type { PresetEntry } from "./types";

export type { PresetEntry } from "./types";

/** The ready-made entries, used when a brand lists no models: one model per
 *  wire format, each on its vendor's own API. The user adds the API key.
 *
 *  The path each wire format needs is fixed by the core providers:
 *    - openai:    ".../v1"  -> provider appends "/chat/completions"
 *    - anthropic: base only -> provider appends "/v1/messages"
 *    - gemini:    base only -> provider appends
 *      "/v1beta/models/{model}:generateContent", so NO "/v1" suffix. */
export const PRESET_ENTRIES: PresetEntry[] = [
  { id: "anthropic-sonnet", label: "Claude Sonnet 5.5", endpoint: ANTHROPIC_BASE, wireFormat: "anthropic", model: "claude-sonnet-5-5", vision: true, provider: "Anthropic" },
  { id: "openai-terra", label: "GPT-6.1 Terra", endpoint: `${OPENAI_BASE}/v1`, wireFormat: "openai", model: "gpt-6.1-terra", vision: true, provider: "OpenAI" },
  { id: "gemini-helium", label: "Gemini 4 Helium", endpoint: GEMINI_BASE, wireFormat: "gemini", model: "gemini-4-helium", vision: true, provider: "Google" },
];
