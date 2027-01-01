// Speech model resolution, cache and download helpers for web-agent-whisper.
// Node.js standard library only. Never run from an install script.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const SUPPORTED_DTYPES = ["fp32", "fp16", "q8", "int8", "uint8", "q4", "q4f16"];
export const REQUIRED_CONFIG_FILES = [
  "config.json",
  "generation_config.json",
  "preprocessor_config.json",
  "tokenizer.json",
  "tokenizer_config.json",
];
export const OPTIONAL_TOKENIZER_FILES = [
  "vocab.json",
  "merges.txt",
  "added_tokens.json",
  "normalizer.json",
  "special_tokens_map.json",
];
export const KOKORO_CONFIG_FILES = [
  "config.json",
  "tokenizer.json",
  "tokenizer_config.json",
];
export const KOKORO_VOICE_RE = /^(af|am|bf|bm)_[a-z]+$/;

/** Map a dtype name to the file-name suffix ONNX exports use. */
export function dtypeSuffix(dtype) {
  if (dtype === "fp32") return "";
  if (dtype === "q8") return "_quantized";
  return "_" + dtype;
}

/** Throw when `dtype` is not one of the supported values. */
export function validateDtype(dtype) {
  if (!SUPPORTED_DTYPES.includes(dtype)) {
    throw new Error(`unknown model type "${dtype}": available types: ${SUPPORTED_DTYPES.join(", ")}`);
  }
}

/** True when `spec` names a local folder. */
export function isLocalSpec(spec) {
  return spec.startsWith("/") || spec.startsWith("./") || spec.startsWith("../") || /^[A-Za-z]:[\\/]/.test(spec);
}

const REPO_PART = /^[A-Za-z0-9._-]+$/;

function isValidRepoPart(part) {
  return typeof part === "string" && REPO_PART.test(part) && part !== "." && part !== "..";
}

/** Parse `<owner>/<name>[@<ref>]`. Throws a message naming the manifest models and the syntax. */
export function parseRepoSpec(spec, manifest) {
  const m = /^([^/@]+)\/([^/@]+)(?:@(.+))?$/.exec(spec);
  if (!m || !isValidRepoPart(m[1]) || !isValidRepoPart(m[2])) {
    const names = manifest ? Object.keys(manifest.models ?? {}).join(", ") : "";
    const available = names ? `Available model names: ${names}. ` : "";
    throw new Error(
      `unknown model "${spec}". ${available}Use <owner>/<name> or <owner>/<name>@<ref>, or a local folder.`,
    );
  }
  const owner = m[1];
  const name = m[2];
  return { owner, name, repo: `${owner}/${name}`, revision: m[3] ?? "main" };
}

/** Default cache folder. */
export function defaultCacheDir(env = process.env) {
  return env.WEB_AGENT_CACHE_DIR || path.join(os.homedir(), ".cache", "web-agent", "models");
}

/** Offline from the option or either environment variable. */
export function isOffline(optOffline, env = process.env) {
  return Boolean(optOffline || env.WEB_AGENT_OFFLINE === "1" || env.HF_HUB_OFFLINE === "1");
}

/** Hugging Face endpoint with no trailing slash. */
export function hfEndpoint(env = process.env) {
  return (env.HF_ENDPOINT || "https://huggingface.co").replace(/\/+$/, "");
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function errorCode(err) {
  const seen = new Set();
  const queue = [err];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
    seen.add(cur);
    if (typeof cur.code === "string" && cur.code.length > 0) return cur.code;
    if (cur.cause) queue.push(cur.cause);
    if (Array.isArray(cur.errors)) queue.push(...cur.errors);
  }
  return null;
}

function displayUrl(raw) {
  try {
    const u = new URL(String(raw));
    u.username = "";
    u.password = "";
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return String(raw)
      .replace(/[?#].*$/, "")
      .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]*@/gi, "$1***:***@");
  }
}

function redactText(text, token) {
  let out = String(text);
  if (token) out = out.split(String(token)).join("***");
  return out.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]*@/gi, "$1***:***@");
}

function errorDetail(err) {
  const seen = new Set();
  const queue = [err];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
    seen.add(cur);
    if (typeof cur.message === "string" && cur.message.length > 0 && cur.message !== "fetch failed") {
      return cur.message;
    }
    if (cur.cause) queue.push(cur.cause);
    if (Array.isArray(cur.errors)) queue.push(...cur.errors);
  }
  return err instanceof Error ? err.message : String(err);
}

