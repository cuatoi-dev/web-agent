#!/usr/bin/env node
// web-agent-whisper copy-assets <dest> [--whisper <model>] [--whisper-dtype <type>] [--kokoro <model>] [--kokoro-dtype <type>] [--kokoro-voices <list>] [--no-kokoro] [--models <dir>] [--offline]
// web-agent-whisper download-models <dir> [--whisper <model>] [--whisper-dtype <type>] [--kokoro <model>] [--kokoro-dtype <type>] [--kokoro-voices <list>] [--no-kokoro] [--offline]
// Downloads (or takes from local files) the Whisper model, Silero VAD, the
// Kokoro speech model and the ONNX Runtime files, checks every hash, and writes
// the output folder.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import {
  assertInside, defaultCacheDir, dirSizeBytes, formatMissing, hfEndpoint, isOffline, isValidFolderName,
  resolveAndPrepareVad, resolveAndPrepareWhisper, resolveKokoro, writeIndex,
} from "./model-store.mjs";

const require = createRequire(import.meta.url);
export const ORT_FILES = ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"];

const MANIFEST_URL = new URL("./models-manifest.json", import.meta.url);

/** Read the committed pinned-model manifest. */
export function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_URL, "utf8"));
}

/** onnxruntime-web's dist folder. Its exports map has no ./package.json. */
export function resolveOrtDist() {
  return path.dirname(require.resolve("onnxruntime-web"));
}

/**
 * kokoro-js's voices folder. Its exports map hides ./package.json and ./voices/*,
 * so resolve its main entry (dist/kokoro.cjs) and step up one directory.
 */
export function resolveKokoroVoicesDir() {
  return path.resolve(path.dirname(require.resolve("kokoro-js")), "..", "voices");
}

function copyFile(src, dst, list, root) {
  const target = assertInside(root, dst);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(src, target);
  list.push([target, fs.statSync(target).size]);
}

function requireValidFolderName(name) {
  if (!isValidFolderName(name)) {
    throw new Error(`invalid model folder name ${JSON.stringify(name)}`);
  }
}

function isKokoroEnabled(options, env) {
  if (options.noKokoro === true) return false;
  if (options.kokoro !== undefined || options.kokoroDtype !== undefined || options.kokoroVoices !== undefined) {
    return true;
  }
  return env.WEB_AGENT_KOKORO !== "0";
}

function commonOptions(options) {
  const env = options.env ?? process.env;
  const manifest = options.manifest ?? loadManifest();
  return {
    env,
    manifest,
    spec: options.whisper ?? env.WEB_AGENT_WHISPER_MODEL ?? manifest.defaultWhisper,
    dtype: options.dtype ?? "q8",
    kokoroEnabled: isKokoroEnabled(options, env),
    kokoroSpec: options.kokoro ?? env.WEB_AGENT_KOKORO_MODEL ?? manifest.defaultKokoro,
    kokoroDtype: options.kokoroDtype ?? "fp32",
    kokoroVoices: options.kokoroVoices ?? "af_heart",
    kokoroVoicesDir: options.kokoroVoicesDir ?? null,
    cacheDir: options.cacheDir ?? defaultCacheDir(env),
    endpoint: hfEndpoint(env),
    token: env.HF_TOKEN ?? null,
    offline: isOffline(options.offline, env),
    fetchFn: options.fetchFn ?? globalThis.fetch,
    log: options.log ?? ((line) => console.log(line)),
  };
}

function throwIfMissing(missing) {
  if (missing.length === 0) return;
  throw new Error(`offline and these files are not in the cache:\n${formatMissing(missing)}`);
}

