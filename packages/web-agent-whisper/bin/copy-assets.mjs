#!/usr/bin/env node
// web-agent-whisper copy-assets <dest> [--stt <list|none>] [--tts <list|none>] [--runtime <name>] [--languages <a,b>] ...
// web-agent-whisper download-models <dir> [--stt <list|none>] [--tts <list|none>] [--runtime <name>] [--languages <a,b>] ...
// web-agent-whisper list-models [--json]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSelection, parseCliArgs, USAGE } from "./cli-args.mjs";
import {
  assertInside, defaultCacheDir, dirSizeBytes, formatMissing, formatModelsTable,
  hfEndpoint, isOffline, isValidFolderName, listModelsData, resolveAndPrepareVad,
  resolveAndPrepareWhisper, resolveKokoro, resolveListEntry, resolveOwnModel,
  resolveTinyAsrEngine, writeListIndex,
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

function commonOptions(options) {
  const env = options.env ?? process.env;
  const manifest = options.manifest ?? loadManifest();
  return {
    env,
    manifest,
    stt: options.stt,
    tts: options.tts,
    runtime: options.runtime,
    languages: options.languages,
    whisper: options.whisper,
    dtype: options.dtype ?? "q8",
    kokoro: options.kokoro,
    kokoroDtype: options.kokoroDtype ?? "fp32",
    kokoroVoices: options.kokoroVoices ?? "af_heart",
    noKokoro: options.noKokoro === true,
    rawKokoroDtype: options.kokoroDtype,
    rawKokoroVoices: options.kokoroVoices,
    kokoroVoicesDir: options.kokoroVoicesDir ?? null,
    resolveKokoroVoices: options.resolveKokoroVoices ?? resolveKokoroVoicesDir,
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

async function resolveOneItem(item, o, modelsDir) {
  if (item.runtime === "transformers") {
    const res = await resolveAndPrepareWhisper({
      spec: item.spec, dtype: o.dtype, manifest: o.manifest, modelsDir, cacheDir: o.cacheDir,
      offline: o.offline, endpoint: o.endpoint, token: o.token, fetchFn: o.fetchFn, log: o.log,
    });
    const entry = item.entry ?? null;
    const languages = item.languages ?? entry?.languages ?? ["en"];
    if (item.type === "legacy-whisper" && !item.languages && res.multilingual) {
      o.log("This model knows more languages. Name them with --languages.");
    }
    return {
      kind: "stt", runtime: "transformers", id: entry ? entry.id : item.spec, spec: item.spec,
      folderName: res.folderName, dir: res.dir, files: res.files, res, languages,
      jsonEntry: {
        id: entry ? entry.id : res.folderName,
        runtime: "transformers",
        dir: res.folderName,
        languages,
        files: {},
        options: { dtype: res.dtype, multilingual: res.multilingual },
      },
      missing: res.missing ?? [],
    };
  }

  if (item.runtime === "kokoro") {
    const kokoroVoicesDir = o.kokoroVoicesDir ?? resolveKokoroVoicesDir();
    const res = await resolveKokoro({
      enabled: true, spec: item.spec, dtype: o.kokoroDtype, voices: o.kokoroVoices,
      manifest: o.manifest, modelsDir, cacheDir: o.cacheDir, offline: o.offline,
      endpoint: o.endpoint, token: o.token, fetchFn: o.fetchFn, kokoroVoicesDir, log: o.log,
    });
    const entry = item.entry ?? null;
    const languages = item.languages ?? entry?.languages ?? ["en"];
    return {
      kind: "tts", runtime: "kokoro", id: entry ? entry.id : item.spec, spec: item.spec,
      folderName: res.folderName, dir: res.dir, files: res.files, voiceFiles: res.voiceFiles, res, languages,
      jsonEntry: {
        id: entry ? entry.id : res.folderName,
        runtime: "kokoro",
        dir: res.folderName,
        languages,
        files: { model: { path: res.modelFile, sha256: res.sha256 } },
        options: { dtype: res.dtype, voices: res.voices },
      },
      missing: res.missing ?? [],
    };
  }

  const res = item.type === "manifest"
    ? await resolveListEntry({
      entry: item.entry, modelsDir, cacheDir: o.cacheDir, offline: o.offline,
      endpoint: o.endpoint, token: o.token, fetchFn: o.fetchFn,
    })
    : await resolveOwnModel({
      spec: item.spec, kind: item.kind, runtime: item.runtime, languages: item.languages,
      manifest: o.manifest, modelsDir, cacheDir: o.cacheDir, offline: o.offline,
      endpoint: o.endpoint, token: o.token, fetchFn: o.fetchFn, log: o.log,
    });

  return {
    kind: item.kind, runtime: item.runtime, id: res.id, spec: item.spec,
    folderName: res.folderName, fileResults: res.fileResults, res, languages: res.languages,
    jsonEntry: {
      id: res.id,
      runtime: item.runtime,
      dir: res.folderName,
      languages: res.languages,
      files: res.filesMap,
    },
    missing: res.missing ?? [],
  };
}

function assertUniqueFolders(resolved, hasVad) {
  const seen = new Set();
  if (hasVad) seen.add("silero-vad");
  for (const r of resolved) {
    requireValidFolderName(r.folderName);
    if (seen.has(r.folderName)) {
      throw new Error(`duplicate model folder "${r.folderName}"`);
    }
    seen.add(r.folderName);
  }
}

/** The voices folder of the installed kokoro-js. Without the package: an error that says what to do. */
function kokoroVoicesDirOrStop(o) {
  if (o.kokoroVoicesDir) return o.kokoroVoicesDir;
  try {
    return o.resolveKokoroVoices();
  } catch {
    throw new Error(
      "the Kokoro voice needs the package kokoro-js, which is not installed. "
        + 'Install it with "npm install kokoro-js@1.2.1", or use --no-kokoro or another --tts model.',
    );
  }
}

async function resolveSelection(o, modelsDir) {
  const selection = buildSelection({
    stt: o.stt, tts: o.tts, runtime: o.runtime, languages: o.languages,
    whisper: o.whisper, kokoro: o.kokoro, noKokoro: o.noKokoro,
    kokoroDtype: o.rawKokoroDtype, kokoroVoices: o.rawKokoroVoices,
  }, o.manifest, o.env);
  if (selection.ttsItems.some((i) => i.runtime === "kokoro")) {
    o.kokoroVoicesDir = kokoroVoicesDirOrStop(o); // before any download
  }

  const sttResults = [];
  for (const item of selection.sttItems) {
    sttResults.push(await resolveOneItem(item, o, modelsDir));
  }
  const ttsResults = [];
  for (const item of selection.ttsItems) {
    ttsResults.push(await resolveOneItem(item, o, modelsDir));
  }
  const all = [...sttResults, ...ttsResults];
  const needsSilero = sttResults.length > 0;
  const firstWhisper = sttResults.find((r) => r.runtime === "transformers") ?? null;
  const vadRes = needsSilero
    ? await resolveAndPrepareVad({
      manifest: o.manifest, modelsDir,
      localModelDir: modelsDir ? null : (firstWhisper?.res.local ? firstWhisper.res.dir : null),
      cacheDir: o.cacheDir, offline: o.offline, fetchFn: o.fetchFn,
    })
    : null;
  const needsTinyAsr = all.some((r) => r.runtime === "tinyasr");
  const tinyAsrEngine = needsTinyAsr
    ? await resolveTinyAsrEngine({
      manifest: o.manifest, modelsDir, cacheDir: o.cacheDir, offline: o.offline,
      endpoint: o.endpoint, token: o.token, fetchFn: o.fetchFn,
    })
    : null;
  const needsOrt = needsSilero || all.some((r) => r.runtime !== "tinyasr");

  throwIfMissing([
    ...all.flatMap((r) => r.missing),
    ...(vadRes?.missing ?? []),
    ...(tinyAsrEngine?.missing ?? []),
  ]);
  assertUniqueFolders(all, needsSilero);
  return { sttResults, ttsResults, all, vadRes, tinyAsrEngine, needsOrt };
}

function copyModelInto(r, baseDir, root, copied, skipPackageVoices) {
  const outDir = path.join(baseDir, r.folderName);
  if (r.runtime === "transformers" || r.runtime === "kokoro") {
    for (const rel of r.files) {
      copyFile(path.join(r.dir, rel), path.join(outDir, rel), copied, root);
    }
    if (r.runtime === "kokoro") {
      for (const vf of r.voiceFiles) {
        if (skipPackageVoices && vf.fromPackage) continue;
        copyFile(vf.path, path.join(outDir, vf.rel), copied, root);
      }
    }
    return;
  }
  for (const fr of r.fileResults) {
    copyFile(fr.srcPath, path.join(outDir, fr.path), copied, root);
  }
}

/** Copy the selected models, VAD, runtime engines and ORT files into a host's web server folder. */
export async function copyAssets(options) {
  const dest = path.resolve(options.dest);
  const ortDist = options.ortDist;
  const o = commonOptions(options);
  const modelsDir = options.modelsDir ? path.resolve(options.modelsDir) : null;
  const { sttResults, ttsResults, all, vadRes, tinyAsrEngine, needsOrt } = await resolveSelection(o, modelsDir);

  if (needsOrt) {
    for (const f of ORT_FILES) {
      if (!fs.existsSync(path.join(ortDist, f))) {
        throw new Error(`onnxruntime-web file missing: ${path.join(ortDist, f)}`);
      }
    }
  }

  const copied = [];
  const modelsDirOut = path.join(dest, "models");
  for (const r of all) {
    copyModelInto(r, modelsDirOut, dest, copied, false);
  }
  if (vadRes) {
    copyFile(path.join(vadRes.dir, vadRes.file), path.join(modelsDirOut, "silero-vad", "silero_vad_v5.onnx"), copied, dest);
  }
  if (needsOrt) {
    for (const f of ORT_FILES) {
      copyFile(path.join(ortDist, f), path.join(dest, "ort", f), copied, dest);
    }
  }
  if (tinyAsrEngine) {
    copyFile(tinyAsrEngine.srcPath, path.join(dest, tinyAsrEngine.rel), copied, dest);
  }

  const firstWhisper = sttResults.find((r) => r.runtime === "transformers") ?? null;
  const firstKokoro = ttsResults.find((r) => r.runtime === "kokoro") ?? null;
  const modelsJson = { version: 1 };
  if (firstWhisper) {
    modelsJson.whisper = {
      dir: firstWhisper.folderName,
      dtype: firstWhisper.res.dtype,
      multilingual: firstWhisper.res.multilingual,
    };
  }
  if (vadRes) modelsJson.vad = { file: "silero-vad/silero_vad_v5.onnx" };
  if (firstKokoro) {
    modelsJson.kokoro = {
      dir: firstKokoro.folderName,
      file: firstKokoro.res.modelFile,
      sha256: firstKokoro.res.sha256,
      voices: firstKokoro.res.voices,
    };
  }
  modelsJson.stt = sttResults.map((r) => r.jsonEntry);
  modelsJson.tts = ttsResults.map((r) => r.jsonEntry);
  if (tinyAsrEngine) {
    modelsJson.runtimes = { tinyasr: { engine: tinyAsrEngine.rel, sha256: tinyAsrEngine.sha256 } };
  }
  const modelsJsonTarget = assertInside(dest, path.join(modelsDirOut, "models.json"));
  fs.writeFileSync(modelsJsonTarget, `${JSON.stringify(modelsJson, null, 2)}\n`);
  copied.push([modelsJsonTarget, fs.statSync(modelsJsonTarget).size]);

  const activeDirs = new Set(all.map((r) => r.folderName));
  if (vadRes) activeDirs.add("silero-vad");
  for (const e of fs.readdirSync(modelsDirOut, { withFileTypes: true })) {
    if (!e.isDirectory() || activeDirs.has(e.name)) continue;
    o.log(`not used any more: ${e.name}, ${dirSizeBytes(path.join(modelsDirOut, e.name))}`);
  }
  const runtimesOut = path.join(dest, "runtimes");
  if (fs.existsSync(runtimesOut)) {
    for (const e of fs.readdirSync(runtimesOut, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      if (tinyAsrEngine && e.name === "tinyasr") continue;
      o.log(`not used any more: runtimes/${e.name}, ${dirSizeBytes(path.join(runtimesOut, e.name))}`);
    }
  }
  return copied;
}

/** Fill a portable folder with the selected model files, for use later with `--models`. */
export async function downloadModels(options) {
  const dest = path.resolve(options.dest);
  const o = commonOptions(options);
  const { sttResults, ttsResults, all, vadRes, tinyAsrEngine } = await resolveSelection(o, null);

  const copied = [];
  for (const r of all) {
    copyModelInto(r, dest, dest, copied, true);
  }
  if (vadRes) {
    copyFile(path.join(vadRes.dir, vadRes.file), path.join(dest, "silero-vad", "silero_vad_v5.onnx"), copied, dest);
  }
  if (tinyAsrEngine) {
    copyFile(tinyAsrEngine.srcPath, path.join(dest, tinyAsrEngine.rel), copied, dest);
  }

  const whisperEntries = sttResults
    .filter((r) => r.runtime === "transformers")
    .map((r) => ({
      spec: r.spec,
      entry: { folder: r.folderName, repo: r.res.repo ?? null, commit: r.res.commit ?? null, dtype: r.res.dtype },
    }));
  const firstKokoro = ttsResults.find((r) => r.runtime === "kokoro") ?? null;
  const kokoroEntry = firstKokoro
    ? {
      spec: firstKokoro.spec,
      folder: firstKokoro.folderName,
      file: firstKokoro.res.modelFile,
      sha256: firstKokoro.res.sha256,
      repo: firstKokoro.res.repo ?? null,
      commit: firstKokoro.res.commit ?? null,
      dtype: firstKokoro.res.dtype,
      voices: firstKokoro.res.voices,
    }
    : null;
  const toIndexEntry = (r) => {
    const out = { id: r.jsonEntry.id, runtime: r.runtime, folder: r.folderName, languages: r.languages, files: r.jsonEntry.files };
    if (r.jsonEntry.options) out.options = r.jsonEntry.options;
    return out;
  };
  writeListIndex(dest, {
    whisperEntries,
    vad: vadRes ? { file: "silero-vad/silero_vad_v5.onnx" } : null,
    kokoroEntry,
    stt: sttResults.map(toIndexEntry),
    tts: ttsResults.map(toIndexEntry),
    runtimes: tinyAsrEngine ? { tinyasr: { engine: tinyAsrEngine.rel, sha256: tinyAsrEngine.sha256 } } : null,
  });
  const indexFile = assertInside(dest, path.join(dest, "index.json"));
  copied.push([indexFile, fs.statSync(indexFile).size]);
  return copied;
}

export async function main(argv) {
  const parsed = parseCliArgs(argv);
  if (parsed.error) {
    console.error(parsed.error);
    return 2;
  }
  const { cmd, dest, values } = parsed;
  if (cmd === "list-models") {
    const rows = listModelsData(loadManifest());
    console.log(values.json ? JSON.stringify(rows, null, 2) : formatModelsTable(rows));
    return 0;
  }
  const common = {
    dest,
    stt: values.stt,
    tts: values.tts,
    runtime: values.runtime,
    languages: values.languages,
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
      ? await copyAssets({ ...common, modelsDir: values.models ?? process.env.WEB_AGENT_MODELS_DIR, ortDist: resolveOrtDist() })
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

export { USAGE };

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
