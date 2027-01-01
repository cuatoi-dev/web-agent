// A page with dictation, the agent voice and the Kokoro runtime only. Its webpack output must hold no
// Kitten code (check-bundles.mjs).
import { agentVoice, whisperDictation } from "../dist/index.js";
import { kokoroRuntime } from "../dist/kokoro.js";
window.__dictation = whisperDictation({});
window.__voice = agentVoice({ runtimes: [kokoroRuntime()] });
