import fs from "node:fs";
import path from "node:path";
import {
  assertInside, dtypeSuffix, ensureCacheWritable, externalDataFiles, fetchToCache,
  isLocalSpec, isSafeSubpath, isValidCommit, isValidFolderName, KOKORO_CONFIG_FILES,
  KOKORO_VOICE_RE, manifestFileUrl, parseRepoSpec, refFile, safeFetchWithToken,
  safeFolderName, sha256HexFile, validateDtype, verifyFileHash, walkFiles,
} from "./model-fetch.mjs";
import { findLocalKokoroDir } from "./model-index.mjs";

/** Parse, validate and deduplicate a comma-separated Kokoro voice list. */
export function parseKokoroVoices(input) {
  const raw = Array.isArray(input) ? input : String(input ?? "").split(",");
  const out = [];
  for (const item of raw) {
    const v = String(item).trim();
    if (!v) continue;
    if (!KOKORO_VOICE_RE.test(v)) {
      throw new Error(
        `voice ${v} is not supported: kokoro-js speaks English voices only (af_, am_, bf_, bm_)`,
      );
    }
    if (!out.includes(v)) out.push(v);
  }
  if (out.length === 0) {
    const err = new Error("empty voice list: pass at least one voice with --kokoro-voices");
    err.isUsageError = true;
    throw err;
  }
  return out;
}

/** Map Kokoro ONNX paths to dtype names. */
export function availableKokoroDtypesInFiles(paths) {
  const names = [];
  for (const raw of paths) {
    const p = String(raw).replace(/\\/g, "/");
    const m = /^onnx\/model(.*)\.onnx$/.exec(p);
    if (!m) continue;
    let name;
    if (m[1] === "") name = "fp32";
    else if (m[1] === "_quantized") name = "q8";
    else name = m[1].replace(/^_/, "");
    if (!names.includes(name)) names.push(name);
  }
  return names.sort();
}

export const KOKORO_MODELS_HINT = "Add the Kokoro files, or pass --no-kokoro.";

function withKokoroModelsHint(message) {
  return `${message} ${KOKORO_MODELS_HINT}`;
}

function listPackageVoices(voicesDir) {
  if (!voicesDir || !fs.existsSync(voicesDir) || !fs.statSync(voicesDir).isDirectory()) return [];
  return fs.readdirSync(voicesDir)
    .filter((f) => f.endsWith(".bin"))
    .map((f) => f.slice(0, -4))
    .filter((v) => KOKORO_VOICE_RE.test(v))
    .sort();
}

function listDirVoices(existing) {
  return existing
    .filter((f) => /^voices\/[^/]+\.bin$/.test(f))
    .map((f) => f.slice("voices/".length, -4))
    .sort();
}

function missingVoiceError(voice, available) {
  const list = available.length > 0 ? available.join(", ") : "none";
  return new Error(`voice "${voice}" not found. Available voices: ${list}.`);
}

function selectLocalKokoroModelFile(dir, existing, dtype) {
  const expected = `onnx/model${dtypeSuffix(dtype)}.onnx`;
  if (existing.includes(expected)) return expected;
  const topLevel = existing.filter((f) => !f.includes("/") && f.endsWith(".onnx")).sort();
  if (topLevel.length === 1) return topLevel[0];
  const foundOnnx = existing.filter((f) => f.endsWith(".onnx")).sort();
  const listed = foundOnnx.length > 0 ? foundOnnx.join(", ") : "none";
  throw new Error(
    `local Kokoro model ${dir} must contain ${expected} or a single *.onnx file directly in the folder. Found: ${listed}.`,
  );
}

function resolveStaticVoices(voices, localDir, existing, kokoroVoicesDir) {
  const resolved = [];
  const available = Array.from(new Set([...listDirVoices(existing), ...listPackageVoices(kokoroVoicesDir)])).sort();
  for (const v of voices) {
    const rel = `voices/${v}.bin`;
    if (localDir && existing.includes(rel)) {
      resolved.push({ voice: v, path: path.join(localDir, rel), rel, fromPackage: false });
      continue;
    }
    const pkgPath = kokoroVoicesDir ? path.join(kokoroVoicesDir, `${v}.bin`) : null;
    if (pkgPath && fs.existsSync(pkgPath)) {
      resolved.push({ voice: v, path: pkgPath, rel, fromPackage: true });
      continue;
    }
    throw missingVoiceError(v, available);
  }
  return resolved;
}