function networkFailure(what, url, err, token) {
  const code = errorCode(err);
  const safeUrl = redactText(displayUrl(url), token);
  const detail = code ?? redactText(errorDetail(err), token);
  const error = new Error(
    `failed to fetch ${redactText(what, token)} from ${safeUrl}: ${detail}. Use --models <dir> with a folder made by download-models on a machine that has access.`,
  );
  error.isNetworkFailure = true;
  return error;
}

/** fetch() that follows redirects by hand and sends Authorization only to the endpoint origin. */
export async function safeFetchWithToken(url, opts) {
  const { fetchFn = globalThis.fetch, endpointOrigin = null, token, maxRedirects = 10, what = "resource" } = opts ?? {};
  let current = String(url);
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const headers = {};
    if (token && endpointOrigin && new URL(current).origin === endpointOrigin) {
      headers.Authorization = `Bearer ${token}`;
    }
    let res;
    try {
      res = await fetchFn(current, { redirect: "manual", headers });
    } catch (e) {
      throw networkFailure(what, current, e, token);
    }
    if (!REDIRECT_STATUSES.has(res.status)) return res;
    const location = res.headers?.get?.("location");
    if (!location) return res;
    if (hop === maxRedirects) {
      throw new Error(`too many redirects while fetching ${redactText(displayUrl(url), token)}`);
    }
    current = new URL(location, current).toString();
  }
  throw new Error(`too many redirects while fetching ${redactText(displayUrl(url), token)}`);
}

function streamHash(filePath, hash, prefix) {
  if (prefix) hash.update(prefix);
  return new Promise((resolve, reject) => {
    const s = fs.createReadStream(filePath);
    s.on("data", (chunk) => hash.update(chunk));
    s.on("error", reject);
    s.on("end", () => resolve(hash.digest("hex")));
  });
}

/** True when `filePath` exists with the expected size and hash. */
export async function verifyFileHash(filePath, { bytes, sha256, gitBlobSha1 }) {
  if (!fs.existsSync(filePath)) return false;
  const st = fs.statSync(filePath);
  if (!st.isFile() || st.size !== bytes) return false;
  if (sha256) {
    const got = await streamHash(filePath, createHash("sha256"));
    return got === String(sha256).toLowerCase();
  }
  if (gitBlobSha1) {
    const got = await streamHash(filePath, createHash("sha1"), Buffer.from(`blob ${bytes}\0`));
    return got === String(gitBlobSha1).toLowerCase();
  }
  return true;
}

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

