import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { copyAssets, downloadModels, ORT_FILES, resolveKokoroVoicesDir, resolveOrtDist } from "./copy-assets.mjs";

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "copy-assets.mjs");
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "wa-ca-"));
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const gitBlob = (buf) => {
  const h = createHash("sha1");
  h.update(`blob ${buf.length}\0`);
  h.update(buf);
  return h.digest("hex");
};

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

async function startModelServer({ contentOverrides = {}, vadBytes = VAD, treeExtraEntries = [] } = {}) {
  const requests = [];
  const treeEntries = Object.entries(FILES).map(([p, b]) => ({
    path: p,
    type: "file",
    size: b.length,
    ...(p.includes("onnx") ? { lfs: { oid: sha256(b) } } : { oid: gitBlob(b) }),
  })).concat(treeExtraEntries);
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/silero.onnx") {
      res.writeHead(200);
      res.end(vadBytes);
      return;
    }
    if (/^\/api\/models\/acme\/repo\/revision\/[^/]+$/.test(req.url)) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ sha: COMMIT }));
      return;
    }
    if (/^\/api\/models\/acme\/repo\/tree\/[^/?]+\?recursive=true$/.test(req.url)) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(treeEntries));
      return;
    }
    const repo = /^\/acme\/repo\/resolve\/[^/]+\/(.+)$/.exec(req.url);
    if (repo) {
      const body = contentOverrides[repo[1]] ?? FILES[repo[1]];
      if (!body) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200);
      res.end(body);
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
      dest, ortDist: fakeOrt(), cacheDir, manifest: makeManifest(srv.url), noKokoro: true,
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
      dest: path.join(tmp(), "out1"), ortDist: fakeOrt(), cacheDir, manifest, noKokoro: true,
      env: { HF_ENDPOINT: srv.url }, offline: false,
    });
    const before = srv.requests.length;
    const count = countingFetch();
    await copyAssets({
      dest: path.join(tmp(), "out2"), ortDist: fakeOrt(), cacheDir, manifest, noKokoro: true,
      env: { HF_ENDPOINT: srv.url }, offline: false, fetchFn: count.fn,
    });
    assert.equal(count.calls(), 0);
    assert.equal(srv.requests.length, before);

    const nf = neverFetch();
    await copyAssets({
      dest: path.join(tmp(), "out3"), ortDist: fakeOrt(), cacheDir, manifest, noKokoro: true,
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
        dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest: makeManifest(srv.url), noKokoro: true,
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
        dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest: makeManifest(srv.url), noKokoro: true,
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
      dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest: makeManifest(srv.url), noKokoro: true,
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
      dest: modelsDir, whisper: "tiny-q8", cacheDir, manifest, noKokoro: true,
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
      dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir, noKokoro: true,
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
      dest, ortDist: fakeOrt(), cacheDir, manifest, noKokoro: true, env: { HF_ENDPOINT: srv.url },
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
      dest: path.join(tmp(), "seed"), ortDist: fakeOrt(), cacheDir, manifest: makeManifest(srv.url), noKokoro: true,
      env: { HF_ENDPOINT: srv.url }, offline: false,
    });
    const dest = path.join(tmp(), "never-created");
    await assert.rejects(
      copyAssets({
        dest, ortDist: fakeOrt([ORT_FILES[0]]), cacheDir, manifest: makeManifest(srv.url), noKokoro: true,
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

for (const bad of [
  { label: "../../esc", value: () => "../../esc" },
  { label: "an absolute path", value: (root) => path.join(root, "abs-escape") },
  { label: ".", value: () => "." },
  { label: "an empty string", value: () => "" },
  { label: "silero-vad", value: () => "silero-vad" },
  { label: "a number", value: () => 42 },
]) {
  test(`copyAssets rejects an invalid folder in index.json: ${bad.label}`, async () => {
    const root = tmp();
    const modelsDir = path.join(root, "p", "pack");
    const dest = path.join(root, "dest", "out");
    const manifest = makeManifest("http://127.0.0.1:9");
    const folderValue = bad.value(root);
    writeDir(path.join(modelsDir, "repo"), FILES);
    if (folderValue === "../../esc" || (typeof folderValue === "string" && path.isAbsolute(folderValue))) {
      writeDir(path.join(modelsDir, folderValue), FILES);
    }
    fs.writeFileSync(path.join(modelsDir, "index.json"), JSON.stringify({
      version: 1,
      models: { "acme/repo": { folder: folderValue, repo: "acme/repo", commit: COMMIT, dtype: "q8" } },
      vad: { file: "silero-vad/silero_vad_v5.onnx" },
    }));
    const nf = neverFetch();
    let caught = null;
    try {
      await copyAssets({
        dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir, noKokoro: true,
        whisper: "acme/repo", env: {}, offline: true, fetchFn: nf.fn,
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught, "expected copyAssets to stop");
    assert.match(caught.message, /invalid folder name/);
    assert.ok(caught.message.includes(path.join(modelsDir, "index.json")));
    assert.ok(caught.message.includes(JSON.stringify(folderValue)), caught.message);
    assert.equal(fs.existsSync(dest), false, "dest must not be created");
    assert.equal(fs.existsSync(path.join(root, "dest", "esc")), false, "nothing outside dest");
    assert.equal(nf.calls(), 0);
  });
}

async function seedRepoCache(srv, root, manifest) {
  const cacheDir = path.join(root, "a", "cache");
  await copyAssets({
    dest: path.join(root, "seed"), ortDist: fakeOrt(), cacheDir, manifest, noKokoro: true,
    whisper: "acme/repo", env: { HF_ENDPOINT: srv.url }, offline: false,
  });
  const folderName = `acme-repo-${COMMIT.slice(0, 8)}`;
  return {
    cacheDir,
    folderName,
    refPath: path.join(cacheDir, ".refs", "acme--repo--main.json"),
    treePath: path.join(cacheDir, folderName, ".tree.json"),
  };
}

for (const mutate of [
  {
    label: "bad folderName",
    apply: ({ refPath, treePath }, ref) => {
      void treePath;
      fs.writeFileSync(refPath, JSON.stringify({ commit: ref.commit, folderName: "../../esc" }));
    },
    outside: (root) => path.join(root, "esc"),
  },
  {
    label: "bad commit",
    apply: ({ refPath }, ref) => {
      fs.writeFileSync(refPath, JSON.stringify({ commit: "z".repeat(40), folderName: ref.folderName }));
    },
    outside: (root) => path.join(root, "esc"),
  },
  {
    label: "bad file path",
    apply: ({ treePath }) => {
      const tree = JSON.parse(fs.readFileSync(treePath, "utf8"));
      tree.files.push({ path: "../../esc.txt", bytes: 4, sha256: sha256(Buffer.from("evil")) });
      fs.writeFileSync(treePath, JSON.stringify(tree, null, 2));
    },
    outside: (root) => path.join(root, "esc.txt"),
  },
]) {
  test(`copyAssets offline stops on a ${mutate.label} in the cache notes`, async () => {
    const srv = await startModelServer();
    try {
      const root = tmp();
      const manifest = makeManifest(srv.url);
      const cache = await seedRepoCache(srv, root, manifest);
      const ref = JSON.parse(fs.readFileSync(cache.refPath, "utf8"));
      mutate.apply(cache, ref);
      const dest = path.join(root, "dest", "out");
      const nf = neverFetch();
      let caught = null;
      try {
        await copyAssets({
          dest, ortDist: fakeOrt(), cacheDir: cache.cacheDir, manifest, noKokoro: true,
          whisper: "acme/repo", env: { HF_ENDPOINT: srv.url }, offline: true, fetchFn: nf.fn,
        });
      } catch (e) {
        caught = e;
      }
      assert.ok(caught, "expected copyAssets to stop");
      assert.match(caught.message, /not in the cache/);
      assert.equal(fs.existsSync(dest), false, "dest must not be created");
      assert.equal(fs.existsSync(mutate.outside(root)), false, "nothing outside the folder");
      assert.equal(nf.calls(), 0);
    } finally {
      await srv.close();
    }
  });
}

test("copyAssets online resolves a model again when the cache notes are bad", async () => {
  const srv = await startModelServer();
  try {
    const root = tmp();
    const manifest = makeManifest(srv.url);
    const cache = await seedRepoCache(srv, root, manifest);
    fs.writeFileSync(cache.refPath, JSON.stringify({ commit: "bad", folderName: "../../esc" }));
    const dest = path.join(root, "dest", "out");
    const count = countingFetch();
    await copyAssets({
      dest, ortDist: fakeOrt(), cacheDir: cache.cacheDir, manifest, noKokoro: true,
      whisper: "acme/repo", env: { HF_ENDPOINT: srv.url }, offline: false, fetchFn: count.fn,
    });
    assert.ok(count.calls() > 0);
    const ref = JSON.parse(fs.readFileSync(cache.refPath, "utf8"));
    assert.equal(ref.commit, COMMIT);
    assert.equal(ref.folderName, cache.folderName);
    assert.ok(fs.existsSync(path.join(dest, "models", "models.json")));
  } finally {
    await srv.close();
  }
});

test("copyAssets stops on a '..' file path from the Hugging Face file list", async () => {
  const evil = Buffer.from("evil");
  const srv = await startModelServer({
    treeExtraEntries: [{ path: "../../esc.txt", type: "file", size: evil.length, oid: gitBlob(evil) }],
    contentOverrides: { "../../esc.txt": evil },
  });
  try {
    const root = tmp();
    const cacheDir = path.join(root, "a", "cache");
    const dest = path.join(root, "dest", "out");
    const manifest = makeManifest(srv.url);
    let caught = null;
    try {
      await copyAssets({
        dest, ortDist: fakeOrt(), cacheDir, manifest, noKokoro: true,
        whisper: "acme/repo", env: { HF_ENDPOINT: srv.url }, offline: false,
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught, "expected copyAssets to stop");
    assert.match(caught.message, /file path/);
    assert.equal(fs.existsSync(dest), false, "dest must not be created");
    assert.equal(fs.existsSync(path.join(root, "esc.txt")), false, "nothing outside the folder");
    assert.equal(fs.existsSync(path.join(root, "a", "esc.txt")), false, "nothing outside the folder");
    assert.equal(fs.existsSync(path.join(root, "cache-esc.txt")), false, "nothing outside the folder");
  } finally {
    await srv.close();
  }
});

test("resolveOrtDist finds the installed runtime files", () => {
  const d = resolveOrtDist();
  for (const f of ORT_FILES) assert.ok(fs.existsSync(path.join(d, f)), f);
});

// --- Kokoro ---

const KOKORO_FILES = {
  "kokoro-v1.0.onnx": Buffer.from("kokoro-fp32-weights"),
  "tokenizer.json": Buffer.from('{"tok":1}'),
  "tokenizer_config.json": Buffer.from('{"cfg":1}'),
  "config.json": Buffer.from('{"model_type":"kokoro"}'),
};

function makeFullManifest(hfUrl, ghUrl) {
  const m = makeManifest(hfUrl);
  m.defaultKokoro = "kokoro-v1.0";
  m.kokoro = {
    "kokoro-v1.0": {
      dtype: "fp32",
      modelFile: "kokoro-v1.0.onnx",
      files: Object.entries(KOKORO_FILES).map(([p, b]) => (
        p === "kokoro-v1.0.onnx"
          ? { path: p, source: `${ghUrl}/gh/${p}`, bytes: b.length, sha256: sha256(b) }
          : { path: p, repo: "acme/kokoro", commit: COMMIT, bytes: b.length, sha256: sha256(b) }
      )),
    },
  };
  return m;
}

function fakeKokoroVoices(names = ["af_heart", "bm_george"]) {
  const d = tmp();
  for (const n of names) fs.writeFileSync(path.join(d, `${n}.bin`), Buffer.from(`voice-${n}`));
  return d;
}

async function startFullServer() {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/silero.onnx") {
      res.writeHead(200);
      res.end(VAD);
      return;
    }
    if (req.url === "/gh/kokoro-v1.0.onnx") {
      res.writeHead(200);
      res.end(KOKORO_FILES["kokoro-v1.0.onnx"]);
      return;
    }
    const kk = /^\/acme\/kokoro\/resolve\/[^/]+\/(.+)$/.exec(req.url);
    if (kk) {
      const body = KOKORO_FILES[kk[1]];
      if (!body) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200);
      res.end(body);
      return;
    }
    const tiny = /^\/acme\/tiny\/resolve\/[^/]+\/(.+)$/.exec(req.url);
    if (tiny) {
      const body = FILES[tiny[1]];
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

test("copyAssets includes Kokoro by default, omits stale log for it, and writes models.json.kokoro", async () => {
  const srv = await startFullServer();
  try {
    const manifest = makeFullManifest(srv.url, srv.url);
    const cacheDir = tmp();
    const dest = path.join(tmp(), "out");
    const logs = [];
    const voicesDir = fakeKokoroVoices();
    await copyAssets({
      dest, ortDist: fakeOrt(), cacheDir, manifest, kokoroVoices: "af_heart,bm_george",
      kokoroVoicesDir: voicesDir, env: { HF_ENDPOINT: srv.url }, offline: false, log: (l) => logs.push(l),
    });
    const mj = JSON.parse(fs.readFileSync(path.join(dest, "models", "models.json"), "utf8"));
    assert.deepEqual(mj.kokoro, {
      dir: "kokoro-v1.0",
      file: "kokoro-v1.0.onnx",
      sha256: sha256(KOKORO_FILES["kokoro-v1.0.onnx"]),
      voices: ["af_heart", "bm_george"],
    });
    assert.ok(fs.existsSync(path.join(dest, "models", "kokoro-v1.0", "voices", "af_heart.bin")));
    assert.ok(fs.existsSync(path.join(dest, "models", "kokoro-v1.0", "voices", "bm_george.bin")));
    for (const rel of Object.keys(KOKORO_FILES)) {
      assert.deepEqual(fs.readFileSync(path.join(dest, "models", "kokoro-v1.0", rel)), KOKORO_FILES[rel], rel);
    }
    assert.deepEqual(logs, []);

    // Offline with an empty cache lists missing files of Whisper, Silero and Kokoro together.
    let err = null;
    try {
      await copyAssets({
        dest: path.join(tmp(), "never"), ortDist: fakeOrt(), cacheDir: tmp(), manifest,
        kokoroVoicesDir: voicesDir, env: { HF_ENDPOINT: srv.url }, offline: true, fetchFn: neverFetch().fn,
      });
    } catch (e) { err = e; }
    assert.ok(err);
    assert.ok(err.message.includes("tiny-q8/config.json"));
    assert.ok(err.message.includes("silero-vad/silero_vad_v5.onnx"));
    assert.ok(err.message.includes("kokoro-v1.0/kokoro-v1.0.onnx"));

    // downloadModels packs Kokoro without copying kokoro-js voices, and copyAssets --models works offline.
    const packDir = path.join(tmp(), "pack");
    await downloadModels({
      dest: packDir, cacheDir, manifest, kokoroVoices: "af_heart,bm_george",
      kokoroVoicesDir: voicesDir, env: { HF_ENDPOINT: srv.url }, offline: false,
    });
    assert.equal(fs.existsSync(path.join(packDir, "kokoro-v1.0", "voices")), false);
    const idx = JSON.parse(fs.readFileSync(path.join(packDir, "index.json"), "utf8"));
    assert.equal(idx.kokoro.folder, "kokoro-v1.0");
    assert.deepEqual(idx.kokoro.voices, ["af_heart", "bm_george"]);

    const offlineDest = path.join(tmp(), "offline-out");
    const nf = neverFetch();
    await copyAssets({
      dest: offlineDest, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir: packDir,
      kokoroVoices: "af_heart,bm_george", kokoroVoicesDir: voicesDir, env: {}, offline: true, fetchFn: nf.fn,
    });
    assert.equal(nf.calls(), 0);
    assert.ok(fs.existsSync(path.join(offlineDest, "models", "kokoro-v1.0", "voices", "bm_george.bin")));
  } finally {
    await srv.close();
  }
});

test("copyAssets --models without Kokoro files stops with the hint, and --no-kokoro works", async () => {
  const srv = await startFullServer();
  try {
    const manifest = makeFullManifest(srv.url, srv.url);
    const modelsDir = path.join(tmp(), "pack");
    writeDir(path.join(modelsDir, "tiny-q8"), FILES);
    writeDir(path.join(modelsDir, "silero-vad"), { "silero_vad_v5.onnx": VAD });
    const voicesDir = fakeKokoroVoices();
    const nf = neverFetch();
    const dest = path.join(tmp(), "never-created");
    let caught = null;
    try {
      await copyAssets({
        dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir,
        kokoroVoicesDir: voicesDir, env: {}, offline: true, fetchFn: nf.fn,
      });
    } catch (e) { caught = e; }
    assert.ok(caught, "expected copyAssets to stop");
    assert.ok(caught.message.endsWith("Add the Kokoro files, or pass --no-kokoro."), caught.message);
    assert.equal(nf.calls(), 0);
    assert.equal(fs.existsSync(dest), false);

    // A Kokoro folder that misses one required file gives the same hint.
    writeDir(path.join(modelsDir, "kokoro-v1.0"), {
      "kokoro-v1.0.onnx": KOKORO_FILES["kokoro-v1.0.onnx"],
      "tokenizer.json": KOKORO_FILES["tokenizer.json"],
      "tokenizer_config.json": KOKORO_FILES["tokenizer_config.json"],
    });
    let caught2 = null;
    try {
      await copyAssets({
        dest, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir,
        kokoroVoicesDir: voicesDir, env: {}, offline: true, fetchFn: nf.fn,
      });
    } catch (e) { caught2 = e; }
    assert.ok(caught2, "expected copyAssets to stop");
    assert.match(caught2.message, /config\.json/);
    assert.ok(caught2.message.endsWith("Add the Kokoro files, or pass --no-kokoro."), caught2.message);

    // With --no-kokoro the same folder without Kokoro files works.
    fs.rmSync(path.join(modelsDir, "kokoro-v1.0"), { recursive: true, force: true });
    const out = path.join(tmp(), "out");
    await copyAssets({
      dest: out, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir,
      noKokoro: true, env: {}, offline: true, fetchFn: nf.fn,
    });
    const mj = JSON.parse(fs.readFileSync(path.join(out, "models", "models.json"), "utf8"));
    assert.equal(mj.kokoro, undefined);
    assert.equal(fs.existsSync(path.join(out, "models", "kokoro-v1.0")), false);
    assert.equal(nf.calls(), 0);
  } finally {
    await srv.close();
  }
});

test("CLI: --no-kokoro conflicts, empty voices, unknown voice, and WEB_AGENT_KOKORO=0 precedence", () => {
  const baseEnv = { ...process.env, WEB_AGENT_CACHE_DIR: tmp() };
  const conflict = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--no-kokoro", "--kokoro", "x"], {
    encoding: "utf8", env: baseEnv,
  });
  assert.equal(conflict.status, 2);
  assert.match(conflict.stderr, /--no-kokoro/);

  const noVal = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--kokoro"], {
    encoding: "utf8", env: baseEnv,
  });
  assert.equal(noVal.status, 2);

  const emptyVoices = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--kokoro-voices", ""], {
    encoding: "utf8", env: { ...baseEnv, WEB_AGENT_OFFLINE: "1" },
  });
  assert.equal(emptyVoices.status, 2);

  const badVoice = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--kokoro-voices", "jf_alpha"], {
    encoding: "utf8", env: { ...baseEnv, WEB_AGENT_OFFLINE: "1" },
  });
  assert.equal(badVoice.status, 1);
  assert.match(badVoice.stderr, /jf_alpha/);

  // WEB_AGENT_KOKORO=0 omits Kokoro from the offline missing list; --kokoro-voices overrides it back on.
  const offByEnv = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--offline"], {
    encoding: "utf8", env: { ...baseEnv, WEB_AGENT_KOKORO: "0" },
  });
  assert.equal(offByEnv.status, 1);
  assert.ok(!offByEnv.stderr.includes("kokoro-v1.0"));

  const overridden = spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--offline", "--kokoro-voices", "af_heart"], {
    encoding: "utf8", env: { ...baseEnv, WEB_AGENT_KOKORO: "0" },
  });
  assert.equal(overridden.status, 1);
  assert.ok(overridden.stderr.includes("kokoro-v1.0/kokoro-v1.0.onnx"));
});

test("resolveKokoroVoicesDir finds the installed kokoro-js voice files", () => {
  const d = resolveKokoroVoicesDir();
  assert.ok(fs.existsSync(path.join(d, "af_heart.bin")));
  assert.ok(fs.existsSync(path.join(d, "bm_george.bin")));
});