async function prepareLocalKokoro({ spec, dtype, voices, kokoroVoicesDir, log }) {
  const dir = path.resolve(spec);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`local Kokoro model folder not found: ${dir}`);
  }
  const existing = walkFiles(dir);
  const missingConfig = KOKORO_CONFIG_FILES.filter((f) => !existing.includes(f));
  if (missingConfig.length > 0) {
    throw new Error(`local Kokoro model ${dir} is missing required file(s): ${missingConfig.join(", ")}.`);
  }
  const modelFile = selectLocalKokoroModelFile(dir, existing, dtype);
  const files = [...KOKORO_CONFIG_FILES, modelFile, ...externalDataFiles(existing, [modelFile])];
  const voiceFiles = resolveStaticVoices(voices, dir, existing, kokoroVoicesDir);
  log("local model, hashes not checked");
  const sha256 = await sha256HexFile(path.join(dir, modelFile));
  const folderName = safeFolderName(`local-${path.basename(dir)}-${sha256.slice(0, 8)}`);
  return {
    folderName, dir, files, modelFile, sha256, dtype,
    voices, voiceFiles, local: true, repo: null, commit: null, missing: [],
  };
}

async function prepareManifestKokoro({
  spec, dtype, entry, manifest, modelsDir, cacheDir, offline, endpoint, token,
  fetchFn, voices, kokoroVoicesDir,
}) {
  const modelFileMeta = entry.files.find((f) => f.path === entry.modelFile);
  if (!modelFileMeta) {
    throw new Error(`manifest Kokoro model "${spec}" is missing modelFile entry ${entry.modelFile}`);
  }

  if (modelsDir) {
    const found = findLocalKokoroDir(modelsDir, spec, manifest);
    for (const f of entry.files) {
      const target = path.join(found.dir, f.path);
      if (!fs.existsSync(target)) {
        throw new Error(withKokoroModelsHint(
          `manifest Kokoro model "${spec}" is missing ${f.path} under ${found.dir}`,
        ));
      }
      if (!(await verifyFileHash(target, { bytes: f.bytes, sha256: f.sha256 }))) {
        throw new Error(`manifest Kokoro model file is damaged: ${f.path} under ${found.dir}`);
      }
    }
    const existing = walkFiles(found.dir);
    const files = [...entry.files.map((f) => f.path), ...externalDataFiles(existing, [entry.modelFile])];
    const voiceFiles = resolveStaticVoices(voices, found.dir, existing, kokoroVoicesDir);
    return {
      folderName: spec, dir: found.dir, files, modelFile: entry.modelFile,
      sha256: modelFileMeta.sha256, dtype, voices, voiceFiles,
      local: true, repo: entry.repo ?? null, commit: entry.commit ?? null, missing: [],
    };
  }

  // Voices for manifest entries come from kokoro-js with 0 network requests.
  const voiceFiles = resolveStaticVoices(voices, null, [], kokoroVoicesDir);
  const endpointOrigin = new URL(endpoint).origin;
  const missing = [];
  for (const f of entry.files) {
    const cacheTarget = path.join(cacheDir, spec, f.path);
    const { url, isHf } = manifestFileUrl(f, entry, endpoint);
    const res = await fetchToCache({
      cacheRoot: cacheDir, cacheTarget, url, bytes: f.bytes, sha256: f.sha256, offline, fetchFn,
      endpointOrigin: isHf ? endpointOrigin : null,
      token: isHf ? token : null,
      label: `${spec}/${f.path}`,
    });
    if (res.missing) missing.push({ file: `${spec}/${f.path}`, url });
  }
  const dir = path.join(cacheDir, spec);
  const existing = missing.length > 0 ? [] : walkFiles(dir);
  const files = [...entry.files.map((f) => f.path), ...externalDataFiles(existing, [entry.modelFile])];
  return {
    folderName: spec, dir, files, modelFile: entry.modelFile,
    sha256: modelFileMeta.sha256, dtype, voices, voiceFiles,
    local: false, repo: entry.repo ?? null, commit: entry.commit ?? null, missing,
  };
}

function kokoroMissingRequiredError(where, missingFile, available, dtype) {
  if (missingFile.endsWith(".onnx")) {
    const list = available.length > 0 ? available.join(", ") : "none";
    return new Error(`${where} is missing ${missingFile} for type "${dtype}". Available types: ${list}.`);
  }
  return new Error(`${where} is missing required file ${missingFile}.`);
}

