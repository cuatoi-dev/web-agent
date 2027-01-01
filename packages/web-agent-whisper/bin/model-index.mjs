import fs from "node:fs";
import path from "node:path";
import { assertInside, isSafeSubpath, isValidFolderName, parseRepoSpec } from "./model-fetch.mjs";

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
        if (Array.isArray(raw.stt)) out.stt = raw.stt;
        if (Array.isArray(raw.tts)) out.tts = raw.tts;
        if (raw.runtimes && typeof raw.runtimes === "object") out.runtimes = raw.runtimes;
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


/** Write the full extended `index.json` for `download-models`. */
export function writeListIndex(dir, { whisperEntries, vad, kokoroEntry, stt, tts, runtimes }) {
  const indexTarget = assertInside(dir, path.join(dir, "index.json"));
  const idx = readOrInitIndex(dir);
  for (const w of whisperEntries) {
    if (!isValidFolderName(w.entry.folder)) {
      throw new Error(`invalid folder name ${JSON.stringify(w.entry.folder)} for index.json`);
    }
    idx.models[w.spec] = w.entry;
    if (w.entry.repo && w.entry.repo !== w.spec) idx.models[w.entry.repo] = w.entry;
    if (w.entry.repo && w.entry.commit) {
      const pinned = `${w.entry.repo}@${w.entry.commit}`;
      if (pinned !== w.spec) idx.models[pinned] = w.entry;
    }
  }
  if (vad) idx.vad = vad;
  else delete idx.vad;
  if (kokoroEntry) {
    if (!isValidFolderName(kokoroEntry.folder)) {
      throw new Error(`invalid folder name ${JSON.stringify(kokoroEntry.folder)} for index.json`);
    }
    idx.kokoro = kokoroEntry;
  }
  idx.stt = stt;
  idx.tts = tts;
  if (runtimes && Object.keys(runtimes).length > 0) idx.runtimes = runtimes;
  else delete idx.runtimes;
  fs.mkdirSync(path.dirname(indexTarget), { recursive: true });
  fs.writeFileSync(indexTarget, `${JSON.stringify(idx, null, 2)}\n`);
}

/** Find a list model folder (`tinyasr`, `kitten`, `pocket`) under `--models <dir>`. */
export function findLocalListEntryDir(modelsDir, id, kind) {
  const tried = [];
  const indexPath = path.join(modelsDir, "index.json");
  tried.push(`${indexPath} (${kind} entry "${id}")`);
  if (fs.existsSync(indexPath)) {
    let idx = null;
    try { idx = JSON.parse(fs.readFileSync(indexPath, "utf8")); } catch { /* fall through */ }
    const list = Array.isArray(idx?.[kind]) ? idx[kind] : [];
    const entry = list.find((e) => e && e.id === id);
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
  for (const c of [path.join(modelsDir, id), path.join(modelsDir, "assets", "models", id)]) {
    tried.push(c);
    if (fs.existsSync(c) && fs.statSync(c).isDirectory()) {
      return { dir: c, folder: path.basename(c), entry: null, fromIndex: false };
    }
  }
  throw new Error(
    `local model "${id}" not found under ${modelsDir}. Tried:\n${tried.map((p) => `  ${p}`).join("\n")}`,
  );
}

const KOKORO_MODELS_HINT = "Add the Kokoro files, or pass --no-kokoro.";

function withKokoroModelsHint(message) {
  return `${message} ${KOKORO_MODELS_HINT}`;
}
export function findLocalKokoroDir(modelsDir, spec, manifest) {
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
