// A page that uses only dictation. Its webpack output must hold no Kokoro code (check-bundles.mjs).
import { whisperDictation } from "../dist/index.js";
window.__dictation = whisperDictation({});
