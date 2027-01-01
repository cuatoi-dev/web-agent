// Model list, runtime resolution, own-model handling and list-models formatting.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  assertInside, fetchFromLinks, matchAnyCandidateHash,
  normalizeLinkCandidates, safeFolderName, sha256HexFile, walkFiles,
} from "./model-fetch.mjs";
import { findLocalListEntryDir } from "./model-index.mjs";

export const RUNTIMES = ["transformers", "tinyasr", "kokoro", "kitten", "pocket"];
export const KOKORO_KITTEN_NOTE =
  "Kokoro and Kitten also need the package kokoro-js, which contains eSpeak NG (GPL-3.0).";
const LANG_CODE_RE = /^[a-z]{2,3}$/;

function usageError(message) {
  const err = new Error(message);
  err.isUsageError = true;
  return err;
}

/** Find one manifest list entry by id. */
export function findManifestEntry(manifest, id) {
  const entries = Array.isArray(manifest?.entries) ? manifest.entries : [];
  return entries.find((e) => e && e.id === id) ?? null;
}

/** Parse a comma-separated list of model ids or specs. `"none"` returns `[]`. */
export function parseIdList(value, label) {
  if (value === undefined) return undefined;
  const trimmed = String(value).trim();
  if (trimmed === "none") return [];
  if (trimmed.length === 0) throw usageError(`--${label} requires a model id, a comma-separated list, or "none"`);
  const parts = trimmed.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) throw usageError(`--${label} requires a model id, a comma-separated list, or "none"`);
  return parts;
}

/** Parse and validate `--languages <a,b>` (2 or 3 lowercase letters each). */
export function parseLanguages(value) {
  if (value === undefined || String(value).trim().length === 0) {
    throw usageError("--languages is required for an own model (comma-separated 2- or 3-letter lowercase codes)");
  }
  const out = [];
  for (const raw of String(value).split(",")) {
    const code = raw.trim();
    if (!code) {
      throw usageError("--languages has an empty language code: use 2 or 3 lowercase letters separated by commas");
    }
    if (!LANG_CODE_RE.test(code)) {
      throw usageError(`invalid language code "${code}": use 2 or 3 lowercase letters (for example en, vi, zh)`);
    }
    if (!out.includes(code)) out.push(code);
  }
  if (out.length === 0) {
    throw usageError("--languages requires at least one 2- or 3-letter lowercase code");
  }
  return out;
}

/** True when `spec` looks like an `https://` or `http://` link. */
export function isUrlSpec(spec) {
  return /^https?:\/\//i.test(String(spec));
}

/** True when `spec` uses the `https://` scheme. */
export function isHttpsUrl(spec) {
  try {
    return new URL(String(spec)).protocol === "https:";
  } catch {
    return false;
  }
}

/** Short SHA-256 hash of a full URL string, used to isolate cache folders for own-model links. */
export function ownUrlCacheFolder(id, url) {
  const digest = createHash("sha256").update(String(url)).digest("hex").slice(0, 8);
  return safeFolderName(`${id}-url-${digest}`);
}

/** Strip known model extensions to build a safe id and folder name for an own model. */
export function deriveOwnId(spec) {
  const base = isUrlSpec(spec)
    ? path.posix.basename(new URL(spec).pathname)
    : path.basename(path.resolve(spec));
  const stripped = base.replace(/(\.tzf\.gz|\.onnx|\.tar\.gz|\.gz)$/i, "");
  return safeFolderName(stripped);
}

/** Keep only URL-safe characters in an own model file name, keeping its extension. */
export function safeFileName(raw) {
  const base = path.posix.basename(String(raw));
  const extMatch = /(\.tzf\.gz|\.tar\.gz|\.[A-Za-z0-9]+)$/i.exec(base);
  const ext = extMatch ? extMatch[1] : "";
  const stem = ext ? base.slice(0, -ext.length) : base;
  const safeStem = stem
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+/, "")
    .replace(/[.-]+$/, "")
    .slice(0, 96)
    .replace(/[.-]+$/, "");
  return `${safeStem || "model"}${ext}`;
}

/** Validate `--runtime <name>` against the 5 known runtimes. */
export function validateRuntime(runtime) {
  if (!runtime) {
    throw usageError(`--runtime is required for an own model. Available runtimes: ${RUNTIMES.join(", ")}`);
  }
  if (!RUNTIMES.includes(runtime)) {
    throw usageError(`unknown runtime "${runtime}". Available runtimes: ${RUNTIMES.join(", ")}`);
  }
  return runtime;
}

