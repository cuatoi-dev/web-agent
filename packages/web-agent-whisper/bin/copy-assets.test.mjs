import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { copyAssets, downloadModels, ORT_FILES, resolveOrtDist } from "./copy-assets.mjs";

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "copy-assets.mjs");
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "wa-ca-"));
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

const FILES = {
  "config.json": Buffer.from('{"vocab_size":51864}'),
  "generation_config.json": Buffer.from('{"is_multilingual":false}'),
  "preprocessor_config.json": Buffer.from('{"feature_size":80}'),
  "tokenizer.json": Buffer.from('{"tok":1}'),
  "tokenizer_config.json": Buffer.from('{"cfg":1}'),
  "onnx/encoder_model_quantized.onnx": Buffer.from("encoder-weights-q8"),
  "onnx/decoder_model_merged_quantized.onnx": Buffer.from("decoder-weights-q8"),
  "onnx/encoder_model_quantized.onnx_data": Buffer.from("external-data"),
  "vocab.json": Buffer.from('{"vocab":1}'),
};
const VAD = Buffer.from("silero-vad-v5");

function makeManifest(sourceBase, vadBytes = VAD) {
  const files = Object.entries(FILES).map(([p, b]) => ({ path: p, bytes: b.length, sha256: sha256(b) }));
  return {
    version: 1,
    defaultWhisper: "tiny-q8",
    models: {
      "tiny-q8": { repo: "acme/tiny", commit: COMMIT, dtype: "q8", multilingual: false, files },
    },
    vad: {
      file: "silero-vad/silero_vad_v5.onnx",
      source: `${sourceBase}/silero.onnx`,
      bytes: vadBytes.length,
      sha256: sha256(vadBytes),
    },
  };
}

function writeDir(dir, files) {
  for (const [rel, buf] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, buf);
  }
}

function fakeOrt(files = ORT_FILES) {
  const o = tmp();
  for (const f of files) fs.writeFileSync(path.join(o, f), "x" + f);
  return o;
}

async function startModelServer({ contentOverrides = {}, vadBytes = VAD } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/silero.onnx") {
      res.writeHead(200);
      res.end(vadBytes);
      return;
    }
    const m = /^\/acme\/tiny\/resolve\/[^/]+\/(.+)$/.exec(req.url);
    if (m) {
      const body = contentOverrides[m[1]] ?? FILES[m[1]];
      if (!body) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200);
      res.end(body);
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, requests, close: () => new Promise((r) => server.close(r)) };
}

function countingFetch() {
  let calls = 0;
  const fn = (url, init) => {
    calls += 1;
    return globalThis.fetch(url, init);
  };
  return { fn, calls: () => calls };
}

function neverFetch() {
  let calls = 0;
  const fn = () => { calls += 1; throw new Error("network must not be used"); };
  return { fn, calls: () => calls };
}

test("copyAssets with an empty cache downloads base.en + Silero, copies ORT files and writes models.json", async () => {
  const srv = await startModelServer();
  try {
    const cacheDir = tmp();
    const dest = path.join(tmp(), "out");
    const logs = [];
    const out = await copyAssets({
      dest, ortDist: fakeOrt(), cacheDir, manifest: makeManifest(srv.url),
      env: { HF_ENDPOINT: srv.url }, offline: false, log: (l) => logs.push(l),
    });
    for (const rel of Object.keys(FILES)) {
      assert.deepEqual(
        fs.readFileSync(path.join(dest, "models", "tiny-q8", rel)),
        FILES[rel],
        rel,
      );
    }
    assert.deepEqual(fs.readFileSync(path.join(dest, "models", "silero-vad", "silero_vad_v5.onnx")), VAD);
    for (const f of ORT_FILES) {
      assert.ok(fs.existsSync(path.join(dest, "ort", f)), f);
    }
    const modelsJson = JSON.parse(fs.readFileSync(path.join(dest, "models", "models.json"), "utf8"));
    assert.deepEqual(modelsJson, {
      version: 1,
      whisper: { dir: "tiny-q8", dtype: "q8", multilingual: false },
      vad: { file: "silero-vad/silero_vad_v5.onnx" },
    });
    assert.ok(out.length >= Object.keys(FILES).length + 1 + ORT_FILES.length + 1);
    assert.equal(srv.requests.filter((u) => u === "/silero.onnx").length, 1);
    assert.deepEqual(logs, [], "no stale-folder messages on a fresh dest");
  } finally {
    await srv.close();
  }
});

test("a second run makes 0 network requests, online and offline", async () => {
  const srv = await startModelServer();
  try {
    const cacheDir = tmp();
    const manifest = makeManifest(srv.url);
    await copyAssets({
      dest: path.join(tmp(), "out1"), ortDist: fakeOrt(), cacheDir, manifest,
      env: { HF_ENDPOINT: srv.url }, offline: false,
    });
    const before = srv.requests.length;
    const count = countingFetch();
    await copyAssets({
      dest: path.join(tmp(), "out2"), ortDist: fakeOrt(), cacheDir, manifest,
      env: { HF_ENDPOINT: srv.url }, offline: false, fetchFn: count.fn,
    });
    assert.equal(count.calls(), 0);
    assert.equal(srv.requests.length, before);

    const nf = neverFetch();
    await copyAssets({
      dest: path.join(tmp(), "out3"), ortDist: fakeOrt(), cacheDir, manifest,
      env: { HF_ENDPOINT: srv.url }, offline: true, fetchFn: nf.fn,
    });
    assert.equal(nf.calls(), 0);
  } finally {
    await srv.close();
  }
});