async function prepareRepoKokoro({
  spec, dtype, manifest, modelsDir, cacheDir, offline, endpoint, token,
  fetchFn, log, voices, kokoroVoicesDir, pinnedCommit = null,
}) {
  let parsed;
  try {
    parsed = parseRepoSpec(spec, { models: manifest.kokoro ?? {} });
  } catch {
    const names = Object.keys(manifest.kokoro ?? {}).join(", ");
    throw new Error(
      `unknown Kokoro model "${spec}". Available model names: ${names}. Use <owner>/<name> or <owner>/<name>@<ref>, or a local folder.`,
    );
  }
  const { owner, name, repo } = parsed;
  const revision = pinnedCommit ?? parsed.revision;
  const modelFile = `onnx/model${dtypeSuffix(dtype)}.onnx`;
  const required = [...KOKORO_CONFIG_FILES, modelFile];

  if (modelsDir) {
    const found = findLocalKokoroDir(modelsDir, spec, manifest);
    const existing = walkFiles(found.dir);
    const missingConfig = KOKORO_CONFIG_FILES.filter((f) => !existing.includes(f));
    if (missingConfig.length > 0) {
      throw new Error(withKokoroModelsHint(
        `local Kokoro model ${found.dir} is missing required file(s): ${missingConfig.join(", ")}.`,
      ));
    }
    const chosenModel = existing.includes(modelFile)
      ? modelFile
      : selectLocalKokoroModelFile(found.dir, existing, dtype);
    const files = [...KOKORO_CONFIG_FILES, chosenModel, ...externalDataFiles(existing, [chosenModel])];
    const voiceFiles = resolveStaticVoices(voices, found.dir, existing, kokoroVoicesDir);
    log("non-manifest model from --models, hashes not checked");
    const sha256 = await sha256HexFile(path.join(found.dir, chosenModel));
    return {
      folderName: found.entry?.folder ?? found.folder, dir: found.dir, files,
      modelFile: chosenModel, sha256, dtype, voices, voiceFiles,
      local: true, repo, commit: found.entry?.commit ?? pinnedCommit, missing: [],
    };
  }

  const refKey = pinnedCommit ? `${spec}@${pinnedCommit}` : spec;
  const notInCache = () => new Error(
    `not in the cache: ${refKey}. Run web-agent-whisper download-models <dir> --kokoro ${spec} --kokoro-dtype ${dtype} on an online machine.`,
  );
  const rp = refFile(cacheDir, owner, name, revision);
  if (offline) {
    if (!fs.existsSync(rp)) throw notInCache();
    let ref = null;
    try { ref = JSON.parse(fs.readFileSync(rp, "utf8")); } catch { ref = null; }
    if (!ref || !isValidCommit(ref.commit) || !isValidFolderName(ref.folderName)) throw notInCache();
    const commit = ref.commit;
    const folderName = ref.folderName;
    const dir = assertInside(cacheDir, path.join(cacheDir, folderName));
    const treePath = path.join(dir, ".tree.json");
    if (!fs.existsSync(treePath)) throw notInCache();
    let tree = null;
    try { tree = JSON.parse(fs.readFileSync(treePath, "utf8")); } catch { tree = null; }
    const treeFiles = tree && Array.isArray(tree.files) ? tree.files : null;
    if (!treeFiles || treeFiles.some((f) => !f || typeof f !== "object" || !isSafeSubpath(f.path))) {
      throw notInCache();
    }
    const listed = treeFiles.map((f) => f.path);
    const missingRequired = required.filter((f) => !listed.includes(f));
    if (missingRequired.length > 0) {
      throw kokoroMissingRequiredError(
        `cached Kokoro model ${repo}@${commit}`, missingRequired[0], availableKokoroDtypesInFiles(listed), dtype,
      );
    }
    const files = [...required, ...externalDataFiles(listed, [modelFile])];
    const missing = [];
    const voiceFiles = [];
    const pkgVoices = listPackageVoices(kokoroVoicesDir);
    const repoVoices = listDirVoices(listed);
    const availableVoices = Array.from(new Set([...repoVoices, ...pkgVoices])).sort();
    for (const p of files) {
      const meta = treeFiles.find((f) => f.path === p);
      if (!meta) continue;
      const cacheTarget = assertInside(cacheDir, path.join(dir, p));
      const url = `${endpoint}/${repo}/resolve/${commit}/${p}`;
      if (!fs.existsSync(cacheTarget)) {
        missing.push({ file: `${folderName}/${p}`, url });
        continue;
      }
      if (!(await verifyFileHash(cacheTarget, meta))) {
        throw new Error(`cached file is damaged: ${folderName}/${p} (${cacheTarget})`);
      }
    }
    for (const v of voices) {
      const rel = `voices/${v}.bin`;
      const meta = treeFiles.find((f) => f.path === rel);
      if (meta) {
        const cacheTarget = assertInside(cacheDir, path.join(dir, rel));
        const url = `${endpoint}/${repo}/resolve/${commit}/${rel}`;
        if (!fs.existsSync(cacheTarget)) {
          missing.push({ file: `${folderName}/${rel}`, url });
        } else if (!(await verifyFileHash(cacheTarget, meta))) {
          throw new Error(`cached file is damaged: ${folderName}/${rel} (${cacheTarget})`);
        } else {
          voiceFiles.push({ voice: v, path: cacheTarget, rel, fromPackage: false });
        }
        continue;
      }
      const pkgPath = kokoroVoicesDir ? path.join(kokoroVoicesDir, `${v}.bin`) : null;
      if (pkgPath && fs.existsSync(pkgPath)) {
        voiceFiles.push({ voice: v, path: pkgPath, rel, fromPackage: true });
        continue;
      }
      throw missingVoiceError(v, availableVoices);
    }
    const modelMeta = treeFiles.find((f) => f.path === modelFile);
    const sha256 = missing.some((m) => m.file === `${folderName}/${modelFile}`)
      ? (modelMeta?.sha256 ?? "")
      : (modelMeta?.sha256 ?? await sha256HexFile(path.join(dir, modelFile)));
    return {
      folderName, dir, files, modelFile, sha256, dtype, voices, voiceFiles,
      local: false, repo, commit, missing,
    };
  }

  const endpointOrigin = new URL(endpoint).origin;
  let commit = pinnedCommit;
  if (!commit) {
    const revRes = await safeFetchWithToken(
      `${endpoint}/api/models/${repo}/revision/${encodeURIComponent(revision)}`,
      { fetchFn, endpointOrigin, token, what: `Hugging Face revision for ${repo}@${revision}` },
    );
    if (!revRes.ok) {
      throw new Error(`Hugging Face model ${repo} revision ${revision}: HTTP ${revRes.status}`);
    }
    const revJson = await revRes.json();
    commit = revJson?.sha;
  }
  if (!isValidCommit(commit)) {
    throw new Error(`Hugging Face model ${repo} revision ${revision}: invalid or missing commit`);
  }
  log(`${repo}@${commit}`);

  const treeRes = await safeFetchWithToken(
    `${endpoint}/api/models/${repo}/tree/${commit}?recursive=true`,
    { fetchFn, endpointOrigin, token, what: `Hugging Face file list for ${repo}@${commit}` },
  );
  if (!treeRes.ok) {
    throw new Error(`Hugging Face model ${repo} at ${commit}: HTTP ${treeRes.status} listing files`);
  }
  const treeJson = await treeRes.json();
  const entries = (Array.isArray(treeJson) ? treeJson : [])
    .filter((e) => e && (e.type === "file" || e.type === undefined));
  for (const e of entries) {
    if (!isSafeSubpath(e.path)) {
      throw new Error(`unsafe file path from Hugging Face file list: ${JSON.stringify(e.path)}`);
    }
  }
  const byPath = new Map(entries.map((e) => [e.path, e]));
  const listed = entries.map((e) => e.path);
  const missingRequired = required.filter((f) => !byPath.has(f));
  if (missingRequired.length > 0) {
    throw kokoroMissingRequiredError(
      `model ${repo}@${commit}`, missingRequired[0], availableKokoroDtypesInFiles(listed), dtype,
    );
  }

  const pkgVoices = listPackageVoices(kokoroVoicesDir);
  const repoVoices = listDirVoices(listed);
  const availableVoices = Array.from(new Set([...repoVoices, ...pkgVoices])).sort();
  const repoVoicePaths = [];
  const pkgVoiceFiles = [];
  for (const v of voices) {
    const rel = `voices/${v}.bin`;
    if (byPath.has(rel)) {
      repoVoicePaths.push({ voice: v, rel });
      continue;
    }
    const pkgPath = kokoroVoicesDir ? path.join(kokoroVoicesDir, `${v}.bin`) : null;
    if (pkgPath && fs.existsSync(pkgPath)) {
      pkgVoiceFiles.push({ voice: v, path: pkgPath, rel, fromPackage: true });
      continue;
    }
    throw missingVoiceError(v, availableVoices);
  }

  const files = [...required, ...externalDataFiles(listed, [modelFile])];
  const allToFetch = [...files, ...repoVoicePaths.map((x) => x.rel)];
  const folderName = safeFolderName(`${owner}-${name}-${commit.slice(0, 8)}`);
  const selected = allToFetch.map((p) => {
    const e = byPath.get(p);
    if (!e) return null;
    const sha256 = e.lfs?.oid ?? null;
    const gitBlobSha1 = sha256 ? null : e.oid ?? null;
    return { path: p, bytes: e.size ?? 0, sha256, gitBlobSha1 };
  }).filter(Boolean);

  ensureCacheWritable(cacheDir);
  const dir = assertInside(cacheDir, path.join(cacheDir, folderName));
  for (const f of selected) {
    const cacheTarget = assertInside(cacheDir, path.join(dir, f.path));
    const url = `${endpoint}/${repo}/resolve/${commit}/${f.path}`;
    await fetchToCache({
      cacheRoot: cacheDir, cacheTarget, url, bytes: f.bytes,
      sha256: f.sha256 ?? undefined, gitBlobSha1: f.gitBlobSha1 ?? undefined,
      offline: false, fetchFn, endpointOrigin, token, label: `${folderName}/${f.path}`,
    });
  }
  const treePath = assertInside(cacheDir, path.join(dir, ".tree.json"));
  fs.writeFileSync(treePath, JSON.stringify({ repo, commit, revision, files: selected }, null, 2));
  const refOut = assertInside(cacheDir, rp);
  fs.mkdirSync(path.dirname(refOut), { recursive: true });
  fs.writeFileSync(refOut, JSON.stringify({ commit, folderName }, null, 2));

  const voiceFiles = [
    ...repoVoicePaths.map((x) => ({ voice: x.voice, path: path.join(dir, x.rel), rel: x.rel, fromPackage: false })),
    ...pkgVoiceFiles,
  ];
  // Preserve requested voice order.
  voiceFiles.sort((a, b) => voices.indexOf(a.voice) - voices.indexOf(b.voice));
  const modelMeta = selected.find((f) => f.path === modelFile);
  const sha256 = modelMeta?.sha256 ?? await sha256HexFile(path.join(dir, modelFile));
  return {
    folderName, dir, files, modelFile, sha256, dtype, voices, voiceFiles,
    local: false, repo, commit, missing: [],
  };
}