/** Resolve the TinyASR engine (`tinyasr.wasm`) from `--models` or cache/links. */
export async function resolveTinyAsrEngine({ manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn }) {
  const engine = manifest?.runtimes?.tinyasr?.engine;
  if (!engine) throw new Error("manifest is missing runtimes.tinyasr.engine");
  const rel = `runtimes/tinyasr/${engine.path}`;
  const candidates = normalizeLinkCandidates(engine, endpoint);

  if (modelsDir) {
    const found = [
      path.join(modelsDir, rel),
      path.join(modelsDir, "assets", rel),
    ].find((p) => fs.existsSync(p));
    if (!found) {
      throw new Error(`tinyasr engine not found under ${modelsDir} (expected ${rel})`);
    }
    const hit = await matchAnyCandidateHash(found, candidates);
    if (!hit) {
      throw new Error(`tinyasr engine file is damaged: ${found}`);
    }
    return { srcPath: found, rel, sha256: hit.sha256 ?? await sha256HexFile(found), missing: [] };
  }

  const cacheTarget = assertInside(cacheDir, path.join(cacheDir, rel));
  const res = await fetchFromLinks({
    cacheRoot: cacheDir, cacheTarget, fileSpec: engine, endpoint, token, offline, fetchFn,
    label: rel, what: `TinyASR engine ${engine.path}`,
  });
  if (res.missing) {
    return { srcPath: cacheTarget, rel, sha256: engine.sha256, missing: [{ file: res.file, url: res.url }] };
  }
  return { srcPath: res.path, rel, sha256: res.sha256, missing: [] };
}

/** Resolve one manifest list entry (`tinyasr`, `kitten`, `pocket`) from `--models` or cache/links. */
export async function resolveListEntry({ entry, modelsDir, cacheDir, offline, endpoint, token, fetchFn }) {
  const missing = [];
  const fileResults = [];
  const filesMap = {};

  if (modelsDir) {
    const found = findLocalListEntryDir(modelsDir, entry.id, entry.kind);
    for (const f of entry.files) {
      const target = assertInside(modelsDir, path.join(found.dir, f.path));
      if (!fs.existsSync(target)) {
        throw new Error(`manifest model "${entry.id}" is missing ${f.path} under ${found.dir}`);
      }
      const candidates = normalizeLinkCandidates(f, endpoint);
      const hit = await matchAnyCandidateHash(target, candidates);
      if (!hit) {
        throw new Error(`manifest model file is damaged: ${entry.id}/${f.path} under ${found.dir}`);
      }
      const sha256 = hit.sha256 ?? await sha256HexFile(target);
      fileResults.push({ role: f.role, path: f.path, srcPath: target, sha256 });
      filesMap[f.role] = { path: f.path, sha256 };
    }
    return {
      id: entry.id, kind: entry.kind, runtime: entry.runtime, folderName: found.folder,
      languages: entry.languages, fileResults, filesMap, missing: [], local: true,
    };
  }

  for (const f of entry.files) {
    const cacheTarget = assertInside(cacheDir, path.join(cacheDir, entry.id, f.path));
    const res = await fetchFromLinks({
      cacheRoot: cacheDir, cacheTarget, fileSpec: f, endpoint, token, offline, fetchFn,
      label: `${entry.id}/${f.path}`, what: `model file ${entry.id}/${f.path}`,
    });
    if (res.missing) {
      missing.push({ file: res.file, url: res.url });
      continue;
    }
    fileResults.push({ role: f.role, path: f.path, srcPath: res.path, sha256: res.sha256 });
    filesMap[f.role] = { path: f.path, sha256: res.sha256 };
  }
  return {
    id: entry.id, kind: entry.kind, runtime: entry.runtime, folderName: entry.id,
    languages: entry.languages, fileResults, filesMap, missing, local: false,
  };
}

function findSingleByExt(dir, existing, ext, label) {
  const hits = existing.filter((f) => f.toLowerCase().endsWith(ext)).sort();
  if (hits.length === 1) return hits[0];
  if (hits.length === 0) {
    throw new Error(`local ${label} model ${dir} is missing a *${ext} file`);
  }
  throw new Error(`local ${label} model ${dir} has multiple *${ext} files: ${hits.join(", ")}`);
}

