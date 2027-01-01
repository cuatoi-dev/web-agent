import fs from "node:fs";
import path from "node:path";
import {
  assertInside, dtypeSuffix, ensureCacheWritable, externalDataFiles, fetchToCache,
  isLocalSpec, isSafeSubpath, isValidCommit, isValidFolderName, manifestFileUrl,
  OPTIONAL_TOKENIZER_FILES, parseRepoSpec, refFile, REQUIRED_CONFIG_FILES,
  safeFetchWithToken, safeFolderName, sha256HexFile, validateDtype, verifyFileHash, walkFiles,
} from "./model-fetch.mjs";
import { findLocalModelDir } from "./model-index.mjs";

/** Map ONNX file paths to the dtype names they represent. */
export function availableDtypesInFiles(paths) {
  const encoders = new Map();
  const decoders = new Set();
  for (const raw of paths) {
    const p = String(raw).replace(/\\/g, "/");
    const enc = /^onnx\/encoder_model(.*)\.onnx$/.exec(p);
    if (enc) encoders.set(enc[1], true);
    const dec = /^onnx\/decoder_model_merged(.*)\.onnx$/.exec(p);
    if (dec) decoders.add(dec[1]);
  }
  const names = [];
  for (const suffix of encoders.keys()) {
    if (!decoders.has(suffix)) continue;
    let name;
    if (suffix === "") name = "fp32";
    else if (suffix === "_quantized") name = "q8";
    else name = suffix.replace(/^_/, "");
    if (!names.includes(name)) names.push(name);
  }
  return names.sort();
}


/** Decide whether a model is multilingual from its config files. */
export function detectMultilingual(modelDir) {
  const genPath = path.join(modelDir, "generation_config.json");
  if (fs.existsSync(genPath)) {
    const gen = JSON.parse(fs.readFileSync(genPath, "utf8"));
    if (typeof gen.is_multilingual === "boolean") return gen.is_multilingual;
  }
  const cfgPath = path.join(modelDir, "config.json");
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, "utf8")) : {};
  return cfg.vocab_size !== 51864;
}

function requiredFilesFor(dtype) {
  const suffix = dtypeSuffix(dtype);
  return [
    ...REQUIRED_CONFIG_FILES,
    `onnx/encoder_model${suffix}.onnx`,
    `onnx/decoder_model_merged${suffix}.onnx`,
  ];
}

function extraPresentFiles(existing, requiredOnnxPaths) {
  const out = [];
  for (const f of OPTIONAL_TOKENIZER_FILES) {
    if (existing.includes(f)) out.push(f);
  }
  for (const f of externalDataFiles(existing, requiredOnnxPaths)) {
    if (!out.includes(f)) out.push(f);
  }
  return out;
}


function missingRequiredError(where, missingFiles, available, dtype) {
  const list = available.length > 0 ? available.join(", ") : "none";
  return new Error(
    `${where} is missing ${missingFiles[0]} for type "${dtype}". Available types: ${list}.`,
  );
}

async function prepareLocalWhisper({ spec, dtype, log }) {
  const dir = path.resolve(spec);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`local model folder not found: ${dir}`);
  }
  const existing = walkFiles(dir);
  const required = requiredFilesFor(dtype);
  const missing = required.filter((f) => !existing.includes(f));
  if (missing.length > 0) {
    throw missingRequiredError(`local model ${dir}`, missing, availableDtypesInFiles(existing), dtype);
  }
  const onnx = required.slice(REQUIRED_CONFIG_FILES.length);
  const files = [...required, ...extraPresentFiles(existing, onnx)];
  log("local model, hashes not checked");
  const encoderPath = path.join(dir, `onnx/encoder_model${dtypeSuffix(dtype)}.onnx`);
  const hex = await sha256HexFile(encoderPath);
  const folderName = safeFolderName(`local-${path.basename(dir)}-${hex.slice(0, 8)}`);
  return {
    folderName, dir, files, dtype, multilingual: detectMultilingual(dir),
    local: true, repo: null, commit: null, missing: [],
  };
}

