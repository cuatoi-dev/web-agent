// Reads the harness build output (run `pnpm harness:build` first). Node stdlib only. Exit 1 on a failure.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const GUARD = "blocked request to ";          // src/fetch-guard.ts
const KOKORO_WORKER = "web-agent-whisper-kokoro"; // src/kokoro-model.ts, only in the Kokoro worker
const KOKORO_ENGINE = "kokoro-worker.js"; // src/kokoro-engine.ts, the worker URL
const TINYASR = "tinyasr_file_new"; // src/tinyasr/wasm.ts, only in the TinyASR worker
const KOKORO_LIB = "Expected string or TextSplitterStream"; // kokoro-js 1.2.1, dist/kokoro.js
const KITTEN_WORKER = "web-agent-whisper-kitten"; // src/kitten/worker-core.ts, only in the Kitten worker
const KITTEN_FILE = "voices_en.npz"; // src/kitten/worker-core.ts, only in the Kitten worker
const POCKET_WORKER = "web-agent-whisper-pocket"; // src/pocket/worker-core.ts, only in the Pocket worker
const POCKET_GLOBAL = "TinyVocaG2P"; // src/pocket/worker-core.ts, only in the Pocket worker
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
// The word "kokoro" itself is in the manifest parser now (an older models.json has a `kokoro` field);
// the check is that no Kokoro engine, worker or kokoro-js code is built.
check(
  !dict.some((x) => x.text.includes(KOKORO_ENGINE) || x.text.includes(KOKORO_WORKER) || x.text.includes(KOKORO_LIB)),
  "dictation-only: no file contains the Kokoro engine, worker or kokoro-js code",
);
check(!dict.some((x) => /phonemizer/i.test(x.text) || ESPEAK.test(x.text)), "dictation-only: no file contains 'phonemizer' or 'espeak'");
check(!dict.some((x) => x.text.includes(TINYASR)), "dictation-only: no file contains the TinyASR engine calls");
check(!dict.some((x) => x.text.includes(KITTEN_WORKER) || x.text.includes(KITTEN_FILE)), "dictation-only: no file contains Kitten code");
check(!dict.some((x) => x.text.includes(POCKET_WORKER) || x.text.includes(POCKET_GLOBAL)), "dictation-only: no file contains Pocket code");

// 2. The Kokoro worker's first file has the guard and no library; the library is in another file.
const all = files(path.join(here, "dist"));
const entry = all.filter((x) => x.text.includes(GUARD) && x.text.includes(KOKORO_WORKER));
check(entry.length === 1, `dist: exactly one file has the guard and the Kokoro worker (${entry.map((x) => x.f).join(", ")})`);
check(entry.every((x) => !x.text.includes(KOKORO_LIB) && !ESPEAK.test(x.text)), "dist: that file holds no kokoro-js and no eSpeak code");
check(all.some((x) => !x.text.includes(GUARD) && x.text.includes(KOKORO_LIB)), "dist: kokoro-js is in a file without the guard (loaded by import())");

// 3. The TinyASR worker: one file holds the guard and the engine calls (the positive control of the TinyASR check in 1).
const tiny = all.filter((x) => x.text.includes(GUARD) && x.text.includes(TINYASR));
check(tiny.length === 1, `dist: exactly one file has the guard and the TinyASR engine calls (${tiny.map((x) => x.f).join(", ")})`);

// 4. The Kitten worker: one file holds the guard and the Kitten handler; the libraries are in files without the guard.
const kit = all.filter((x) => x.text.includes(GUARD) && x.text.includes(KITTEN_WORKER) && x.text.includes(KITTEN_FILE));
check(kit.length === 1, `dist: exactly one file has the guard and the Kitten worker (${kit.map((x) => x.f).join(", ")})`);
check(kit.every((x) => !x.text.includes(KOKORO_LIB)), "dist: that file holds no kokoro-js code");

// 5. A build without the /kitten entry holds no Kitten code and no TinyASR code.
const noKitten = files(path.join(here, "dist-no-kitten"));
check(noKitten.some((x) => x.text.includes(GUARD)), "no-kitten: the Kokoro worker is built (positive control)");
check(!noKitten.some((x) => x.text.includes(KITTEN_WORKER) || x.text.includes(KITTEN_FILE)), "no-kitten: no file contains Kitten code");
check(!noKitten.some((x) => x.text.includes(TINYASR)), "no-kitten: no file contains the TinyASR engine calls");
check(!noKitten.some((x) => x.text.includes(POCKET_WORKER) || x.text.includes(POCKET_GLOBAL)), "no-kitten: no file contains Pocket code");

// 6. The Pocket worker: one file holds the guard and the Pocket handler.
const pocket = all.filter((x) => x.text.includes(GUARD) && x.text.includes(POCKET_WORKER) && x.text.includes(POCKET_GLOBAL));
check(pocket.length === 1, `dist: exactly one file has the guard and the Pocket worker (${pocket.map((x) => x.f).join(", ")})`);

// 7. A build without the /pocket entry holds no Pocket code.
const noPocket = files(path.join(here, "dist-no-pocket"));
check(noPocket.some((x) => x.text.includes(GUARD)), "no-pocket: the workers are built (positive control)");
check(!noPocket.some((x) => x.text.includes(POCKET_WORKER) || x.text.includes(POCKET_GLOBAL)), "no-pocket: no file contains Pocket code");

process.exit(failed ? 1 : 0);