/** Throw, naming WEB_AGENT_CACHE_DIR, when the cache folder cannot be written. */
export function ensureCacheWritable(cacheDir) {
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const probe = path.join(cacheDir, `.write-probe-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, "");
    fs.unlinkSync(probe);
  } catch (e) {
    throw new Error(
      `cannot write to the cache folder ${cacheDir}: set WEB_AGENT_CACHE_DIR to a writable folder (${e instanceof Error ? e.message : String(e)})`,
    );
  }
}

/** Recursively list files under `dir` as posix-style relative paths. */
export function walkFiles(dir, rel = "") {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkFiles(dir, child));
    else if (e.isFile()) out.push(child);
  }
  return out;
}

/** Sum of file sizes under `dir`. */
export function dirSizeBytes(dir) {
  let total = 0;
  for (const rel of walkFiles(dir)) {
    try { total += fs.statSync(path.join(dir, rel)).size; } catch { /* ignore */ }
  }
  return total;
}

function isSafeSubpath(rel) {
  if (typeof rel !== "string" || rel.length === 0) return false;
  if (rel.includes("\\") || rel.includes("\0")) return false;
  if (rel.startsWith("/") || /^[A-Za-z]:/.test(rel)) return false;
  return rel.split("/").every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

/** Accept a folder name only when it is a single, safe path segment. */
export function isValidFolderName(value) {
  return typeof value === "string"
    && value.length > 0
    && value !== "silero-vad"
    && value === safeFolderName(value);
}

/** A Hugging Face commit is 40 hex characters. */
export function isValidCommit(value) {
  return typeof value === "string" && /^[0-9a-f]{40}$/i.test(value);
}

/** Resolve a write target and stop when it is not strictly inside root. */
export function assertInside(root, target) {
  const rootResolved = path.resolve(root);
  const targetResolved = path.resolve(target);
  if (!targetResolved.startsWith(rootResolved + path.sep)) {
    throw new Error(`refusing to write outside ${rootResolved}: ${targetResolved}`);
  }
  return targetResolved;
}

/**
 * Return the cached file, downloading it when needed.
 * Missing files in offline mode come back as `{ missing: true }` so the caller
 * can list every one of them before throwing.
 */
export async function fetchToCache(opts) {
  const {
    cacheRoot, cacheTarget, url, bytes, sha256, gitBlobSha1, offline,
    fetchFn = globalThis.fetch, endpointOrigin = null, token, label = cacheTarget,
    what = `model file ${label}`,
  } = opts;
  if (!cacheRoot) throw new Error("fetchToCache needs cacheRoot");
  assertInside(cacheRoot, cacheTarget);
  const safeUrl = redactText(displayUrl(url), token);
  const expected = { bytes, sha256, gitBlobSha1 };
  if (fs.existsSync(cacheTarget)) {
    if (await verifyFileHash(cacheTarget, expected)) {
      return { path: cacheTarget, downloaded: false };
    }
    if (offline) {
      throw new Error(`cached file is damaged: ${label} (${cacheTarget})`);
    }
  } else if (offline) {
    return { missing: true, url, dest: cacheTarget };
  }

  const parent = path.dirname(cacheTarget);
  ensureCacheWritable(parent);
  const part = `${cacheTarget}.part`;
  try {
    const res = await safeFetchWithToken(url, { fetchFn, endpointOrigin, token, what });
    if (res.status !== 200 || !res.body) {
      throw new Error(`HTTP ${res.status} for ${label} from ${safeUrl}`);
    }
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part));
    const st = fs.statSync(part);
    if (st.size !== bytes) {
      throw new Error(`wrong size for ${label} from ${safeUrl}: got ${st.size}, expected ${bytes}`);
    }
    if (!(await verifyFileHash(part, expected))) {
      throw new Error(`wrong hash for ${label} from ${safeUrl}`);
    }
    fs.renameSync(part, cacheTarget);
    return { path: cacheTarget, downloaded: true };
  } catch (e) {
    try { if (fs.existsSync(part)) fs.unlinkSync(part); } catch { /* ignore */ }
    if (e && e.isNetworkFailure) throw e;
    const message = e instanceof Error ? e.message : String(e);
    if (message.includes(label) && message.includes(safeUrl)) throw e;
    throw new Error(`${redactText(label, token)}: ${redactText(message, token)} (${safeUrl})`);
  }
}

/** Read or start `<dir>/index.json`. */
export function readOrInitIndex(dir) {
  const file = path.join(dir, "index.json");
  if (fs.existsSync(file)) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (raw && typeof raw === "object") {
        const out = {
          version: 1,
          models: raw.models && typeof raw.models === "object" ? raw.models : {},
          vad: raw.vad ?? { file: "silero-vad/silero_vad_v5.onnx" },
        };
        if (raw.kokoro && typeof raw.kokoro === "object") out.kokoro = raw.kokoro;
        return out;
      }
    } catch { /* start fresh on invalid JSON */ }
  }
  return { version: 1, models: {}, vad: { file: "silero-vad/silero_vad_v5.onnx" } };
}

/** Find a prepared model folder under `--models <dir>`. */
export function findLocalModelDir(modelsDir, spec, manifest) {
  const tried = [];
  const indexPath = path.join(modelsDir, "index.json");
  tried.push(`${indexPath} (entry for "${spec}")`);
  if (fs.existsSync(indexPath)) {
    let idx = null;
    try {
      idx = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    } catch { /* fall through to folder names */ }
    const entry = idx?.models?.[spec];
    if (entry && Object.prototype.hasOwnProperty.call(entry, "folder")) {
      if (!isValidFolderName(entry.folder)) {
        throw new Error(`invalid folder name ${JSON.stringify(entry.folder)} in ${indexPath}`);
      }
      const p = assertInside(modelsDir, path.join(modelsDir, entry.folder));
      tried.push(p);
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        return { dir: p, folder: entry.folder, entry, fromIndex: true };
      }
    }
  }
  let base;
  if (manifest?.models?.[spec]) base = spec;
  else base = parseRepoSpec(spec, manifest).name;
  for (const c of [path.join(modelsDir, base), path.join(modelsDir, "assets", "models", base)]) {
    tried.push(c);
    if (fs.existsSync(c) && fs.statSync(c).isDirectory()) {
      return { dir: c, folder: path.basename(c), entry: null, fromIndex: false };
    }
  }
  throw new Error(
    `local model "${spec}" not found under ${modelsDir}. Tried:\n${tried.map((p) => `  ${p}`).join("\n")}`,
  );
}

/** Merge one model entry (and optional Kokoro entry) into `<dir>/index.json`. */
export function writeIndex(dir, spec, entry, kokoroEntry = undefined) {
  if (entry.folder !== undefined && !isValidFolderName(entry.folder)) {
    throw new Error(`invalid folder name ${JSON.stringify(entry.folder)} for index.json`);
  }
  if (kokoroEntry && kokoroEntry.folder !== undefined && !isValidFolderName(kokoroEntry.folder)) {
    throw new Error(`invalid folder name ${JSON.stringify(kokoroEntry.folder)} for index.json`);
  }
  const indexTarget = assertInside(dir, path.join(dir, "index.json"));
  const idx = readOrInitIndex(dir);
  idx.models[spec] = entry;
  if (entry.repo && entry.repo !== spec) idx.models[entry.repo] = entry;
  if (entry.repo && entry.commit) {
    const pinned = `${entry.repo}@${entry.commit}`;
    if (pinned !== spec) idx.models[pinned] = entry;
  }
  idx.vad = { file: "silero-vad/silero_vad_v5.onnx" };
  if (kokoroEntry) idx.kokoro = kokoroEntry;
  fs.mkdirSync(path.dirname(indexTarget), { recursive: true });
  fs.writeFileSync(indexTarget, `${JSON.stringify(idx, null, 2)}\n`);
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

function externalDataFiles(existing, onnxPaths) {
  const out = [];
  for (const onnx of onnxPaths) {
    for (const f of existing) {
      if (f === `${onnx}_data` || f.startsWith(`${onnx}_data_`) || f === `${onnx}.data`) {
        if (!out.includes(f)) out.push(f);
      }
    }
  }
  return out;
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

/** Folder name that Transformers.js accepts as a local model id (no "--", no "..", 96 chars at most). */
export function safeFolderName(raw) {
  const cleaned = raw
    .replace(/[^\w.-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+/, "");
  const trimmed = cleaned.slice(0, 96).replace(/[.-]+$/, "");
  return trimmed || "model";
}

function bucketMissing(missing) {
  return missing.map((m) => `${m.file} — ${m.url}`).join("\n");
}

/** Human-readable list of missing files, used in the combined error message. */
export function formatMissing(missing) {
  return bucketMissing(missing);
}

async function sha256HexFile(filePath) {
  return streamHash(filePath, createHash("sha256"));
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

function manifestFileUrl(f, entry, endpoint) {
  if (f.source) return { url: f.source, isHf: false };
  const repo = f.repo ?? entry.repo;
  const commit = f.commit ?? entry.commit;
  return { url: `${endpoint}/${repo}/resolve/${commit}/${f.path}`, isHf: true };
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

function refFile(cacheDir, owner, name, revision) {
  return path.join(cacheDir, ".refs", `${owner}--${name}--${encodeURIComponent(revision)}.json`);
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

function findLocalKokoroDir(modelsDir, spec, manifest) {
  const tried = [];
  const indexPath = path.join(modelsDir, "index.json");
  tried.push(`${indexPath} (kokoro entry for "${spec}")`);
  if (fs.existsSync(indexPath)) {
    let idx = null;
    try {
      idx = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    } catch { /* fall through to folder names */ }
    const entry = idx?.kokoro;
    if (entry && typeof entry === "object" && Object.prototype.hasOwnProperty.call(entry, "folder")) {
      if (!isValidFolderName(entry.folder)) {
        throw new Error(`invalid folder name ${JSON.stringify(entry.folder)} in ${indexPath}`);
      }
      if (entry.file !== undefined && !isSafeSubpath(entry.file)) {
        throw new Error(`invalid file path ${JSON.stringify(entry.file)} in ${indexPath}`);
      }
      const matchesSpec = entry.spec === spec
        || entry.folder === spec
        || (entry.repo && entry.repo === spec)
        || (entry.repo && entry.commit && `${entry.repo}@${entry.commit}` === spec);
      if (matchesSpec) {
        const p = assertInside(modelsDir, path.join(modelsDir, entry.folder));
        tried.push(p);
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
          return { dir: p, folder: entry.folder, entry, fromIndex: true };
        }
      }
    }
  }
  let base;
  if (manifest?.kokoro?.[spec]) base = spec;
  else base = parseRepoSpec(spec, { models: manifest?.kokoro ?? {} }).name;
  for (const c of [path.join(modelsDir, base), path.join(modelsDir, "assets", "models", base)]) {
    tried.push(c);
    if (fs.existsSync(c) && fs.statSync(c).isDirectory()) {
      return { dir: c, folder: path.basename(c), entry: null, fromIndex: false };
    }
  }
  throw new Error(withKokoroModelsHint(
    `local Kokoro model "${spec}" not found under ${modelsDir}. Tried:\n${tried.map((p) => `  ${p}`).join("\n")}.`,
  ));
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
