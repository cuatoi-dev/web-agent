import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { copyAssets, ORT_FILES, resolveModelsDir, resolveOrtDist } from "./copy-assets.mjs";

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "copy-assets.mjs");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "wa-whisper-"));

function fakeModels() {
  const m = tmp();
  const dir = path.join(m, "assets", "models", "whisper-tiny.en");
  fs.mkdirSync(path.join(dir, "onnx"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), "{}");
  fs.writeFileSync(path.join(dir, "onnx", "encoder_model_quantized.onnx"), "abcdef");
  return m;
}

function fakeOrt(files = ORT_FILES) {
  const o = tmp();
  for (const f of files) fs.writeFileSync(path.join(o, f), "x" + f);
  return o;
}

test("copies models and runtime files with identical bytes", () => {
  const M = fakeModels();
  const O = fakeOrt();
  const D = tmp();
  const out = copyAssets({ dest: D, modelsDir: M, ortDist: O });
  assert.equal(out.length, 4);
  for (const rel of ["models/whisper-tiny.en/config.json", "models/whisper-tiny.en/onnx/encoder_model_quantized.onnx"]) {
    const src = path.join(M, "assets", rel.replace("models/", "models/"));
    assert.deepEqual(fs.readFileSync(path.join(D, rel)), fs.readFileSync(src));
  }
  for (const f of ORT_FILES) assert.deepEqual(fs.readFileSync(path.join(D, "ort", f)), fs.readFileSync(path.join(O, f)));
  for (const [p, b] of out) assert.equal(fs.statSync(p).size, b);
});

test("fails clearly when models are not prepared", () => {
  assert.throws(() => copyAssets({ dest: tmp(), modelsDir: tmp(), ortDist: fakeOrt() }), /models not prepared/);
});

test("fails clearly when the models package is missing", () => {
  assert.throws(() => copyAssets({ dest: tmp(), modelsDir: null, ortDist: fakeOrt() }), /not installed/);
});

test("fails clearly when an onnxruntime-web file is missing", () => {
  assert.throws(
    () => copyAssets({ dest: tmp(), modelsDir: fakeModels(), ortDist: fakeOrt(["ort-wasm-simd-threaded.wasm"]) }),
    /onnxruntime-web file missing/,
  );
});

test("resolveOrtDist finds the installed runtime files", () => {
  const d = resolveOrtDist();
  for (const f of ORT_FILES) assert.ok(fs.existsSync(path.join(d, f)), f);
});

test("resolveModelsDir finds the models package and honours an override", () => {
  assert.ok(fs.existsSync(path.join(resolveModelsDir(), "manifest.json")));
  assert.equal(resolveModelsDir("x"), path.resolve("x"));
});

test("CLI: success, usage and unprepared models", () => {
  const D = tmp();
  const ok = spawnSync(process.execPath, [BIN, "copy-assets", D, "--models", fakeModels()], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  const last = ok.stdout.trim().split("\n").at(-1);
  assert.match(last, /^copied \d+ files, \d+ bytes, to /);
  const usage = spawnSync(process.execPath, [BIN], { encoding: "utf8" });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /usage:/);
  const bad = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--models", tmp()], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /models not prepared/);
});