async function resolveKittenTokenizerFallback({ folder, existing, manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn }) {
  const kittenEntry = findManifestEntry(manifest, "kitten-nano-en");
  const tokSpecs = (kittenEntry?.files ?? []).filter((f) => f.role === "tokenizer" || f.role === "tokenizerConfig");
  const results = [];
  const missing = [];
  for (const f of tokSpecs) {
    if (existing.includes(f.path)) {
      const p = path.join(folder, f.path);
      results.push({ role: f.role, path: f.path, srcPath: p, sha256: await sha256HexFile(p) });
      continue;
    }
    if (modelsDir) {
      const fallback = assertInside(modelsDir, path.join(modelsDir, "kitten-nano-en", f.path));
      if (!fs.existsSync(fallback)) {
        throw new Error(`local kitten model ${folder} is missing ${f.path} (also checked ${fallback})`);
      }
      const candidates = normalizeLinkCandidates(f, endpoint);
      const hit = await matchAnyCandidateHash(fallback, candidates);
      if (!hit) {
        throw new Error(`manifest model file is damaged: kitten-nano-en/${f.path} under ${path.dirname(fallback)}`);
      }
      results.push({ role: f.role, path: f.path, srcPath: fallback, sha256: hit.sha256 ?? await sha256HexFile(fallback) });
      continue;
    }
    const cacheTarget = assertInside(cacheDir, path.join(cacheDir, "kitten-nano-en", f.path));
    const res = await fetchFromLinks({
      cacheRoot: cacheDir, cacheTarget, fileSpec: f, endpoint, token, offline, fetchFn,
      label: `kitten-nano-en/${f.path}`, what: `Kitten tokenizer file ${f.path}`,
    });
    if (res.missing) missing.push({ file: res.file, url: res.url });
    else results.push({ role: f.role, path: f.path, srcPath: res.path, sha256: res.sha256 });
  }
  return { results, missing };
}