/** Resolve and fetch one Kokoro TTS model and its voices. */
export async function resolveKokoro(opts) {
  const {
    spec, dtype = "fp32", voices = "af_heart", enabled = true, manifest,
    modelsDir = null, cacheDir, offline = false, endpoint, token = null,
    fetchFn = globalThis.fetch, kokoroVoicesDir = null,
    log = (line) => console.log(line),
  } = opts;
  if (!enabled) return null;
  validateDtype(dtype);
  const voiceList = parseKokoroVoices(voices);
  if (isLocalSpec(spec)) {
    return prepareLocalKokoro({ spec, dtype, voices: voiceList, kokoroVoicesDir, log });
  }
  const entry = manifest.kokoro?.[spec];
  if (entry) {
    if (dtype === entry.dtype) {
      return prepareManifestKokoro({
        spec, dtype, entry, manifest, modelsDir, cacheDir, offline, endpoint, token,
        fetchFn, voices: voiceList, kokoroVoicesDir,
      });
    }
    if (!entry.repo) {
      throw new Error(
        `${spec} has type ${entry.dtype} only. Use --kokoro kokoro-82m-v1.0 for other types`,
      );
    }
    return prepareRepoKokoro({
      spec: entry.repo, dtype, manifest, modelsDir, cacheDir, offline, endpoint, token,
      fetchFn, log, voices: voiceList, kokoroVoicesDir, pinnedCommit: entry.commit ?? null,
    });
  }
  return prepareRepoKokoro({
    spec, dtype, manifest, modelsDir, cacheDir, offline, endpoint, token,
    fetchFn, log, voices: voiceList, kokoroVoicesDir,
  });
}
