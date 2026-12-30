#!/usr/bin/env node
// Manual tool to download or import Whisper model assets verified by sha256.
// Never run from an install or postinstall hook (installs must work offline).
import { createHash } from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = path.join(PKG_ROOT, "manifest.json");
const MODELS_DIR = path.join(PKG_ROOT, "assets", "models");
const USAGE = "usage: node bin/prepare.mjs [--from <dir>] [--check] [--model <id>]";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv) {
  let fromDir = null;
  let check = false;
  let modelId = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") {
      check = true;
    } else if (arg === "--from") {
      fromDir = argv[i + 1] ?? fail(USAGE);
      i += 1;
    } else if (arg === "--model") {
      modelId = argv[i + 1] ?? fail(USAGE);
      i += 1;
    } else {
      fail(USAGE);
    }
  }
  if (check && fromDir !== null) fail(USAGE);
  return { fromDir, check, modelId };
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

async function verifyFile(filePath, entry) {
  const size = statSync(filePath).size;
  if (size !== entry.bytes) {
    throw new Error(`${entry.dest}: size ${size} != ${entry.bytes}`);
  }
  const got = await sha256File(filePath);
  if (got !== entry.sha256) {
    throw new Error(`${entry.dest}: sha256 ${got} != ${entry.sha256}`);
  }
}

async function downloadToFile(url, destLabel, partPath) {
  const res = await fetch(url, { redirect: "follow" });
  if (res.status !== 200 || !res.body) {
    throw new Error(`${destLabel}: HTTP ${res.status} from ${url}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(partPath));
}

function selectEntries(manifest, modelId) {
  const names = modelId ? [modelId] : Object.keys(manifest.models);
  const entries = [];
  for (const name of names) {
    const model = manifest.models[name];
    if (!model || !Array.isArray(model.files)) {
      fail(`unknown model "${name}" in manifest.json`);
    }
    entries.push(...model.files);
  }
  return entries;
}

async function main() {
  const { fromDir, check, modelId } = parseArgs(process.argv.slice(2));
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  const entries = selectEntries(manifest, modelId);

  for (const entry of entries) {
    const target = path.join(MODELS_DIR, entry.dest);
    if (check) {
      if (!existsSync(target)) fail(`${entry.dest} missing — run prepare first`);
      await verifyFile(target, entry);
      continue;
    }

    mkdirSync(path.dirname(target), { recursive: true });
    const partPath = `${target}.part`;
    try {
      if (fromDir !== null) {
        const src = path.join(fromDir, entry.dest);
        if (!existsSync(src)) fail(`${entry.dest} not found under --from dir`);
        copyFileSync(src, partPath);
      } else {
        await downloadToFile(entry.source, entry.dest, partPath);
      }
      await verifyFile(partPath, entry);
      renameSync(partPath, target);
    } catch (err) {
      if (existsSync(partPath)) unlinkSync(partPath);
      fail(err instanceof Error ? err.message : String(err));
    }
  }

  console.log(`${entries.length} files ready under assets/models/, all sha256 verified`);
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
