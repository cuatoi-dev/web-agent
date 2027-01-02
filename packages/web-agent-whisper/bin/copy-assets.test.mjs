import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildSelection } from "./cli-args.mjs";
import { copyAssets, downloadModels, ORT_FILES, resolveKokoroVoicesDir, resolveOrtDist } from "./copy-assets.mjs";
import { findLocalListEntryDir, ownUrlCacheFolder, readOrInitIndex, resolveLinkUrl, resolveOwnModel } from "./model-store.mjs";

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
      stt: [{ id: "tiny-q8", runtime: "transformers", dir: "tiny-q8", languages: ["en"], files: {}, options: { dtype: "q8", multilingual: false } }],
      tts: [],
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

test("copyAssets --models without Kokoro files stops with the hint, and --tts none copies no voice", async () => {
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

    // With --tts none the same folder without Kokoro files works.
    fs.rmSync(path.join(modelsDir, "kokoro-v1.0"), { recursive: true, force: true });
    const out = path.join(tmp(), "out");
    await copyAssets({
      dest: out, ortDist: fakeOrt(), cacheDir: tmp(), manifest, modelsDir,
      tts: "none", env: {}, offline: true, fetchFn: nf.fn,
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

test("the default selection copies Kitten and no Kokoro; --tts kokoro-v1.0 asks for Kokoro; --no-kokoro changes nothing", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("./models-manifest.json", import.meta.url), "utf8"));
  const plain = buildSelection({}, manifest, {});
  assert.deepEqual(plain.ttsItems.map((i) => [i.id, i.runtime]), [["kitten-nano-en", "kitten"]]);
  const noKokoro = buildSelection({ noKokoro: true }, manifest, {});
  assert.deepEqual(noKokoro.ttsItems.map((i) => [i.id, i.runtime]), [["kitten-nano-en", "kitten"]]);
  const kokoro = buildSelection({ tts: "kokoro-v1.0" }, manifest, {});
  assert.deepEqual(kokoro.ttsItems.map((i) => [i.id, i.runtime]), [["kokoro-v1.0", "kokoro"]]);
  const flag = buildSelection({ kokoro: "kokoro-v1.0" }, manifest, {});
  assert.deepEqual(flag.ttsItems.map((i) => [i.id, i.runtime]), [["kokoro-v1.0", "kokoro"]]);
});

test("copyAssets --stt whisper-base.en,tinyasr-vi --tts kitten-nano-en,pocket-vi keeps order and copies engine once", async () => {
  const wasm = Buffer.from("tinyasr-wasm-bin");
  const viPack = Buffer.from("vi-pack");
  const kitModel = Buffer.from("kit-onnx");
  const kitVoices = Buffer.from("kit-npz");
  const tokJ = Buffer.from('{"tok":1}');
  const tokC = Buffer.from('{"cfg":1}');
  const pModel = Buffer.from("pocket-vi-onnx");
  const pG2p = Buffer.from("g2p-js");
  const pLex = Buffer.from("lex-js");

  const srv = http.createServer((req, res) => {
    const map = {
      "/silero.onnx": VAD,
      "/wasm/tinyasr.wasm": wasm,
      "/vi/vi.tzf.gz": viPack,
      "/kit/m.onnx": kitModel,
      "/kit/v.npz": kitVoices,
      "/kit/tokenizer.json": tokJ,
      "/kit/tokenizer_config.json": tokC,
      "/pvi/m.onnx": pModel,
      "/pvi/g2p.js": pG2p,
      "/pvi/en_lexicon.js": pLex,
    };
    if (map[req.url]) { res.writeHead(200); res.end(map[req.url]); return; }
    const tiny = /^\/acme\/tiny\/resolve\/[^/]+\/(.+)$/.exec(req.url);
    if (tiny && FILES[tiny[1]]) { res.writeHead(200); res.end(FILES[tiny[1]]); return; }
    res.writeHead(404); res.end("not found");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  try {
    const manifest = makeManifest(url);
    manifest.runtimes = {
      tinyasr: { engine: { path: "tinyasr.wasm", bytes: wasm.length, sha256: sha256(wasm), links: [`${url}/wasm/tinyasr.wasm`] } },
    };
    manifest.entries = [
      { id: "tiny-q8", kind: "stt", runtime: "transformers", languages: ["en"], licence: "MIT", ref: "models.tiny-q8" },
      { id: "tinyasr-vi", kind: "stt", runtime: "tinyasr", languages: ["vi"], licence: "Apache-2.0", files: [{ role: "model", path: "vi.tzf.gz", bytes: viPack.length, sha256: sha256(viPack), links: [`${url}/vi/vi.tzf.gz`] }] },
      { id: "kitten-nano-en", kind: "tts", runtime: "kitten", languages: ["en"], licence: "Apache-2.0", files: [
        { role: "model", path: "kitten_tts_2_nano_en.onnx", bytes: kitModel.length, sha256: sha256(kitModel), links: [`${url}/kit/m.onnx`] },
        { role: "voices", path: "voices_en.npz", bytes: kitVoices.length, sha256: sha256(kitVoices), links: [`${url}/kit/v.npz`] },
        { role: "tokenizer", path: "tokenizer.json", bytes: tokJ.length, sha256: sha256(tokJ), links: [`${url}/kit/tokenizer.json`] },
        { role: "tokenizerConfig", path: "tokenizer_config.json", bytes: tokC.length, sha256: sha256(tokC), links: [`${url}/kit/tokenizer_config.json`] },
      ] },
      { id: "pocket-vi", kind: "tts", runtime: "pocket", languages: ["vi"], licence: "Apache-2.0", files: [
        { role: "model", path: "tiny-voca-vi-v0.2.3-hnvocos-fp16.onnx", bytes: pModel.length, sha256: sha256(pModel), links: [`${url}/pvi/m.onnx`] },
        { role: "g2p", path: "g2p.js", bytes: pG2p.length, sha256: sha256(pG2p), links: [`${url}/pvi/g2p.js`] },
        { role: "lexicon", path: "en_lexicon.js", bytes: pLex.length, sha256: sha256(pLex), links: [`${url}/pvi/en_lexicon.js`] },
      ] },
    ];
    const cacheDir = tmp();
    const dest = path.join(tmp(), "out");
    await copyAssets({
      dest, ortDist: fakeOrt(), cacheDir, manifest,
      stt: "tiny-q8,tinyasr-vi", tts: "kitten-nano-en,pocket-vi",
      env: { HF_ENDPOINT: url }, offline: false, log: () => undefined,
    });
    const mj = JSON.parse(fs.readFileSync(path.join(dest, "models", "models.json"), "utf8"));
    assert.deepEqual(mj.stt.map((e) => e.id), ["tiny-q8", "tinyasr-vi"]);
    assert.deepEqual(mj.tts.map((e) => e.id), ["kitten-nano-en", "pocket-vi"]);
    assert.equal(mj.runtimes.tinyasr.engine, "runtimes/tinyasr/tinyasr.wasm");
    assert.equal(mj.runtimes.tinyasr.sha256, sha256(wasm));
    assert.equal(mj.whisper.dir, "tiny-q8");
    assert.equal(mj.kokoro, undefined);
    assert.ok(fs.existsSync(path.join(dest, "runtimes", "tinyasr", "tinyasr.wasm")));
    assert.equal(mj.tts[1].files.g2p.sha256, sha256(pG2p));
    assert.equal(mj.tts[1].files.lexicon.sha256, sha256(pLex));
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test("CLI: list-models, --json, duplicate ids, conflict errors, and --stt none --tts none", () => {
  const baseEnv = { ...process.env, WEB_AGENT_CACHE_DIR: tmp() };
  const list = spawnSync(process.execPath, [BIN, "list-models"], { encoding: "utf8", env: baseEnv });
  assert.equal(list.status, 0);
  assert.match(list.stdout, /whisper-base\.en/);
  assert.match(list.stdout, /tinyasr-vi/);
  assert.match(list.stdout, /kitten-nano-en/);
  assert.match(list.stdout, /pocket-vi/);
  assert.match(list.stdout, /pocket-zh/);
  assert.match(list.stdout, /eSpeak NG \(GPL-3\.0\)/);
  assert.match(list.stdout, /kokoro-v1\.0\s+tts\s+kokoro\s+en\s+325\.5 MB\s+Apache-2\.0/);
  assert.match(list.stdout, /pocket-vi\s+tts\s+pocket\s+vi\s+15\.1 MB\s+Apache-2\.0 \(CMUdict licence for en_lexicon\.js\)/);

  const listJson = spawnSync(process.execPath, [BIN, "list-models", "--json"], { encoding: "utf8", env: baseEnv });
  assert.equal(listJson.status, 0);
  const rows = JSON.parse(listJson.stdout);
  assert.equal(rows.length, 45);
  assert.equal(rows.find((r) => r.id === "kitten-nano-en").notes.includes("GPL-3.0"), true);
  assert.match(rows.find((r) => r.id === "pocket-vi").licence, /CMUdict/);
  assert.match(rows.find((r) => r.id === "pocket-zh").licence, /CC BY-SA 4\.0/);
  assert.match(rows.find((r) => r.id === "pocket-zh").licence, /Unicode data/);
  assert.ok(rows.find((r) => r.id === "whisper-base.en").bytes > 70_000_000);
  assert.ok(rows.find((r) => r.id === "kokoro-v1.0").bytes > 300_000_000);

  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--stt", "tinyasr-vi,tinyasr-vi"], { encoding: "utf8", env: baseEnv }).status, 2);
  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--stt", "tinyasr-vi", "--tts", "tinyasr-vi"], { encoding: "utf8", env: baseEnv }).status, 2);
  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--whisper", "x", "--stt", "tinyasr-vi"], { encoding: "utf8", env: baseEnv }).status, 2);
  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--kokoro", "x", "--tts", "pocket-vi"], { encoding: "utf8", env: baseEnv }).status, 2);
  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--stt", "none", "--tts", "none"], { encoding: "utf8", env: baseEnv }).status, 2);
  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--stt", "http://example.test/a.tzf.gz", "--runtime", "tinyasr", "--languages", "vi"], { encoding: "utf8", env: baseEnv }).status, 2);
  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--tts", "pocket-vi", "--kokoro-dtype", "q8"], { encoding: "utf8", env: baseEnv }).status, 2);
  assert.equal(spawnSync(process.execPath, [BIN, "copy-assets", tmp(), "--whisper", "x", "--languages", "en,,vi", "--no-kokoro"], { encoding: "utf8", env: baseEnv }).status, 2);
});

test("own-model URL hash, repo/stray-flag checks, legacy --languages warning, folder collision, https-only, and Kitten --models fallback", async () => {
  // Point 2: two links with same filename get distinct cache folders.
  const a = ownUrlCacheFolder("vi", "https://host-a.example/models/vi.tzf.gz");
  const b = ownUrlCacheFolder("vi", "https://host-b.example/models/vi.tzf.gz");
  assert.notEqual(a, b);
  assert.match(a, /^vi-url-[0-9a-f]{8}$/);

  const m = makeManifest("https://example.test");
  m.entries = [
    { id: "tiny-q8", kind: "stt", runtime: "transformers", languages: ["en"], ref: "models.tiny-q8" },
    { id: "tinyasr-vi", kind: "stt", runtime: "tinyasr", languages: ["vi"], files: [] },
    { id: "pocket-vi", kind: "tts", runtime: "pocket", languages: ["vi"], files: [] },
    {
      id: "kitten-nano-en", kind: "tts", runtime: "kitten", languages: ["en"],
      files: [
        { role: "tokenizer", path: "tokenizer.json", bytes: 9, sha256: sha256(Buffer.from('{"tok":1}')), links: ["https://example.test/tok.json"] },
        { role: "tokenizerConfig", path: "tokenizer_config.json", bytes: 9, sha256: sha256(Buffer.from('{"cfg":1}')), links: ["https://example.test/tokc.json"] },
      ],
    },
  ];

  // Point 3 & 4: repo specs require --runtime and --languages and count as own models; stray flags fail.
  assert.throws(() => buildSelection({ stt: "acme/whisper-x" }, m, {}), (e) => e.isUsageError && /--runtime/.test(e.message));
  assert.throws(() => buildSelection({ stt: "acme/whisper-x", runtime: "transformers" }, m, {}), (e) => e.isUsageError && /--languages/.test(e.message));
  assert.throws(() => buildSelection({ stt: "acme/one,acme/two", runtime: "transformers", languages: "en" }, m, {}), (e) => e.isUsageError && /only one own stt model/.test(e.message));
  assert.throws(() => buildSelection({ stt: "tinyasr-vi", tts: "none", runtime: "tinyasr" }, m, {}), (e) => e.isUsageError && /--runtime/.test(e.message));
  assert.throws(() => buildSelection({ stt: "tinyasr-vi", tts: "none", languages: "vi" }, m, {}), (e) => e.isUsageError && /--languages/.test(e.message));

  // Point 5: --languages allowed with --whisper / --kokoro; --runtime rejected; multilingual Whisper logs reminder.
  assert.throws(() => buildSelection({ whisper: "tiny-q8", runtime: "transformers" }, m, {}), (e) => e.isUsageError && /--runtime cannot be used with --whisper or --kokoro/.test(e.message));
  assert.throws(() => buildSelection({ kokoro: "kokoro-v1.0", runtime: "kokoro" }, m, {}), (e) => e.isUsageError && /--runtime cannot be used with --whisper or --kokoro/.test(e.message));
  assert.deepEqual(buildSelection({ whisper: "tiny-q8", languages: "en,fr", noKokoro: true }, m, {}).sttItems[0].languages, ["en", "fr"]);

  const root = tmp();
  const wDir = path.join(root, "multi");
  writeDir(wDir, { ...FILES, "generation_config.json": Buffer.from('{"is_multilingual":true}') });
  writeDir(path.join(root, "silero-vad"), { "silero_vad_v5.onnx": VAD });
  const logs = [];
  await copyAssets({
    dest: path.join(tmp(), "out-multi"), ortDist: fakeOrt(), cacheDir: tmp(), manifest: m,
    whisper: wDir, noKokoro: true, env: {}, offline: true, fetchFn: neverFetch().fn, log: (l) => logs.push(l),
  });
  assert.ok(logs.includes("This model knows more languages. Name them with --languages."));

  // Point 6: duplicate resolved folder caught before writing to dest.
  const modelsDir = tmp();
  writeDir(path.join(modelsDir, "tiny-q8"), { ...FILES, "model.onnx": Buffer.from("k-onnx") });
  writeDir(path.join(modelsDir, "silero-vad"), { "silero_vad_v5.onnx": VAD });
  m.entries[2].files = [{ role: "model", path: "model.onnx", bytes: 6, sha256: sha256(Buffer.from("k-onnx")), links: ["https://example.test/model.onnx"] }];
  fs.writeFileSync(path.join(modelsDir, "index.json"), JSON.stringify({
    version: 1,
    models: { "tiny-q8": { folder: "tiny-q8", dtype: "q8" } },
    vad: { file: "silero-vad/silero_vad_v5.onnx" },
    tts: [{ id: "pocket-vi", runtime: "pocket", folder: "tiny-q8", languages: ["vi"], files: {} }],
  }));
  const never = path.join(tmp(), "never");
  await assert.rejects(
    copyAssets({ dest: never, ortDist: fakeOrt(), cacheDir: tmp(), manifest: m, modelsDir, stt: "tiny-q8", tts: "pocket-vi", env: {}, offline: true, fetchFn: neverFetch().fn }),
    /duplicate model folder "tiny-q8"/,
  );
  assert.equal(fs.existsSync(never), false);

  // Point 7: http:// rejected as usage error.
  assert.throws(() => buildSelection({ stt: "http://example.test/vi.tzf.gz", runtime: "tinyasr", languages: "vi" }, m, {}), (e) => e.isUsageError && /only https:\/\//.test(e.message));

  // Point 8: Kitten tokenizer fallback checks <modelsDir>/kitten-nano-en/ and verifies hashes.
  const kOwn = tmp();
  writeDir(kOwn, { "voice.onnx": Buffer.from("ko"), "speakers.npz": Buffer.from("kn") });
  const kModels = tmp();
  writeDir(path.join(kModels, "kitten-nano-en"), { "tokenizer.json": Buffer.from('{"tok":1}'), "tokenizer_config.json": Buffer.from('{"cfg":1}') });
  const okK = await resolveOwnModel({
    spec: kOwn, kind: "tts", runtime: "kitten", languages: ["en"], manifest: m, modelsDir: kModels,
    cacheDir: tmp(), endpoint: "https://huggingface.co", offline: true, fetchFn: neverFetch().fn, log: () => undefined,
  });
  assert.equal(okK.filesMap.tokenizer.sha256, sha256(Buffer.from('{"tok":1}')));
  fs.writeFileSync(path.join(kModels, "kitten-nano-en", "tokenizer.json"), Buffer.from("bad"));
  await assert.rejects(
    resolveOwnModel({
      spec: kOwn, kind: "tts", runtime: "kitten", languages: ["en"], manifest: m, modelsDir: kModels,
      cacheDir: tmp(), endpoint: "https://huggingface.co", offline: true, fetchFn: neverFetch().fn, log: () => undefined,
    }),
    /damaged.*tokenizer\.json/,
  );

  // Point 9: --kokoro-dtype / --kokoro-voices with non-Kokoro --tts fails as usage error.
  assert.throws(() => buildSelection({ tts: "pocket-vi", kokoroDtype: "q8" }, m, {}), (e) => e.isUsageError && /require a Kokoro model in --tts/.test(e.message));
  assert.throws(() => buildSelection({ tts: "pocket-vi", kokoroVoices: "bm_george" }, m, {}), (e) => e.isUsageError && /require a Kokoro model in --tts/.test(e.message));
});

test("own-model runtime must match the kind, and one own model per run is allowed in --stt or --tts only", () => {
  const m = makeManifest("https://example.test");
  m.entries = [
    { id: "tiny-q8", kind: "stt", runtime: "transformers", languages: ["en"], ref: "models.tiny-q8" },
  ];
  const usageErr = (re) => (e) => e.isUsageError && re.test(e.message);

  // Every runtime has one kind: transformers and tinyasr are stt; kokoro, kitten and pocket are tts.
  assert.throws(
    () => buildSelection({ stt: "./pocket-folder", tts: "none", runtime: "pocket", languages: "vi" }, m, {}),
    usageErr(/runtime "pocket" is for --tts models, not --stt/),
  );
  assert.throws(
    () => buildSelection({ stt: "./kitten-folder", tts: "none", runtime: "kitten", languages: "en" }, m, {}),
    usageErr(/runtime "kitten" is for --tts models, not --stt/),
  );
  assert.throws(
    () => buildSelection({ stt: "none", tts: "./asr.tzf.gz", runtime: "tinyasr", languages: "vi" }, m, {}),
    usageErr(/runtime "tinyasr" is for --stt models, not --tts/),
  );
  assert.throws(
    () => buildSelection({ stt: "none", tts: "./whisper-folder", runtime: "transformers", languages: "en" }, m, {}),
    usageErr(/runtime "transformers" is for --stt models, not --tts/),
  );
  assert.throws(
    () => buildSelection({ stt: "https://example.test/a.tzf.gz", tts: "none", runtime: "kokoro", languages: "en" }, m, {}),
    usageErr(/runtime "kokoro" is for --tts models, not --stt/),
  );
  assert.throws(
    () => buildSelection({ stt: "acme/whisper-x", tts: "none", runtime: "kokoro", languages: "en" }, m, {}),
    usageErr(/runtime "kokoro" is for --tts models, not --stt/),
  );
  assert.equal(buildSelection({ stt: "./asr", tts: "none", runtime: "transformers", languages: "en" }, m, {}).sttItems[0].runtime, "transformers");
  assert.equal(buildSelection({ stt: "none", tts: "./voice", runtime: "pocket", languages: "vi" }, m, {}).ttsItems[0].runtime, "pocket");

  // One own model per run, and this check runs before the runtime/kind check.
  assert.throws(
    () => buildSelection({ stt: "./asr.tzf.gz", tts: "./voice", runtime: "tinyasr", languages: "vi" }, m, {}),
    usageErr(/only one own model is allowed per run/),
  );
  assert.throws(
    () => buildSelection({ stt: "./pocket-in-stt", tts: "./pocket-in-tts", runtime: "pocket", languages: "vi" }, m, {}),
    usageErr(/only one own model is allowed per run/),
  );
});

test("an own model file is copied under a URL-safe name and keeps its extension", async () => {
  const m = makeManifest("http://127.0.0.1:9");
  const wasm = Buffer.from("tinyasr-wasm");
  m.runtimes = {
    tinyasr: { engine: { path: "tinyasr.wasm", bytes: wasm.length, sha256: sha256(wasm), links: ["http://127.0.0.1:9/tinyasr.wasm"] } },
  };
  const cacheDir = tmp();
  writeDir(cacheDir, {
    "silero-vad/silero_vad_v5.onnx": VAD,
    "runtimes/tinyasr/tinyasr.wasm": wasm,
  });
  const srcDir = tmp();
  writeDir(srcDir, { "a#b?c%20d.tzf.gz": Buffer.from("pack-bytes") });
  const srcFile = path.join(srcDir, "a#b?c%20d.tzf.gz");
  const dest = path.join(tmp(), "out");
  const nf = neverFetch();
  await copyAssets({
    dest, ortDist: fakeOrt(), cacheDir, manifest: m,
    stt: srcFile, tts: "none", runtime: "tinyasr", languages: "vi",
    env: {}, offline: true, fetchFn: nf.fn, log: () => undefined,
  });
  assert.equal(nf.calls(), 0);
  const mj = JSON.parse(fs.readFileSync(path.join(dest, "models", "models.json"), "utf8"));
  const rel = mj.stt[0].files.model.path;
  assert.equal(rel, "a-b-c-20d.tzf.gz");
  assert.match(rel, /^[A-Za-z0-9._-]+$/);
  assert.ok(fs.existsSync(path.join(dest, "models", mj.stt[0].dir, rel)));
  assert.equal(fs.existsSync(path.join(dest, "models", mj.stt[0].dir, "a#b?c%20d.tzf.gz")), false);
});

test("downloadModels writes stt/tts/runtimes to index.json and copyAssets --models reads the pack offline", async () => {
  assert.deepEqual(
    resolveLinkUrl("https://huggingface.co/org/repo/resolve/main/a.bin", "https://mirror.test/hf"),
    { url: "https://mirror.test/org/repo/resolve/main/a.bin", isHf: true },
  );
  const wasm = Buffer.from("tinyasr-wasm-bin");
  const viPack = Buffer.from("vi-pack");
  const srv = http.createServer((req, res) => {
    const map = { "/silero.onnx": VAD, "/wasm/tinyasr.wasm": wasm, "/vi/vi.tzf.gz": viPack };
    if (map[req.url]) { res.writeHead(200); res.end(map[req.url]); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  try {
    const m = makeManifest(url);
    m.runtimes = { tinyasr: { engine: { path: "tinyasr.wasm", bytes: wasm.length, sha256: sha256(wasm), links: [`${url}/wasm/tinyasr.wasm`] } } };
    m.entries = [{
      id: "tinyasr-vi", kind: "stt", runtime: "tinyasr", languages: ["vi"],
      files: [{ role: "model", path: "vi.tzf.gz", bytes: viPack.length, sha256: sha256(viPack), links: [`${url}/vi/vi.tzf.gz`] }],
    }];
    const cacheDir = tmp();
    const packDir = tmp();
    await downloadModels({ dest: packDir, stt: "tinyasr-vi", tts: "none", cacheDir, manifest: m, env: { HF_ENDPOINT: url }, offline: false });
    const idx = readOrInitIndex(packDir);
    assert.equal(idx.stt[0].id, "tinyasr-vi");
    assert.equal(idx.runtimes.tinyasr.sha256, sha256(wasm));
    assert.equal(findLocalListEntryDir(packDir, "tinyasr-vi", "stt").fromIndex, true);

    const out = tmp();
    const nf = neverFetch();
    await copyAssets({ dest: out, ortDist: fakeOrt(), stt: "tinyasr-vi", tts: "none", modelsDir: packDir, cacheDir: tmp(), manifest: m, env: {}, offline: true, fetchFn: nf.fn });
    assert.equal(nf.calls(), 0);
    const mj = JSON.parse(fs.readFileSync(path.join(out, "models", "models.json"), "utf8"));
    assert.equal(mj.whisper, undefined);
    assert.equal(mj.kokoro, undefined);
    assert.equal(mj.vad.file, "silero-vad/silero_vad_v5.onnx");
    assert.equal(mj.runtimes.tinyasr.engine, "runtimes/tinyasr/tinyasr.wasm");
    assert.equal(mj.stt[0].files.model.sha256, sha256(viPack));
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test("a Kokoro model without kokoro-js stops before any download and says what to do", async () => {
  const nf = neverFetch();
  const dest = path.join(tmp(), "never-created");
  await assert.rejects(
    copyAssets({
      dest, ortDist: fakeOrt(), cacheDir: tmp(), env: {}, offline: false, fetchFn: nf.fn,
      tts: "kokoro-v1.0",
      resolveKokoroVoices: () => { throw new Error("Cannot find module 'kokoro-js'"); },
    }),
    (e) => e.message.includes('"npm install kokoro-js@1.2.1"') && e.message.includes("--no-kokoro")
      && e.message.includes("--tts"),
  );
  assert.equal(nf.calls(), 0);
  assert.equal(fs.existsSync(dest), false);
});
