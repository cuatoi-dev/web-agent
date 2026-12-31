import type { AgentVoice, WhisperDictationProvider } from "./types.js";
import type { DictationLink, VoiceLink } from "./live.types.js";

// Internal links from the public objects to the functions liveMode() needs.
// Not exported from index.ts, so hosts see only the public objects.

/** whisperDictation() result → its link. */
export const dictationLinks = new WeakMap<WhisperDictationProvider, DictationLink>();

/** agentVoice() result → its link. */
export const voiceLinks = new WeakMap<AgentVoice, VoiceLink>();
