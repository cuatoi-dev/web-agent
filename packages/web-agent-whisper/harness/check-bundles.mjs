// Reads the harness build output (run `pnpm harness:build` first). Node stdlib only. Exit 1 on a failure.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const GUARD = "blocked request to ";          // src/fetch-guard.ts
const KOKORO_WORKER = "web-agent-whisper-kokoro"; // src/kokoro-model.ts, only in the Kokoro worker
const TINYASR = "tinyasr_file_new"; // src/tinyasr/wasm.ts, only in the TinyASR worker
const KOKORO_LIB = "Expected string or TextSplitterStream"; // kokoro-js 1.2.1, dist/kokoro.js
const ESPEAK = /\bespeak\b|espeak-ng/i; // phonemizer's eSpeak NG data and code (word boundary avoids Transformers.js WeSpeaker)
let failed = 0;

function files(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => ({ f, text: fs.readFileSync(path.join(dir, f), "utf8") }));
}
function check(ok, what) {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
  if (!ok) failed += 1;
}

// 1. A page with only whisperDictation() holds no Kokoro code.
const dict = files(path.join(here, "dist-dictation-only"));
check(dict.some((x) => x.text.includes(GUARD)), "dictation-only: the Whisper worker is built (positive control)");
check(!dict.some((x) => /kokoro/i.test(x.text)), "dictation-only: no file contains 'kokoro'");
check(!dict.some((x) => /phonemizer/i.test(x.text) || ESPEAK.test(x.text)), "dictation-only: no file contains 'phonemizer' or 'espeak'");
check(!dict.some((x) => x.text.includes(TINYASR)), "dictation-only: no file contains the TinyASR engine calls");

// 2. The Kokoro worker's first file has the guard and no library; the library is in another file.
const all = files(path.join(here, "dist"));
const entry = all.filter((x) => x.text.includes(GUARD) && x.text.includes(KOKORO_WORKER));
check(entry.length === 1, `dist: exactly one file has the guard and the Kokoro worker (${entry.map((x) => x.f).join(", ")})`);
check(entry.every((x) => !x.text.includes(KOKORO_LIB) && !ESPEAK.test(x.text)), "dist: that file holds no kokoro-js and no eSpeak code");
check(all.some((x) => !x.text.includes(GUARD) && x.text.includes(KOKORO_LIB)), "dist: kokoro-js is in a file without the guard (loaded by import())");

// 3. The TinyASR worker: one file holds the guard and the engine calls (the positive control of the TinyASR check in 1).
const tiny = all.filter((x) => x.text.includes(GUARD) && x.text.includes(TINYASR));
check(tiny.length === 1, `dist: exactly one file has the guard and the TinyASR engine calls (${tiny.map((x) => x.f).join(", ")})`);

process.exit(failed ? 1 : 0);
