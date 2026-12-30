#!/usr/bin/env node
// web-agent-whisper copy-assets <dest> [--models <dir>]
// Copies the Whisper model (from @cuatoi/web-agent-whisper-models) and the
// ONNX Runtime files (from onnxruntime-web) into <dest>/models/ and <dest>/ort/.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
export const ORT_FILES = ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"];

/** Folder that holds `assets/models`, from --models or the installed package. */
export function resolveModelsDir(override) {
  if (override) return path.resolve(override);
  try {
    return path.dirname(require.resolve("@cuatoi/web-agent-whisper-models/manifest.json"));
  } catch {
    return null;
  }
}

/** onnxruntime-web's dist folder. Its exports map has no ./package.json (refine finding 5). */
export function resolveOrtDist() {
  return path.dirname(require.resolve("onnxruntime-web"));
}

function copyTree(src, dst, list) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d, list);
    else { fs.copyFileSync(s, d); list.push([d, fs.statSync(d).size]); }
  }
}

/** Returns [[destPath, bytes], ...]. Throws Error with a clear message on a missing source. */
export function copyAssets({ dest, modelsDir, ortDist }) {
  if (!modelsDir) {
    throw new Error("@cuatoi/web-agent-whisper-models is not installed. Install it, or pass --models <dir>.");
  }
  const modelsSrc = path.join(modelsDir, "assets", "models");
  if (!fs.existsSync(path.join(modelsSrc, "whisper-tiny.en"))) {
    throw new Error(
      `models not prepared: ${modelsSrc}/whisper-tiny.en is missing — run the models package's prepare script (node bin/prepare.mjs in @cuatoi/web-agent-whisper-models)`,
    );
  }
  const copied = [];
  copyTree(modelsSrc, path.join(dest, "models"), copied);
  const ortDst = path.join(dest, "ort");
  fs.mkdirSync(ortDst, { recursive: true });
  for (const f of ORT_FILES) {
    const s = path.join(ortDist, f);
    if (!fs.existsSync(s)) throw new Error(`onnxruntime-web file missing: ${s}`);
    const d = path.join(ortDst, f);
    fs.copyFileSync(s, d);
    copied.push([d, fs.statSync(d).size]);
  }
  return copied;
}

function main(argv) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { models: { type: "string" } },
  });
  const [cmd, dest] = positionals;
  if (cmd !== "copy-assets" || !dest) {
    console.error("usage: web-agent-whisper copy-assets <dest> [--models <dir>]");
    return 2;
  }
  try {
    const out = path.resolve(dest);
    const copied = copyAssets({ dest: out, modelsDir: resolveModelsDir(values.models), ortDist: resolveOrtDist() });
    let total = 0;
    for (const [p, b] of copied) { total += b; console.log(`${b}\t${path.relative(out, p)}`); }
    console.log(`copied ${copied.length} files, ${total} bytes, to ${out}`);
    return 0;
  } catch (e) {
    console.error(`copy-assets failed: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