async function prepareManifestWhisper({ spec, dtype, entry, manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn, log }) {
  if (modelsDir) {
    const found = findLocalModelDir(modelsDir, spec, manifest);
    for (const f of entry.files) {
      const target = path.join(found.dir, f.path);
      if (!fs.existsSync(target)) {
        throw new Error(`manifest model "${spec}" is missing ${f.path} under ${found.dir}`);
      }
      if (!(await verifyFileHash(target, { bytes: f.bytes, sha256: f.sha256 }))) {
        throw new Error(`manifest model file is damaged: ${f.path} under ${found.dir}`);
      }
    }
    return {
      folderName: spec, dir: found.dir, files: entry.files.map((f) => f.path), dtype,
      multilingual: detectMultilingual(found.dir), local: true, repo: entry.repo, commit: entry.commit, missing: [],
    };
  }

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
  return {
    folderName: spec, dir, files: entry.files.map((f) => f.path), dtype,
    multilingual: missing.length > 0 ? Boolean(entry.multilingual) : detectMultilingual(dir),
    local: false, repo: entry.repo, commit: entry.commit, missing,
  };
}

async function prepareRepoWhisper({ spec, dtype, manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn, log }) {
  let parsed;
  try {
    parsed = parseRepoSpec(spec, manifest);
  } catch (e) {
    const names = Object.keys(manifest.models ?? {}).join(", ");
    throw new Error(
      `unknown model "${spec}". Available model names: ${names}. Use <owner>/<name> or <owner>/<name>@<ref>, or a local folder.`,
    );
  }
  const { owner, name, repo, revision } = parsed;
  const required = requiredFilesFor(dtype);
  const onnxRequired = required.slice(REQUIRED_CONFIG_FILES.length);

  if (modelsDir) {
    const found = findLocalModelDir(modelsDir, spec, manifest);
    const existing = walkFiles(found.dir);
    const missing = required.filter((f) => !existing.includes(f));
    if (missing.length > 0) {
      throw missingRequiredError(`local model ${found.dir}`, missing, availableDtypesInFiles(existing), dtype);
    }
    const files = [...required, ...extraPresentFiles(existing, onnxRequired)];
    log("non-manifest model from --models, hashes not checked");
    return {
      folderName: found.entry?.folder ?? found.folder, dir: found.dir, files, dtype,
      multilingual: detectMultilingual(found.dir), local: true, repo, commit: found.entry?.commit ?? null, missing: [],
    };
  }

  const notInCache = () => new Error(
    `not in the cache: ${spec}. Run web-agent-whisper download-models <dir> --whisper ${spec} --whisper-dtype ${dtype} on an online machine.`,
  );
  const refPath = refFile(cacheDir, owner, name, revision);
  if (offline) {
    if (!fs.existsSync(refPath)) throw notInCache();
    let ref = null;
    try { ref = JSON.parse(fs.readFileSync(refPath, "utf8")); } catch { ref = null; }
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
      throw missingRequiredError(`cached model ${repo}@${commit}`, missingRequired, availableDtypesInFiles(listed), dtype);
    }
    const files = [...required, ...extraPresentFiles(listed, onnxRequired)];
    const missing = [];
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
    return {
      folderName, dir, files, dtype,
      multilingual: missing.length > 0 ? false : detectMultilingual(dir),
      local: false, repo, commit, missing,
    };
  }

  const endpointOrigin = new URL(endpoint).origin;
  const revRes = await safeFetchWithToken(
    `${endpoint}/api/models/${repo}/revision/${encodeURIComponent(revision)}`,
    { fetchFn, endpointOrigin, token, what: `Hugging Face revision for ${repo}@${revision}` },
  );
  if (!revRes.ok) {
    throw new Error(`Hugging Face model ${repo} revision ${revision}: HTTP ${revRes.status}`);
  }
  const revJson = await revRes.json();
  const commit = revJson?.sha;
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
  const missingRequired = required.filter((f) => !byPath.has(f));
  if (missingRequired.length > 0) {
    throw missingRequiredError(
      `model ${repo}@${commit}`, missingRequired, availableDtypesInFiles(entries.map((e) => e.path)), dtype,
    );
  }
  const listed = entries.map((e) => e.path);
  const files = [...required, ...extraPresentFiles(listed, onnxRequired)];
  const folderName = safeFolderName(`${owner}-${name}-${commit.slice(0, 8)}`);
  const selected = files.map((p) => {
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
      cacheRoot: cacheDir, cacheTarget, url, bytes: f.bytes, sha256: f.sha256 ?? undefined, gitBlobSha1: f.gitBlobSha1 ?? undefined,
      offline: false, fetchFn, endpointOrigin, token, label: `${folderName}/${f.path}`,
    });
  }
  const treePath = assertInside(cacheDir, path.join(dir, ".tree.json"));
  fs.writeFileSync(treePath, JSON.stringify({ repo, commit, revision, files: selected }, null, 2));
  const rp = assertInside(cacheDir, refFile(cacheDir, owner, name, revision));
  fs.mkdirSync(path.dirname(rp), { recursive: true });
  fs.writeFileSync(rp, JSON.stringify({ commit, folderName }, null, 2));
  return {
    folderName, dir, files: selected.map((f) => f.path), dtype,
    multilingual: detectMultilingual(dir), local: false, repo, commit, missing: [],
  };
}