test("offline with an empty cache lists every missing file and leaves dest untouched", async () => {
  const srv = await startModelServer();
  try {
    const dest = path.join(tmp(), "never-created");
    const nf = neverFetch();
    let caught = null;
    try {
      await copyAssets({
        dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest: makeManifest(srv.url),
        env: { HF_ENDPOINT: srv.url }, offline: true, fetchFn: nf.fn,
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught);
    assert.equal(nf.calls(), 0);
    for (const rel of Object.keys(FILES)) {
      assert.ok(caught.message.includes(`tiny-q8/${rel}`), rel);
    }
    assert.ok(caught.message.includes("silero-vad/silero_vad_v5.onnx"));
    assert.match(caught.message, /\/acme\/tiny\/resolve\//);
    assert.match(caught.message, /\/silero\.onnx/);
    assert.equal(fs.existsSync(dest), false);
  } finally {
    await srv.close();
  }
});

test("a corrupt download stops, names the file, and leaves dest untouched", async () => {
  const srv = await startModelServer({
    contentOverrides: { "onnx/encoder_model_quantized.onnx": Buffer.from("bad") },
  });
  try {
    const dest = path.join(tmp(), "never-created");
    let caught = null;
    try {
      await copyAssets({
        dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest: makeManifest(srv.url),
        env: { HF_ENDPOINT: srv.url }, offline: false,
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught);
    assert.match(caught.message, /tiny-q8\/onnx\/encoder_model_quantized\.onnx/);
    assert.equal(fs.existsSync(dest), false);
  } finally {
    await srv.close();
  }
});

test("a local model folder copies required files with 0 requests and a content-named folder", async () => {
  const srv = await startModelServer();
  try {
    const root = tmp();
    const modelDir = path.join(root, "my-model");
    const localFiles = {
      "config.json": Buffer.from('{"vocab_size":51865}'),
      "generation_config.json": Buffer.from('{"is_multilingual":true}'),
      "preprocessor_config.json": Buffer.from('{"feature_size":80}'),
      "tokenizer.json": Buffer.from('{"tok":1}'),
      "tokenizer_config.json": Buffer.from('{"cfg":1}'),
      "onnx/encoder_model_quantized.onnx": Buffer.from("local-encoder"),
      "onnx/decoder_model_merged_quantized.onnx": Buffer.from("local-decoder"),
    };
    writeDir(modelDir, localFiles);
    fs.mkdirSync(path.join(root, "silero-vad"), { recursive: true });
    fs.writeFileSync(path.join(root, "silero-vad", "silero_vad_v5.onnx"), VAD);

    const dest = path.join(tmp(), "out");
    const logs = [];
    const nf = neverFetch();
    await copyAssets({
      dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest: makeManifest(srv.url),
      whisper: modelDir, env: {}, offline: true, fetchFn: nf.fn, log: (l) => logs.push(l),
    });
    assert.equal(nf.calls(), 0);
    assert.ok(logs.includes("local model, hashes not checked"));
    const modelsJson = JSON.parse(fs.readFileSync(path.join(dest, "models", "models.json"), "utf8"));
    assert.match(modelsJson.whisper.dir, /^local-my-model-[0-9a-f]{8}$/);
    assert.equal(modelsJson.whisper.multilingual, true);
    for (const rel of Object.keys(localFiles)) {
      assert.deepEqual(fs.readFileSync(path.join(dest, "models", modelsJson.whisper.dir, rel)), localFiles[rel]);
    }
  } finally {
    await srv.close();
  }
});

test("downloadModels writes a portable folder and copyAssets --models works offline", async () => {
  const srv = await startModelServer();
  try {
    const cacheDir = tmp();
    const manifest = makeManifest(srv.url);
    const modelsDir = path.join(tmp(), "models-pack");
    await downloadModels({
      dest: modelsDir, whisper: "tiny-q8", cacheDir, manifest,
      env: { HF_ENDPOINT: srv.url }, offline: false,
    });
    for (const rel of Object.keys(FILES)) {
      assert.deepEqual(fs.readFileSync(path.join(modelsDir, "tiny-q8", rel)), FILES[rel], rel);
    }
    assert.deepEqual(fs.readFileSync(path.join(modelsDir, "silero-vad", "silero_vad_v5.onnx")), VAD);
    const index = JSON.parse(fs.readFileSync(path.join(modelsDir, "index.json"), "utf8"));
    assert.equal(index.version, 1);
    assert.equal(index.models["tiny-q8"].folder, "tiny-q8");
    assert.equal(index.models["tiny-q8"].commit, COMMIT);
    assert.equal(index.models["acme/tiny"].folder, "tiny-q8");

    const nf = neverFetch();
    const dest = path.join(tmp(), "out");
    const logs = [];
    await copyAssets({
      dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir,
      env: {}, offline: true, fetchFn: nf.fn, log: (l) => logs.push(l),
    });
    assert.equal(nf.calls(), 0);
    const modelsJson = JSON.parse(fs.readFileSync(path.join(dest, "models", "models.json"), "utf8"));
    assert.equal(modelsJson.whisper.dir, "tiny-q8");
    assert.equal(modelsJson.whisper.dtype, "q8");
    assert.deepEqual(logs, []);
  } finally {
    await srv.close();
  }
});

test("an old whisper-tiny.en folder in dest is reported and kept", async () => {
  const srv = await startModelServer();
  try {
    const cacheDir = tmp();
    const manifest = makeManifest(srv.url);
    const dest = path.join(tmp(), "out");
    const stale = path.join(dest, "models", "whisper-tiny.en");
    fs.mkdirSync(stale, { recursive: true });
    fs.writeFileSync(path.join(stale, "config.json"), "12345");

    const logs = [];
    await copyAssets({
      dest, ortDist: fakeOrt(), cacheDir, manifest, env: { HF_ENDPOINT: srv.url },
      offline: false, log: (l) => logs.push(l),
    });
    assert.ok(logs.includes("not used any more: whisper-tiny.en, 5"), logs.join("\n"));
    assert.ok(fs.existsSync(path.join(stale, "config.json")));
  } finally {
    await srv.close();
  }
});

test("a missing onnxruntime-web file throws naming it before writing to dest", async () => {
  const srv = await startModelServer();
  try {
    const cacheDir = tmp();
    await copyAssets({
      dest: path.join(tmp(), "seed"), ortDist: fakeOrt(), cacheDir, manifest: makeManifest(srv.url),
      env: { HF_ENDPOINT: srv.url }, offline: false,
    });
    const dest = path.join(tmp(), "never-created");
    await assert.rejects(
      copyAssets({
        dest, ortDist: fakeOrt([ORT_FILES[0]]), cacheDir, manifest: makeManifest(srv.url),
        env: { HF_ENDPOINT: srv.url }, offline: false,
      }),
      /onnxruntime-web file missing/,
    );
    assert.equal(fs.existsSync(dest), false);
  } finally {
    await srv.close();
  }
});

test("CLI: usage, unknown model, unknown dtype, and option precedence over env vars", () => {
  const baseEnv = { ...process.env, WEB_AGENT_CACHE_DIR: tmp() };
  const usage = spawnSync(process.execPath, [BIN], { encoding: "utf8", env: baseEnv });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /usage:/);

  const dlModels = spawnSync(process.execPath, [BIN, "download-models", tmp(), "--models", tmp()], {
    encoding: "utf8", env: baseEnv,
  });
  assert.equal(dlModels.status, 2);

  const unknown = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--whisper", "nope"], {
    encoding: "utf8", env: baseEnv,
  });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /whisper-base\.en/);
  assert.match(unknown.stderr, /whisper-tiny\.en/);

  const badDtype = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--whisper-dtype", "bogus"], {
    encoding: "utf8", env: { ...baseEnv, WEB_AGENT_OFFLINE: "1" },
  });
  assert.equal(badDtype.status, 1);
  for (const d of ["fp32", "fp16", "q8", "int8", "uint8", "q4", "q4f16"]) {
    assert.match(badDtype.stderr, new RegExp(d));
  }

  const whisperFlag = spawnSync(
    process.execPath,
    [BIN, "copy-assets", tmp(), "--whisper", "acme/fromflag", "--offline"],
    { encoding: "utf8", env: { ...baseEnv, WEB_AGENT_WHISPER_MODEL: "acme/fromenv" } },
  );
  assert.equal(whisperFlag.status, 1);
  assert.match(whisperFlag.stderr, /not in the cache: acme\/fromflag/);

  const goodModelsDir = tmp();
  const badModelsDir = tmp();
  const modelsFlag = spawnSync(
    process.execPath,
    [BIN, "copy-assets", tmp(), "--whisper", "whisper-base.en", "--models", goodModelsDir, "--offline"],
    { encoding: "utf8", env: { ...baseEnv, WEB_AGENT_MODELS_DIR: badModelsDir } },
  );
  assert.equal(modelsFlag.status, 1);
  assert.ok(modelsFlag.stderr.includes(goodModelsDir));
  assert.ok(!modelsFlag.stderr.includes(badModelsDir));

  const usageNoArgs = spawnSync(process.execPath, [BIN, "bogus", tmp()], { encoding: "utf8", env: baseEnv });
  assert.equal(usageNoArgs.status, 2);
});

test("resolveOrtDist finds the installed runtime files", () => {
  const d = resolveOrtDist();
  for (const f of ORT_FILES) assert.ok(fs.existsSync(path.join(d, f)), f);
});