/** Resolve one own model for `tinyasr`, `kitten`, or `pocket`. */
export async function resolveOwnModel({
  spec, kind, runtime, languages, manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn, log,
}) {
  validateRuntime(runtime);
  const id = deriveOwnId(spec);
  if (isUrlSpec(spec)) {
    if (!isHttpsUrl(spec)) {
      throw usageError(`only https:// links are supported: ${spec}`);
    }
    if (runtime !== "tinyasr") {
      throw new Error(`a link is supported for tinyasr only; runtime "${runtime}" needs a local folder`);
    }
    const parsedUrl = new URL(spec);
    if (!parsedUrl.pathname.toLowerCase().endsWith(".tzf.gz")) {
      throw new Error(`tinyasr link must point to a .tzf.gz file: ${spec}`);
    }
    const fileName = safeFileName(path.posix.basename(parsedUrl.pathname));
    const cacheFolder = ownUrlCacheFolder(id, spec);
    const cacheTarget = assertInside(cacheDir, path.join(cacheDir, cacheFolder, fileName));
    const res = await fetchFromLinks({
      cacheRoot: cacheDir, cacheTarget, fileSpec: { path: fileName, links: [spec] },
      endpoint, token, offline, fetchFn, label: `${cacheFolder}/${fileName}`, what: `own tinyasr model ${fileName}`,
    });
    if (res.missing) {
      return {
        id, kind, runtime, folderName: id, languages, fileResults: [], filesMap: {},
        missing: [{ file: res.file, url: res.url }], local: false,
      };
    }
    log("local model, hashes not checked");
    return {
      id, kind, runtime, folderName: id, languages,
      fileResults: [{ role: "model", path: fileName, srcPath: res.path, sha256: res.sha256 }],
      filesMap: { model: { path: fileName, sha256: res.sha256 } },
      missing: [], local: false,
    };
  }

  const resolvedPath = path.resolve(spec);
  if (runtime === "tinyasr") {
    if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
      throw new Error(`local tinyasr model file not found: ${resolvedPath}`);
    }
    if (!resolvedPath.toLowerCase().endsWith(".tzf.gz")) {
      throw new Error(`local tinyasr model must be a .tzf.gz file: ${resolvedPath}`);
    }
    log("local model, hashes not checked");
    const fileName = safeFileName(path.basename(resolvedPath));
    const sha256 = await sha256HexFile(resolvedPath);
    return {
      id, kind, runtime, folderName: id, languages,
      fileResults: [{ role: "model", path: fileName, srcPath: resolvedPath, sha256 }],
      filesMap: { model: { path: fileName, sha256 } },
      missing: [], local: true,
    };
  }

  if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isDirectory()) {
    throw new Error(`local ${runtime} model folder not found: ${resolvedPath}`);
  }
  const existing = walkFiles(resolvedPath);
  if (runtime === "kitten") {
    const modelFile = findSingleByExt(resolvedPath, existing, ".onnx", "kitten");
    const voicesFile = findSingleByExt(resolvedPath, existing, ".npz", "kitten");
    const tok = await resolveKittenTokenizerFallback({
      folder: resolvedPath, existing, manifest, modelsDir, cacheDir, offline, endpoint, token, fetchFn,
    });
    log("local model, hashes not checked");
    const modelSha = await sha256HexFile(path.join(resolvedPath, modelFile));
    const voicesSha = await sha256HexFile(path.join(resolvedPath, voicesFile));
    const fileResults = [
      { role: "model", path: safeFileName(modelFile), srcPath: path.join(resolvedPath, modelFile), sha256: modelSha },
      { role: "voices", path: safeFileName(voicesFile), srcPath: path.join(resolvedPath, voicesFile), sha256: voicesSha },
      ...tok.results,
    ];
    const filesMap = {};
    for (const fr of fileResults) filesMap[fr.role] = { path: fr.path, sha256: fr.sha256 };
    return { id, kind, runtime, folderName: id, languages, fileResults, filesMap, missing: tok.missing, local: true };
  }

  // pocket
  const modelFile = findSingleByExt(resolvedPath, existing, ".onnx", "pocket");
  const g2pFile = existing.includes("g2p.js") ? "g2p.js" : existing.find((f) => path.posix.basename(f) === "g2p.js");
  if (!g2pFile) {
    throw new Error(`local pocket model ${resolvedPath} is missing required file g2p.js`);
  }
  const lexiconFile = existing.includes("en_lexicon.js")
    ? "en_lexicon.js"
    : existing.find((f) => path.posix.basename(f) === "en_lexicon.js");
  const normalizeFile = existing.includes("normalize.js")
    ? "normalize.js"
    : existing.find((f) => path.posix.basename(f) === "normalize.js");
  log("local model, hashes not checked");
  const fileResults = [];
  for (const [role, rel] of [
    ["model", modelFile],
    ["g2p", g2pFile],
    ...(lexiconFile ? [["lexicon", lexiconFile]] : []),
    ...(normalizeFile ? [["normalize", normalizeFile]] : []),
  ]) {
    const srcPath = path.join(resolvedPath, rel);
    fileResults.push({ role, path: safeFileName(rel), srcPath, sha256: await sha256HexFile(srcPath) });
  }
  const filesMap = {};
  for (const fr of fileResults) filesMap[fr.role] = { path: fr.path, sha256: fr.sha256 };
  return { id, kind, runtime, folderName: id, languages, fileResults, filesMap, missing: [], local: true };
}

function entryTotalBytes(manifest, entry) {
  if (Array.isArray(entry.files)) {
    return entry.files.reduce((sum, f) => sum + (f.bytes ?? 0), 0);
  }
  if (typeof entry.ref === "string") {
    const dot = entry.ref.indexOf(".");
    const section = entry.ref.slice(0, dot);
    const key = entry.ref.slice(dot + 1);
    const target = manifest?.[section]?.[key];
    const files = Array.isArray(target?.files) ? target.files : [];
    return files.reduce((sum, f) => sum + (f.bytes ?? 0), 0);
  }
  return 0;
}

/** Build the structured rows for `list-models [--json]`. */
export function listModelsData(manifest) {
  const entries = Array.isArray(manifest?.entries) ? manifest.entries : [];
  return entries.map((e) => {
    const row = {
      id: e.id,
      kind: e.kind,
      runtime: e.runtime,
      languages: e.languages,
      bytes: entryTotalBytes(manifest, e),
      licence: e.licence ?? "",
    };
    if (e.name) row.name = e.name;
    if (e.notes) row.notes = e.notes;
    return row;
  });
}

function formatMb(bytes) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1_000))} KB`;
}

/** Render `list-models` as a plain table with the GPL note underneath. */
export function formatModelsTable(rows) {
  const header = ["id", "kind", "runtime", "languages", "size", "licence"];
  const body = rows.map((r) => [
    r.id, r.kind, r.runtime, r.languages.join(","), formatMb(r.bytes), r.licence,
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const fmt = (cols) => cols.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  const lines = [fmt(header), ...body.map(fmt)];
  if (rows.some((r) => r.notes)) lines.push("", KOKORO_KITTEN_NOTE);
  return lines.join("\n");
}
