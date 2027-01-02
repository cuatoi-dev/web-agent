// A page with dictation, the agent voice, Kitten and Kokoro only. Its webpack output must hold no
// Pocket code (check-bundles.mjs).
import { agentVoice, whisperDictation } from "../dist/index.js";
import { kittenRuntime } from "../dist/kitten/index.js";
import { kokoroRuntime } from "../dist/kokoro.js";
window.__dictation = whisperDictation({});
window.__voice = agentVoice({ runtimes: [kittenRuntime(), kokoroRuntime()] });
