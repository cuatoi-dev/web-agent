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

export function isSafeSubpath(rel) {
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


export function externalDataFiles(existing, onnxPaths) {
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

export async function sha256HexFile(filePath) {
  return streamHash(filePath, createHash("sha256"));
}

export function manifestFileUrl(f, entry, endpoint) {
  if (f.source) return { url: f.source, isHf: false };
  const repo = f.repo ?? entry.repo;
  const commit = f.commit ?? entry.commit;
  return { url: `${endpoint}/${repo}/resolve/${commit}/${f.path}`, isHf: true };
}

export function refFile(cacheDir, owner, name, revision) {
  return path.join(cacheDir, ".refs", `${owner}--${name}--${encodeURIComponent(revision)}.json`);
}

/** Rewrite a Hugging Face URL to `endpoint` when its origin is huggingface.co. */
export function resolveLinkUrl(rawUrl, endpoint) {
  const endpointUrl = new URL(endpoint);
  const parsed = new URL(String(rawUrl));
  if (parsed.origin === "https://huggingface.co") {
    const rewritten = new URL(parsed.pathname + parsed.search + parsed.hash, endpointUrl.origin);
    return { url: rewritten.toString(), isHf: true };
  }
  return { url: parsed.toString(), isHf: parsed.origin === endpointUrl.origin };
}

/** Normalize a link entry (string or `{ url, bytes, sha256 }`) and return every valid (bytes, sha256) pair. */
export function normalizeLinkCandidates(fileSpec, endpoint) {
  const rawLinks = Array.isArray(fileSpec.links) && fileSpec.links.length > 0
    ? fileSpec.links
    : (fileSpec.source ? [fileSpec.source] : []);
  return rawLinks.map((link) => {
    const isObj = link && typeof link === "object";
    const rawUrl = isObj ? link.url : String(link);
    const bytes = isObj && link.bytes !== undefined ? link.bytes : fileSpec.bytes;
    const sha256 = isObj && link.sha256 !== undefined ? link.sha256 : fileSpec.sha256;
    const { url, isHf } = resolveLinkUrl(rawUrl, endpoint);
    return { url, isHf, bytes, sha256 };
  });
}

/** Return the matching `{ bytes, sha256 }` candidate when `filePath` matches ANY allowed link variant. */
export async function matchAnyCandidateHash(filePath, candidates) {
  for (const c of candidates) {
    if (c.bytes === undefined && c.sha256 === undefined) return c;
    if (await verifyFileHash(filePath, { bytes: c.bytes, sha256: c.sha256 })) return c;
  }
  return null;
}

/** Fetch a file into the cache, trying each link in order. */
export async function fetchFromLinks(opts) {
  const {
    cacheRoot, cacheTarget, fileSpec, endpoint, token = null, offline = false,
    fetchFn = globalThis.fetch, label = cacheTarget, what = `model file ${label}`,
  } = opts;
  assertInside(cacheRoot, cacheTarget);
  const candidates = normalizeLinkCandidates(fileSpec, endpoint);
  if (candidates.length === 0) {
    throw new Error(`no download links configured for ${label}`);
  }
  if (fs.existsSync(cacheTarget)) {
    const hit = await matchAnyCandidateHash(cacheTarget, candidates);
    if (hit) {
      const hash = hit.sha256 ?? await sha256HexFile(cacheTarget);
      return { path: cacheTarget, sha256: hash, downloaded: false };
    }
    if (offline) {
      throw new Error(`cached file is damaged: ${label} (${cacheTarget})`);
    }
  } else if (offline) {
    return { missing: true, file: label, url: candidates[0].url };
  }

  const endpointOrigin = new URL(endpoint).origin;
  ensureCacheWritable(path.dirname(cacheTarget));
  const part = `${cacheTarget}.part`;
  const failures = [];
  for (const c of candidates) {
    const host = new URL(c.url).host;
    const safeUrl = redactText(displayUrl(c.url), token);
    try {
      const res = await safeFetchWithToken(c.url, {
        fetchFn,
        endpointOrigin: c.isHf ? endpointOrigin : null,
        token: c.isHf ? token : null,
        what,
      });
      if (res.status !== 200 || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part));
      const st = fs.statSync(part);
      if (c.bytes !== undefined && st.size !== c.bytes) {
        throw new Error(`wrong size: got ${st.size}, expected ${c.bytes}`);
      }
      if (c.sha256 !== undefined && !(await verifyFileHash(part, { bytes: st.size, sha256: c.sha256 }))) {
        throw new Error("wrong hash");
      }
      const hash = c.sha256 ?? await sha256HexFile(part);
      fs.renameSync(part, cacheTarget);
      return { path: cacheTarget, sha256: hash, downloaded: true };
    } catch (e) {
      try { if (fs.existsSync(part)) fs.unlinkSync(part); } catch { /* ignore */ }
      const detail = redactText(errorDetail(e), token);
      failures.push(`${host} (${safeUrl}): ${detail}`);
    }
  }
  throw new Error(
    `failed to fetch ${redactText(label, token)} from all ${candidates.length} sources:\n${failures.map((f) => `  ${f}`).join("\n")}`,
  );
}