/** Resolve and fetch one Whisper model. Returns missing files when offline instead of throwing them. */
export async function resolveAndPrepareWhisper(opts) {
  const {
    spec, dtype = "q8", manifest, modelsDir = null, cacheDir,
    offline = false, endpoint, token = null, fetchFn = globalThis.fetch,
    log = (line) => console.log(line),
  } = opts;
  validateDtype(dtype);
  if (isLocalSpec(spec)) return prepareLocalWhisper({ spec, dtype, log });
  const entry = manifest.models?.[spec];
  if (entry && dtype === entry.dtype) {
    return prepareManifestWhisper({
      spec, dtype, entry, manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn, log,
    });
  }
  const repoSrc = entry ? entry.repo : spec;
  return prepareRepoWhisper({
    spec: repoSrc, dtype, manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn, log,
  });
}

/** Resolve and fetch Silero VAD. Returns a missing list when offline instead of throwing. */
export async function resolveAndPrepareVad(opts) {
  const { manifest, modelsDir = null, localModelDir = null, cacheDir, offline = false, fetchFn = globalThis.fetch } = opts;
  const vad = manifest.vad;
  const relative = vad.file;
  const fileName = path.basename(relative);

  if (modelsDir) {
    const candidates = [path.join(modelsDir, relative), path.join(modelsDir, "assets", "models", relative)];
    const found = candidates.find((p) => fs.existsSync(p));
    if (!found) {
      throw new Error(
        `silero model not found under ${modelsDir}. Tried:\n${candidates.map((p) => `  ${p}`).join("\n")}`,
      );
    }
    if (!(await verifyFileHash(found, { bytes: vad.bytes, sha256: vad.sha256 }))) {
      throw new Error(`silero model file is damaged: ${found}`);
    }
    return { dir: path.dirname(found), file: fileName, missing: [] };
  }

  if (localModelDir) {
    const localCandidates = [
      path.join(localModelDir, relative),
      path.join(localModelDir, "..", relative),
    ];
    const found = localCandidates.find((p) => fs.existsSync(p));
    if (found) {
      if (!(await verifyFileHash(found, { bytes: vad.bytes, sha256: vad.sha256 }))) {
        throw new Error(`silero model file is damaged: ${found}`);
      }
      return { dir: path.dirname(found), file: fileName, missing: [] };
    }
  }

  const cacheTarget = path.join(cacheDir, relative);
  const res = await fetchToCache({
    cacheRoot: cacheDir, cacheTarget, url: vad.source, bytes: vad.bytes, sha256: vad.sha256, offline, fetchFn,
    endpointOrigin: null, token: null, label: relative, what: `Silero VAD file ${relative}`,
  });
  if (res.missing) {
    return { dir: path.dirname(cacheTarget), file: fileName, missing: [{ file: relative, url: vad.source }] };
  }
  return { dir: path.dirname(cacheTarget), file: fileName, missing: [] };
}