/** Copy the model, VAD and ONNX Runtime files into a host's web server folder. */
export async function copyAssets(options) {
  const dest = path.resolve(options.dest);
  const ortDist = options.ortDist;
  const o = commonOptions(options);
  const modelsDir = options.modelsDir ? path.resolve(options.modelsDir) : null;

  const whisperRes = await resolveAndPrepareWhisper({
    spec: o.spec, dtype: o.dtype, manifest: o.manifest, modelsDir, cacheDir: o.cacheDir,
    offline: o.offline, endpoint: o.endpoint, token: o.token, fetchFn: o.fetchFn, log: o.log,
  });
  const vadRes = await resolveAndPrepareVad({
    manifest: o.manifest, modelsDir, localModelDir: o.modelsDir ? null : (whisperRes.local ? whisperRes.dir : null),
    cacheDir: o.cacheDir, offline: o.offline, fetchFn: o.fetchFn,
  });
  const kokoroRes = await resolveKokoro({
    enabled: o.kokoroEnabled,
    spec: o.kokoroSpec,
    dtype: o.kokoroDtype,
    voices: o.kokoroVoices,
    manifest: o.manifest,
    modelsDir,
    cacheDir: o.cacheDir,
    offline: o.offline,
    endpoint: o.endpoint,
    token: o.token,
    fetchFn: o.fetchFn,
    kokoroVoicesDir: o.kokoroEnabled ? (o.kokoroVoicesDir ?? resolveKokoroVoicesDir()) : null,
    log: o.log,
  });
  throwIfMissing([
    ...(whisperRes.missing ?? []),
    ...(vadRes.missing ?? []),
    ...(kokoroRes?.missing ?? []),
  ]);

  for (const f of ORT_FILES) {
    if (!fs.existsSync(path.join(ortDist, f))) {
      throw new Error(`onnxruntime-web file missing: ${path.join(ortDist, f)}`);
    }
  }

  requireValidFolderName(whisperRes.folderName);
  const copied = [];
  for (const rel of whisperRes.files) {
    copyFile(
      path.join(whisperRes.dir, rel),
      path.join(dest, "models", whisperRes.folderName, rel),
      copied,
      dest,
    );
  }
  copyFile(
    path.join(vadRes.dir, vadRes.file),
    path.join(dest, "models", "silero-vad", "silero_vad_v5.onnx"),
    copied,
    dest,
  );
  for (const f of ORT_FILES) {
    copyFile(path.join(ortDist, f), path.join(dest, "ort", f), copied, dest);
  }

  if (kokoroRes) {
    requireValidFolderName(kokoroRes.folderName);
    for (const rel of kokoroRes.files) {
      copyFile(
        path.join(kokoroRes.dir, rel),
        path.join(dest, "models", kokoroRes.folderName, rel),
        copied,
        dest,
      );
    }
    for (const vf of kokoroRes.voiceFiles) {
      copyFile(
        vf.path,
        path.join(dest, "models", kokoroRes.folderName, vf.rel),
        copied,
        dest,
      );
    }
  }

  const modelsDirOut = path.join(dest, "models");
  const modelsJson = {
    version: 1,
    whisper: {
      dir: whisperRes.folderName,
      dtype: whisperRes.dtype,
      multilingual: whisperRes.multilingual,
    },
    vad: { file: "silero-vad/silero_vad_v5.onnx" },
  };
  if (kokoroRes) {
    modelsJson.kokoro = {
      dir: kokoroRes.folderName,
      file: kokoroRes.modelFile,
      sha256: kokoroRes.sha256,
      voices: kokoroRes.voices,
    };
  }
  const modelsJsonTarget = assertInside(dest, path.join(modelsDirOut, "models.json"));
  fs.writeFileSync(modelsJsonTarget, `${JSON.stringify(modelsJson, null, 2)}\n`);
  copied.push([modelsJsonTarget, fs.statSync(modelsJsonTarget).size]);

  for (const e of fs.readdirSync(modelsDirOut, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (e.name === whisperRes.folderName || e.name === "silero-vad") continue;
    if (kokoroRes && e.name === kokoroRes.folderName) continue;
    const dir = path.join(modelsDirOut, e.name);
    o.log(`not used any more: ${e.name}, ${dirSizeBytes(dir)}`);
  }
  return copied;
}

/** Fill a portable folder with the model files, for use later with `--models`. */
export async function downloadModels(options) {
  const dest = path.resolve(options.dest);
  const o = commonOptions(options);

  const whisperRes = await resolveAndPrepareWhisper({
    spec: o.spec, dtype: o.dtype, manifest: o.manifest, modelsDir: null, cacheDir: o.cacheDir,
    offline: o.offline, endpoint: o.endpoint, token: o.token, fetchFn: o.fetchFn, log: o.log,
  });
  const vadRes = await resolveAndPrepareVad({
    manifest: o.manifest, modelsDir: null, localModelDir: null, cacheDir: o.cacheDir,
    offline: o.offline, fetchFn: o.fetchFn,
  });
  const kokoroRes = await resolveKokoro({
    enabled: o.kokoroEnabled,
    spec: o.kokoroSpec,
    dtype: o.kokoroDtype,
    voices: o.kokoroVoices,
    manifest: o.manifest,
    modelsDir: null,
    cacheDir: o.cacheDir,
    offline: o.offline,
    endpoint: o.endpoint,
    token: o.token,
    fetchFn: o.fetchFn,
    kokoroVoicesDir: o.kokoroEnabled ? (o.kokoroVoicesDir ?? resolveKokoroVoicesDir()) : null,
    log: o.log,
  });
  throwIfMissing([
    ...(whisperRes.missing ?? []),
    ...(vadRes.missing ?? []),
    ...(kokoroRes?.missing ?? []),
  ]);

  requireValidFolderName(whisperRes.folderName);
  const copied = [];
  for (const rel of whisperRes.files) {
    copyFile(path.join(whisperRes.dir, rel), path.join(dest, whisperRes.folderName, rel), copied, dest);
  }
  copyFile(
    path.join(vadRes.dir, vadRes.file),
    path.join(dest, "silero-vad", "silero_vad_v5.onnx"),
    copied,
    dest,
  );
  let kokoroIndexEntry;
  if (kokoroRes) {
    requireValidFolderName(kokoroRes.folderName);
    for (const rel of kokoroRes.files) {
      copyFile(path.join(kokoroRes.dir, rel), path.join(dest, kokoroRes.folderName, rel), copied, dest);
    }
    // Copy voices into --models only when they did NOT come from kokoro-js.
    for (const vf of kokoroRes.voiceFiles) {
      if (vf.fromPackage) continue;
      copyFile(vf.path, path.join(dest, kokoroRes.folderName, vf.rel), copied, dest);
    }
    kokoroIndexEntry = {
      spec: o.kokoroSpec,
      folder: kokoroRes.folderName,
      file: kokoroRes.modelFile,
      sha256: kokoroRes.sha256,
      repo: kokoroRes.repo ?? null,
      commit: kokoroRes.commit ?? null,
      dtype: kokoroRes.dtype,
      voices: kokoroRes.voices,
    };
  }
  writeIndex(dest, o.spec, {
    folder: whisperRes.folderName,
    repo: whisperRes.repo ?? null,
    commit: whisperRes.commit ?? null,
    dtype: whisperRes.dtype,
  }, kokoroIndexEntry);
  const indexFile = assertInside(dest, path.join(dest, "index.json"));
  copied.push([indexFile, fs.statSync(indexFile).size]);
  return copied;
}

const USAGE = [
  "usage: web-agent-whisper copy-assets <dest> [--whisper <model>] [--whisper-dtype <type>] [--kokoro <model>] [--kokoro-dtype <type>] [--kokoro-voices <list>] [--no-kokoro] [--models <dir>] [--offline]",
  "       web-agent-whisper download-models <dir> [--whisper <model>] [--whisper-dtype <type>] [--kokoro <model>] [--kokoro-dtype <type>] [--kokoro-voices <list>] [--no-kokoro] [--offline]",
].join("\n");

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        whisper: { type: "string" },
        "whisper-dtype": { type: "string" },
        kokoro: { type: "string" },
        "kokoro-dtype": { type: "string" },
        "kokoro-voices": { type: "string" },
        "no-kokoro": { type: "boolean" },
        models: { type: "string" },
        offline: { type: "boolean" },
      },
    });
  } catch {
    console.error(USAGE);
    return 2;
  }
  const { positionals, values } = parsed;
  const [cmd, dest] = positionals;
  if ((cmd !== "copy-assets" && cmd !== "download-models") || !dest || positionals.length > 2) {
    console.error(USAGE);
    return 2;
  }
  if (cmd === "download-models" && values.models !== undefined) {
    console.error("download-models does not accept --models");
    console.error(USAGE);
    return 2;
  }
  const hasKokoroFlag = values.kokoro !== undefined
    || values["kokoro-dtype"] !== undefined
    || values["kokoro-voices"] !== undefined;
  if (values["no-kokoro"] === true && hasKokoroFlag) {
    console.error("--no-kokoro cannot be used with --kokoro, --kokoro-dtype or --kokoro-voices");
    console.error(USAGE);
    return 2;
  }
  if (values.kokoro !== undefined && values.kokoro.length === 0) {
    console.error("--kokoro requires a value");
    console.error(USAGE);
    return 2;
  }
  const common = {
    dest,
    whisper: values.whisper,
    dtype: values["whisper-dtype"],
    kokoro: values.kokoro,
    kokoroDtype: values["kokoro-dtype"],
    kokoroVoices: values["kokoro-voices"],
    noKokoro: values["no-kokoro"] === true,
    offline: values.offline === true,
  };
  try {
    const out = path.resolve(dest);
    const copied = cmd === "copy-assets"
      ? await copyAssets({
        ...common,
        modelsDir: values.models ?? process.env.WEB_AGENT_MODELS_DIR,
        ortDist: resolveOrtDist(),
      })
      : await downloadModels(common);
    let total = 0;
    for (const [p, b] of copied) {
      total += b;
      console.log(`${b}\t${path.relative(out, p)}`);
    }
    console.log(`copied ${copied.length} files, ${total} bytes, to ${out}`);
    return 0;
  } catch (e) {
    console.error(`${cmd} failed: ${e instanceof Error ? e.message : String(e)}`);
    return e && e.isUsageError ? 2 : 1;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
