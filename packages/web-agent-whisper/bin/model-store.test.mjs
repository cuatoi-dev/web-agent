import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  availableDtypesInFiles, availableKokoroDtypesInFiles, deriveOwnId, detectMultilingual, dtypeSuffix, fetchFromLinks,
  findLocalListEntryDir, findLocalModelDir, formatModelsTable, isLocalSpec, listModelsData, ownUrlCacheFolder,
  parseKokoroVoices, parseLanguages, parseRepoSpec, readOrInitIndex, resolveAndPrepareVad, resolveAndPrepareWhisper,
  resolveKokoro, resolveLinkUrl, resolveListEntry, resolveOwnModel, resolveTinyAsrEngine, safeFetchWithToken,
  safeFolderName, SUPPORTED_DTYPES, validateDtype, verifyFileHash, walkFiles, writeListIndex,
} from "./model-store.mjs";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const gitBlob = (buf) => {
  const h = createHash("sha1");
  h.update(`blob ${buf.length}\0`);
  h.update(buf);
  return h.digest("hex");
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "wa-ms-"));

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

function makeManifest(sourceBase = "http://127.0.0.1:9") {
  const files = Object.entries(FILES).map(([p, b]) => ({ path: p, bytes: b.length, sha256: sha256(b) }));
  const vad = Buffer.from("silero-vad-v5");
  return {
    version: 1,
    defaultWhisper: "tiny-q8",
    models: {
      "tiny-q8": { repo: "acme/tiny", commit: COMMIT, dtype: "q8", multilingual: false, files },
    },
    vad: {
      file: "silero-vad/silero_vad_v5.onnx",
      source: `${sourceBase}/silero.onnx`,
      bytes: vad.length,
      sha256: sha256(vad),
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

async function startServer(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization });
    handler(req, res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, origin: url, requests, close: () => new Promise((r) => server.close(r)) };
}

function hfTree(files, big = (p) => p.includes("onnx")) {
  return Object.entries(files).map(([p, b]) => ({
    path: p,
    type: "file",
    size: b.length,
    ...(big(p) ? { lfs: { oid: sha256(b) } } : { oid: gitBlob(b) }),
  }));
}

function hfHandler({ repo = "acme/repo", files = FILES, entries, status = {}, redirects = {}, contentOverrides = {} } = {}) {
  const list = entries ?? hfTree(files);
  return (req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    const rev = /^\/api\/models\/(.+)\/revision\/([^/]+)$/.exec(p);
    if (rev) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ sha: COMMIT }));
      return;
    }
    const tree = /^\/api\/models\/(.+)\/tree\/([^/]+)$/.exec(p);
    if (tree) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(list));
      return;
    }
    const resolve = /^\/([^/]+\/[^/]+)\/resolve\/([^/]+)\/(.+)$/.exec(p);
    if (resolve) {
      const rel = resolve[3];
      if (status[rel]) { res.writeHead(status[rel]); res.end("err"); return; }
      if (redirects[rel]) {
        res.writeHead(302, { location: redirects[rel] });
        res.end();
        return;
      }
      const body = contentOverrides[rel] ?? files[rel];
      if (!body) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200);
      res.end(body);
      return;
    }
    res.writeHead(404);
    res.end("not found");
  };
}

function noFetch() {
  let calls = 0;
  const fn = () => { calls += 1; throw new Error("network must not be used"); };
  return { fn, calls: () => calls };
}

async function closedPortUrl() {
  const server = http.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  return `http://127.0.0.1:${port}`;
}

function assertNetworkError(err, { what, url, code }) {
  assert.ok(err instanceof Error, "expected an Error");
  const m = err.message;
  assert.ok(m.includes(what), `missing what (${what}): ${m}`);
  assert.ok(m.includes(url), `missing url (${url}): ${m}`);
  if (code) assert.ok(m.includes(code), `missing code (${code}): ${m}`);
  assert.ok(m.includes("--models <dir>"), `missing --models hint: ${m}`);
  assert.ok(m.includes("download-models"), `missing download-models hint: ${m}`);
}

test("isLocalSpec and parseRepoSpec parse every supported shape", () => {
  for (const s of ["/abs/model", "./my-model", "../other", "C:\\models\\x", "c:/models/x"]) {
    assert.equal(isLocalSpec(s), true, s);
  }
  for (const s of ["whisper-base.en", "acme/repo", "acme/repo@main"]) {
    assert.equal(isLocalSpec(s), false, s);
  }
  assert.deepEqual(parseRepoSpec("acme/repo"), { owner: "acme", name: "repo", repo: "acme/repo", revision: "main" });
  assert.deepEqual(parseRepoSpec("acme/repo@v1.2"), { owner: "acme", name: "repo", repo: "acme/repo", revision: "v1.2" });
});

test("parseRepoSpec refuses dot names, whitespace and other invalid owner/name parts", async () => {
  for (const spec of ["acme/..", "acme/.", "../x", "acme/a b"]) {
    assert.throws(() => parseRepoSpec(spec, makeManifest()), (e) => /unknown model/.test(e.message), spec);
  }
  const nf = noFetch();
  for (const spec of ["acme/..", "acme/.", "acme/a b"]) {
    await assert.rejects(
      resolveAndPrepareWhisper({
        spec, dtype: "q8", manifest: makeManifest(), cacheDir: tmp(), offline: false,
        endpoint: "https://hf.test", fetchFn: nf.fn,
      }),
      /unknown model/,
    );
  }
  assert.equal(nf.calls(), 0);
  assert.deepEqual(parseRepoSpec("onnx-community/whisper-small.en@main", makeManifest()), {
    owner: "onnx-community",
    name: "whisper-small.en",
    repo: "onnx-community/whisper-small.en",
    revision: "main",
  });
});

test("a network failure on the revision call names the call, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const err = await resolveAndPrepareWhisper({
    spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
    endpoint: closed, offline: false, log: () => undefined,
  }).catch((e) => e);
  assertNetworkError(err, {
    what: "revision",
    url: `${closed}/api/models/acme/repo/revision/main`,
    code: "ECONNREFUSED",
  });
});

test("a network failure on the file-list call names the call, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const srv = await startServer(hfHandler());
  try {
    const fetchFn = (url, init) => {
      const s = String(url);
      if (s.includes("/tree/")) return globalThis.fetch(`${closed}/tree-failed`, init);
      return globalThis.fetch(url, init);
    };
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: srv.url, offline: false, fetchFn, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, {
      what: "file list",
      url: `${srv.url}/api/models/acme/repo/tree/${COMMIT}`,
      code: "ECONNREFUSED",
    });
  } finally {
    await srv.close();
  }
});

test("a network failure on a model file names the file, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const srv = await startServer(hfHandler());
  try {
    const fetchFn = (url, init) => {
      const s = String(url);
      if (s.includes("/resolve/")) return globalThis.fetch(`${closed}/file-failed`, init);
      return globalThis.fetch(url, init);
    };
    const cacheDir = tmp();
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srv.url, offline: false, fetchFn, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, {
      what: "config.json",
      url: `${srv.url}/acme/repo/resolve/${COMMIT}/config.json`,
      code: "ECONNREFUSED",
    });
  } finally {
    await srv.close();
  }
});

test("a network failure on Silero names the file, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const manifest = makeManifest(closed);
  const err = await resolveAndPrepareVad({
    manifest, cacheDir: tmp(), offline: false,
  }).catch((e) => e);
  assertNetworkError(err, {
    what: "silero-vad/silero_vad_v5.onnx",
    url: `${closed}/silero.onnx`,
    code: "ECONNREFUSED",
  });
});

test("network failure messages report other cause codes without leaking the token or URL credentials", async () => {
  for (const code of ["ENOTFOUND", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"]) {
    const fetchFn = () => Promise.reject(Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("lookup failed"), { code }),
    }));
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: ["http://", "user", ":", "secretpw", "@", "127.0.0.1:9"].join(""),
      token: "hf_super_secret_token",
      offline: false, fetchFn, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, { what: "revision", url: "http://127.0.0.1:9", code });
    assert.ok(!err.message.includes("hf_super_secret_token"), err.message);
    assert.ok(!err.message.includes("secretpw"), err.message);
    assert.ok(!err.message.includes("user:"), err.message);
  }
});

test("a redirected signed URL drops its query string and hash from network errors", async () => {
  const closed = await closedPortUrl();
  const srv = await startServer((req, res) => {
    res.writeHead(302, { location: `${closed}/download?X-Amz-Signature=secret#frag` });
    res.end();
  });
  try {
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: srv.url, offline: false, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, {
      what: "revision",
      url: `${closed}/download`,
      code: "ECONNREFUSED",
    });
    assert.ok(!err.message.includes("X-Amz-Signature"), err.message);
    assert.ok(!err.message.includes("secret"), err.message);
    assert.ok(!err.message.includes("#frag"), err.message);
  } finally {
    await srv.close();
  }
});

test("unknown model spec names the manifest models and the repository syntax", async () => {
  const manifest = makeManifest();
  const nf = noFetch();
  await assert.rejects(
    resolveAndPrepareWhisper({
      spec: "nope", dtype: "q8", manifest, cacheDir: tmp(), offline: true,
      endpoint: "http://127.0.0.1:9", fetchFn: nf.fn,
    }),
    (e) => /tiny-q8/.test(e.message) && /<owner>\/<name>/.test(e.message),
  );
  assert.equal(nf.calls(), 0);
});

test("unknown dtype names every supported type", async () => {
  assert.throws(() => validateDtype("bogus"), (e) => SUPPORTED_DTYPES.every((d) => e.message.includes(d)));
  await assert.rejects(
    resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "bogus", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn,
    }),
    /available types:.*fp32/,
  );
});

test("dtypeSuffix maps fp32, q8 and every other type", () => {
  assert.equal(dtypeSuffix("fp32"), "");
  assert.equal(dtypeSuffix("q8"), "_quantized");
  assert.equal(dtypeSuffix("q4f16"), "_q4f16");
  assert.equal(dtypeSuffix("fp16"), "_fp16");
});

test("Hugging Face repository resolution: API, tree, hashes, optional files, cache records", async () => {
  const srv = await startServer(hfHandler());
  try {
    const cacheDir = tmp();
    const logs = [];
    const res = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srv.url, offline: false, log: (l) => logs.push(l),
    });
    assert.ok(logs.includes(`acme/repo@${COMMIT}`), logs.join("\n"));
    assert.equal(res.folderName, `acme-repo-${COMMIT.slice(0, 8)}`);
    assert.equal(res.commit, COMMIT);
    assert.deepEqual(res.missing, []);
    assert.deepEqual(res.files.slice().sort(), Object.keys(FILES).sort());
    assert.equal(res.multilingual, false);
    for (const rel of res.files) {
      assert.ok(fs.existsSync(path.join(cacheDir, res.folderName, rel)), rel);
    }
    assert.ok(fs.existsSync(path.join(cacheDir, ".refs", "acme--repo--main.json")));
    const tree = JSON.parse(fs.readFileSync(path.join(cacheDir, res.folderName, ".tree.json"), "utf8"));
    assert.equal(tree.commit, COMMIT);
    assert.ok(tree.files.some((f) => f.path === "onnx/encoder_model_quantized.onnx" && f.sha256));
    assert.ok(tree.files.some((f) => f.path === "config.json" && f.gitBlobSha1 === gitBlob(FILES["config.json"])));

    const nf = noFetch();
    const offline = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srv.url, offline: true, fetchFn: nf.fn,
    });
    assert.equal(nf.calls(), 0);
    assert.equal(offline.folderName, res.folderName);
    assert.deepEqual(offline.files.slice().sort(), res.files.slice().sort());
  } finally {
    await srv.close();
  }
});

test("missing required ONNX file names it and lists the available types", async () => {
  const fp32 = {
    ...FILES,
    "onnx/encoder_model.onnx": Buffer.from("enc-fp32"),
    "onnx/decoder_model_merged.onnx": Buffer.from("dec-fp32"),
  };
  delete fp32["onnx/encoder_model_quantized.onnx"];
  delete fp32["onnx/decoder_model_merged_quantized.onnx"];
  const entries = hfTree(fp32).filter((e) => !e.path.includes("_quantized"));
  const srv = await startServer(hfHandler({ entries }));
  try {
    await assert.rejects(
      resolveAndPrepareWhisper({
        spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
        endpoint: srv.url, offline: false, log: () => undefined,
      }),
      (e) => /onnx\/encoder_model_quantized\.onnx/.test(e.message) && /fp32/.test(e.message),
    );
  } finally {
    await srv.close();
  }
});

test("HF_TOKEN is sent only to the endpoint origin and never printed", async () => {
  const receivedB = [];
  const srvB = await startServer((req, res) => {
    if (req.url === "/silero.onnx") {
      const body = Buffer.from("silero-vad-v5");
      res.writeHead(200);
      res.end(body);
      return;
    }
    const rel = req.url.replace(/^\/cdn\//, "");
    res.writeHead(FILES[rel] ? 200 : 404);
    res.end(FILES[rel] ?? "not found");
  });
  const redirectPath = "onnx/encoder_model_quantized.onnx";
  const srvA = await startServer(hfHandler({
    redirects: { [redirectPath]: `${srvB.url}/cdn/${redirectPath}` },
  }));
  try {
    const logs = [];
    const cacheDir = tmp();
    await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srvA.url, offline: false, token: "hf_secret_token", log: (l) => logs.push(l),
    });
    const apiCalls = srvA.requests.filter((r) => r.url.startsWith("/api/"));
    assert.ok(apiCalls.length > 0);
    for (const r of apiCalls) assert.equal(r.auth, "Bearer hf_secret_token");
    assert.ok(srvA.requests.some((r) => r.url.includes("/resolve/") && r.auth === "Bearer hf_secret_token"));
    assert.ok(srvB.requests.length > 0);
    for (const r of srvB.requests) assert.equal(r.auth, undefined);
    assert.ok(logs.every((l) => !l.includes("hf_secret_token")));

    // An HTTP error must not leak the token either.
    const badSrv = await startServer(hfHandler({ status: { [redirectPath]: 500 } }));
    try {
      const errLogs = [];
      let caught = null;
      try {
        await resolveAndPrepareWhisper({
          spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
          endpoint: badSrv.url, offline: false, token: "hf_secret_token", log: (l) => errLogs.push(l),
        });
      } catch (e) {
        caught = e;
      }
      assert.ok(caught, "expected a failure");
      assert.ok(!caught.message.includes("hf_secret_token"));
      assert.ok(errLogs.every((l) => !l.includes("hf_secret_token")));
    } finally {
      await badSrv.close();
    }

    // The Silero fetch never carries a token, even with a token configured.
    const vadManifest = makeManifest(srvB.url);
    await resolveAndPrepareVad({
      manifest: vadManifest, cacheDir: tmp(), offline: false, fetchFn: (url, init) => {
        assert.equal(init.headers?.Authorization, undefined);
        return fetch(url, init);
      },
    });
    const sileroReq = srvB.requests.find((r) => r.url === "/silero.onnx");
    assert.ok(sileroReq);
  } finally {
    await srvA.close();
    await srvB.close();
  }
});

test("offline with an empty cache lists every missing file and URL and makes 0 requests", async () => {
  const manifest = makeManifest();
  const nf = noFetch();
  const res = await resolveAndPrepareWhisper({
    spec: "tiny-q8", dtype: "q8", manifest, cacheDir: tmp(), offline: true,
    endpoint: "https://hf.test", fetchFn: nf.fn,
  });
  assert.equal(nf.calls(), 0);
  const expected = manifest.models["tiny-q8"].files;
  assert.equal(res.missing.length, expected.length);
  for (const f of expected) {
    const hit = res.missing.find((m) => m.file === `tiny-q8/${f.path}`);
    assert.ok(hit, f.path);
    assert.equal(hit.url, `https://hf.test/acme/tiny/resolve/${COMMIT}/${f.path}`);
  }
  const vad = await resolveAndPrepareVad({
    manifest, cacheDir: tmp(), offline: true, fetchFn: nf.fn,
  });
  assert.equal(nf.calls(), 0);
  assert.equal(vad.missing.length, 1);
  assert.equal(vad.missing[0].file, "silero-vad/silero_vad_v5.onnx");
  assert.equal(vad.missing[0].url, manifest.vad.source);
});

test("wrong bytes on download delete .part, name the file and URL, and rethrow", async () => {
  const srv = await startServer(hfHandler({
    repo: "acme/tiny",
    contentOverrides: { "onnx/decoder_model_merged_quantized.onnx": Buffer.from("wrong-bytes-entirely") },
  }));
  try {
    const cacheDir = tmp();
    let caught = null;
    try {
      await resolveAndPrepareWhisper({
        spec: "tiny-q8", dtype: "q8", manifest: makeManifest(), cacheDir,
        endpoint: srv.url, offline: false,
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught);
    assert.match(caught.message, /tiny-q8\/onnx\/decoder_model_merged_quantized\.onnx/);
    assert.match(caught.message, /\/resolve\//);
    assert.equal(walkFiles(cacheDir).filter((f) => f.endsWith(".part")).length, 0);
  } finally {
    await srv.close();
  }
});

test("a damaged cached pinned file stops offline, and is downloaded again online", async () => {
  const srv = await startServer(hfHandler({ repo: "acme/tiny" }));
  try {
    const cacheDir = tmp();
    const manifest = makeManifest();
    await resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "q8", manifest, cacheDir, endpoint: srv.url, offline: false,
    });
    const cached = path.join(cacheDir, "tiny-q8", "onnx/encoder_model_quantized.onnx");
    const good = fs.readFileSync(cached);
    const bad = Buffer.from(good);
    bad[0] ^= 0xff;
    fs.writeFileSync(cached, bad);

    await assert.rejects(
      resolveAndPrepareWhisper({
        spec: "tiny-q8", dtype: "q8", manifest, cacheDir, endpoint: srv.url,
        offline: true, fetchFn: noFetch().fn,
      }),
      /damaged.*tiny-q8\/onnx\/encoder_model_quantized\.onnx/,
    );

    await resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "q8", manifest, cacheDir, endpoint: srv.url, offline: false,
    });
    assert.deepEqual(fs.readFileSync(cached), good);
    assert.equal(await verifyFileHash(cached, { bytes: good.length, sha256: sha256(good) }), true);
  } finally {
    await srv.close();
  }
});

test("an unwritable cache folder names WEB_AGENT_CACHE_DIR", async () => {
  const srv = await startServer(hfHandler({ repo: "acme/tiny" }));
  try {
    const fileAsDir = path.join(tmp(), "cache-is-a-file");
    fs.writeFileSync(fileAsDir, "x");
    await assert.rejects(
      resolveAndPrepareWhisper({
        spec: "tiny-q8", dtype: "q8", manifest: makeManifest(), cacheDir: fileAsDir,
        endpoint: srv.url, offline: false,
      }),
      /WEB_AGENT_CACHE_DIR/,
    );
  } finally {
    await srv.close();
  }
});

test("findLocalModelDir prefers index.json, then the model name, then assets/models", () => {
  const manifest = makeManifest();
  const root = tmp();
  fs.mkdirSync(path.join(root, "custom-folder"));
  fs.mkdirSync(path.join(root, "tiny-q8"));
  fs.writeFileSync(path.join(root, "index.json"), JSON.stringify({
    version: 1, models: { "tiny-q8": { folder: "custom-folder", dtype: "q8" } },
  }));
  const viaIndex = findLocalModelDir(root, "tiny-q8", manifest);
  assert.equal(viaIndex.dir, path.join(root, "custom-folder"));
  assert.equal(viaIndex.fromIndex, true);

  const root2 = tmp();
  fs.mkdirSync(path.join(root2, "tiny-q8"));
  const viaName = findLocalModelDir(root2, "tiny-q8", manifest);
  assert.equal(viaName.dir, path.join(root2, "tiny-q8"));

  const root3 = tmp();
  fs.mkdirSync(path.join(root3, "assets", "models", "tiny-q8"), { recursive: true });
  const viaAssets = findLocalModelDir(root3, "tiny-q8", manifest);
  assert.equal(viaAssets.dir, path.join(root3, "assets", "models", "tiny-q8"));

  const root4 = tmp();
  assert.throws(
    () => findLocalModelDir(root4, "tiny-q8", manifest),
    (e) => e.message.includes(path.join(root4, "tiny-q8"))
      && e.message.includes(path.join(root4, "assets", "models", "tiny-q8")),
  );
});

test("manifest model under --models checks size and sha256", async () => {
  const manifest = makeManifest();
  const modelsDir = tmp();
  writeDir(path.join(modelsDir, "tiny-q8"), FILES);
  const nf = noFetch();
  const res = await resolveAndPrepareWhisper({
    spec: "tiny-q8", dtype: "q8", manifest, modelsDir, cacheDir: tmp(),
    endpoint: "http://127.0.0.1:9", offline: true, fetchFn: nf.fn,
  });
  assert.equal(nf.calls(), 0);
  assert.equal(res.files.length, manifest.models["tiny-q8"].files.length);

  const config = path.join(modelsDir, "tiny-q8", "config.json");
  const corrupted = Buffer.from(FILES["config.json"]);
  corrupted[0] ^= 0xff;
  fs.writeFileSync(config, corrupted);
  await assert.rejects(
    resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "q8", manifest, modelsDir, cacheDir: tmp(),
      endpoint: "http://127.0.0.1:9", offline: true, fetchFn: nf.fn,
    }),
    /damaged: config\.json/,
  );
});

test("non-manifest model under --models checks required files only and says hashes were not checked", async () => {
  const modelsDir = tmp();
  const required = {
    "config.json": Buffer.from('{"vocab_size":51865}'),
    "generation_config.json": Buffer.from('{"is_multilingual":true}'),
    "preprocessor_config.json": Buffer.from('{}'),
    "tokenizer.json": Buffer.from('{}'),
    "tokenizer_config.json": Buffer.from('{}'),
    "onnx/encoder_model_quantized.onnx": Buffer.from("anything"),
    "onnx/decoder_model_merged_quantized.onnx": Buffer.from("anything2"),
  };
  writeDir(path.join(modelsDir, "myrepo"), required);
  const logs = [];
  const res = await resolveAndPrepareWhisper({
    spec: "acme/myrepo", dtype: "q8", manifest: makeManifest(), modelsDir, cacheDir: tmp(),
    endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: (l) => logs.push(l),
  });
  assert.equal(res.files.length, 7);
  assert.equal(res.multilingual, true);
  assert.equal(res.folderName, "myrepo");
  assert.ok(logs.some((l) => l.includes("non-manifest model from --models, hashes not checked")));
});

test("detectMultilingual uses is_multilingual, else the vocabulary size", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "generation_config.json"), JSON.stringify({ is_multilingual: true }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ vocab_size: 51864 }));
  assert.equal(detectMultilingual(dir), true);
  fs.writeFileSync(path.join(dir, "generation_config.json"), JSON.stringify({ is_multilingual: false }));
  assert.equal(detectMultilingual(dir), false);
  fs.writeFileSync(path.join(dir, "generation_config.json"), JSON.stringify({}));
  assert.equal(detectMultilingual(dir), false);
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ vocab_size: 51865 }));
  assert.equal(detectMultilingual(dir), true);
});

test("safeFolderName keeps a folder name valid as a Transformers.js local model id", () => {
  assert.equal(safeFolderName("acme--repo-01234567"), "acme-repo-01234567");
  assert.equal(safeFolderName("local-my model--v2-01234567"), "local-my-model-v2-01234567");
  assert.equal(safeFolderName("a..b"), "a.b");
  assert.ok(safeFolderName("x".repeat(200)).length <= 96);
  assert.equal(safeFolderName("--"), "model");
});

test("availableDtypesInFiles pairs encoder and decoder suffixes", () => {
  assert.deepEqual(availableDtypesInFiles([
    "onnx/encoder_model_quantized.onnx",
    "onnx/decoder_model_merged_quantized.onnx",
    "onnx/encoder_model.onnx",
    "onnx/decoder_model_merged.onnx",
    "onnx/encoder_model_q4.onnx",
    "onnx/decoder_model_merged_q4.onnx",
  ]), ["fp32", "q4", "q8"]);
});

test("safeFetchWithToken follows manual redirects and gates the Authorization header", async () => {
  const seen = [];
  const srvB = await startServer((req, res) => { res.writeHead(200); res.end("ok"); });
  const srvA = await startServer((req, res) => {
    seen.push(req.headers.authorization);
    res.writeHead(302, { location: `${srvB.url}/final` });
    res.end();
  });
  try {
    const res = await safeFetchWithToken(`${srvA.url}/start`, {
      endpointOrigin: srvA.origin, token: "tok", fetchFn: globalThis.fetch,
    });
    assert.equal(res.status, 200);
    assert.equal(seen[0], "Bearer tok");
    assert.equal(srvB.requests[0].auth, undefined);
  } finally {
    await srvA.close();
    await srvB.close();
  }
});

// --- Kokoro ---

const KOKORO_FILES = {
  "kokoro-v1.0.onnx": Buffer.from("kokoro-fp32-weights"),
  "tokenizer.json": Buffer.from('{"tok":1}'),
  "tokenizer_config.json": Buffer.from('{"cfg":1}'),
  "config.json": Buffer.from('{"model_type":"kokoro"}'),
};
const KOKORO_REPO_FILES = {
  "config.json": Buffer.from('{"model_type":"kokoro"}'),
  "tokenizer.json": Buffer.from('{"tok":1}'),
  "tokenizer_config.json": Buffer.from('{"cfg":1}'),
  "onnx/model.onnx": Buffer.from("kokoro-repo-fp32"),
  "onnx/model_quantized.onnx": Buffer.from("kokoro-repo-q8"),
  "onnx/model_quantized.onnx_data": Buffer.from("kokoro-repo-q8-data"),
  "voices/af_heart.bin": Buffer.from("repo-af-heart"),
};

function makeFakeVoicesDir(names = ["af_heart", "bm_george"]) {
  const dir = tmp();
  for (const n of names) fs.writeFileSync(path.join(dir, `${n}.bin`), Buffer.from(`pkg-${n}`));
  return dir;
}

function makeKokoroManifest(ghBase, hfBase) {
  const m = makeManifest(hfBase);
  m.defaultKokoro = "kokoro-v1.0";
  m.kokoro = {
    "kokoro-v1.0": {
      dtype: "fp32",
      modelFile: "kokoro-v1.0.onnx",
      files: Object.entries(KOKORO_FILES).map(([p, b]) => (
        p === "kokoro-v1.0.onnx"
          ? { path: p, source: `${ghBase}/release/${p}`, bytes: b.length, sha256: sha256(b) }
          : { path: p, repo: "acme/kokoro-repo", commit: COMMIT, bytes: b.length, sha256: sha256(b) }
      )),
    },
    "kokoro-82m-v1.0": {
      repo: "acme/kokoro-repo",
      commit: COMMIT,
      dtype: "fp32",
      modelFile: "onnx/model.onnx",
      files: ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model.onnx"].map((p) => ({
        path: p, bytes: KOKORO_REPO_FILES[p].length, sha256: sha256(KOKORO_REPO_FILES[p]),
      })),
    },
  };
  return m;
}

test("parseKokoroVoices validates prefix, deduplicates in order, and rejects empty", () => {
  assert.deepEqual(parseKokoroVoices("af_heart, bm_george, af_heart"), ["af_heart", "bm_george"]);
  assert.throws(
    () => parseKokoroVoices("jf_alpha"),
    /voice jf_alpha is not supported: kokoro-js speaks English voices only \(af_, am_, bf_, bm_\)/,
  );
  assert.throws(
    () => parseKokoroVoices(" , "),
    (e) => e.isUsageError === true && /empty voice list/.test(e.message),
  );
});

test("resolveKokoro default follows GitHub redirect without sending HF_TOKEN", async () => {
  const cdnSrv = await startServer((req, res) => {
    res.writeHead(200);
    res.end(KOKORO_FILES["kokoro-v1.0.onnx"]);
  });
  const ghSrv = await startServer((req, res) => {
    if (req.url === "/release/kokoro-v1.0.onnx") {
      res.writeHead(302, { location: `${cdnSrv.url}/asset/kokoro-v1.0.onnx` });
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const hfSrv = await startServer(hfHandler({ repo: "acme/kokoro-repo", files: KOKORO_FILES }));
  try {
    const manifest = makeKokoroManifest(ghSrv.url, hfSrv.url);
    const voicesDir = makeFakeVoicesDir(["af_heart", "bm_george"]);
    const res = await resolveKokoro({
      spec: "kokoro-v1.0", dtype: "fp32", voices: "af_heart,bm_george", manifest,
      cacheDir: tmp(), endpoint: hfSrv.url, token: "hf_secret_tok",
      kokoroVoicesDir: voicesDir, offline: false, log: () => undefined,
    });
    assert.equal(res.folderName, "kokoro-v1.0");
    assert.equal(res.modelFile, "kokoro-v1.0.onnx");
    assert.equal(res.sha256, sha256(KOKORO_FILES["kokoro-v1.0.onnx"]));
    assert.deepEqual(res.voices, ["af_heart", "bm_george"]);
    assert.ok(res.voiceFiles.every((vf) => vf.fromPackage));
    assert.equal(ghSrv.requests[0].auth, undefined);
    assert.equal(cdnSrv.requests[0].auth, undefined);
    assert.ok(hfSrv.requests.every((r) => r.auth === "Bearer hf_secret_tok"));
  } finally {
    await ghSrv.close();
    await cdnSrv.close();
    await hfSrv.close();
  }
});

test("resolveKokoro refuses non-fp32 on kokoro-v1.0 and uses pinned commit on kokoro-82m-v1.0 q8", async () => {
  const hfSrv = await startServer(hfHandler({ repo: "acme/kokoro-repo", files: KOKORO_REPO_FILES }));
  try {
    const manifest = makeKokoroManifest("http://127.0.0.1:9", hfSrv.url);
    await assert.rejects(
      resolveKokoro({
        spec: "kokoro-v1.0", dtype: "q8", manifest, cacheDir: tmp(),
        endpoint: hfSrv.url, kokoroVoicesDir: makeFakeVoicesDir(), offline: false,
      }),
      /kokoro-v1\.0 has type fp32 only\. Use --kokoro kokoro-82m-v1\.0 for other types/,
    );
    const cacheDir = tmp();
    const res = await resolveKokoro({
      spec: "kokoro-82m-v1.0", dtype: "q8", voices: "af_heart,bm_george", manifest, cacheDir,
      endpoint: hfSrv.url, kokoroVoicesDir: makeFakeVoicesDir(), offline: false, log: () => undefined,
    });
    assert.equal(res.modelFile, "onnx/model_quantized.onnx");
    assert.ok(res.files.includes("onnx/model_quantized.onnx_data"));
    assert.equal(res.commit, COMMIT);
    // Must not call /revision/ when pinned commit is known.
    assert.ok(hfSrv.requests.every((r) => !r.url.includes("/revision/")));
    assert.equal(res.voiceFiles.find((v) => v.voice === "af_heart").fromPackage, false);
    assert.equal(res.voiceFiles.find((v) => v.voice === "bm_george").fromPackage, true);
  } finally {
    await hfSrv.close();
  }
});

test("resolveKokoro local folder: onnx/model.onnx, single top-level onnx, two onnx error, missing config error", async () => {
  const voicesDir = makeFakeVoicesDir(["af_heart"]);
  const manifest = makeKokoroManifest("http://127.0.0.1:9", "http://127.0.0.1:9");

  const d1 = tmp();
  writeDir(d1, {
    "config.json": Buffer.from("{}"),
    "tokenizer.json": Buffer.from("{}"),
    "tokenizer_config.json": Buffer.from("{}"),
    "onnx/model.onnx": Buffer.from("m1"),
    "onnx/model.onnx_data": Buffer.from("m1d"),
  });
  const logs1 = [];
  const r1 = await resolveKokoro({
    spec: d1, dtype: "fp32", manifest, cacheDir: tmp(), endpoint: "http://127.0.0.1:9",
    kokoroVoicesDir: voicesDir, offline: true, fetchFn: noFetch().fn, log: (l) => logs1.push(l),
  });
  assert.equal(r1.modelFile, "onnx/model.onnx");
  assert.ok(r1.files.includes("onnx/model.onnx_data"));
  assert.equal(r1.sha256, sha256(Buffer.from("m1")));
  assert.ok(logs1.includes("local model, hashes not checked"));

  const d2 = tmp();
  writeDir(d2, {
    "config.json": Buffer.from("{}"),
    "tokenizer.json": Buffer.from("{}"),
    "tokenizer_config.json": Buffer.from("{}"),
    "custom.onnx": Buffer.from("m2"),
  });
  const r2 = await resolveKokoro({
    spec: d2, dtype: "fp32", manifest, cacheDir: tmp(), endpoint: "http://127.0.0.1:9",
    kokoroVoicesDir: voicesDir, offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.equal(r2.modelFile, "custom.onnx");

  const dTwo = tmp();
  writeDir(dTwo, {
    "config.json": Buffer.from("{}"),
    "tokenizer.json": Buffer.from("{}"),
    "tokenizer_config.json": Buffer.from("{}"),
    "a.onnx": Buffer.from("a"),
    "b.onnx": Buffer.from("b"),
  });
  await assert.rejects(
    resolveKokoro({
      spec: dTwo, dtype: "fp32", manifest, cacheDir: tmp(), endpoint: "http://127.0.0.1:9",
      kokoroVoicesDir: voicesDir, offline: true, fetchFn: noFetch().fn,
    }),
    /a\.onnx.*b\.onnx/,
  );

  const dMiss = tmp();
  writeDir(dMiss, { "config.json": Buffer.from("{}"), "custom.onnx": Buffer.from("m") });
  await assert.rejects(
    resolveKokoro({
      spec: dMiss, dtype: "fp32", manifest, cacheDir: tmp(), endpoint: "http://127.0.0.1:9",
      kokoroVoicesDir: voicesDir, offline: true, fetchFn: noFetch().fn,
    }),
    /tokenizer\.json/,
  );
});

test("resolveKokoro stops on missing voice in both repo/local and package", async () => {
  const manifest = makeKokoroManifest("http://127.0.0.1:9", "http://127.0.0.1:9");
  const d = tmp();
  writeDir(d, {
    "config.json": Buffer.from("{}"),
    "tokenizer.json": Buffer.from("{}"),
    "tokenizer_config.json": Buffer.from("{}"),
    "custom.onnx": Buffer.from("m"),
  });
  await assert.rejects(
    resolveKokoro({
      spec: d, dtype: "fp32", voices: "af_nope", manifest, cacheDir: tmp(),
      endpoint: "http://127.0.0.1:9", kokoroVoicesDir: makeFakeVoicesDir(["af_heart"]), offline: true,
    }),
    /af_nope.*af_heart/,
  );
});

test("resolveKokoro detects damaged pinned file in cache and --models, and cleans .part on bad download", async () => {
  const badSrv = await startServer((req, res) => {
    res.writeHead(200);
    res.end(Buffer.from("truncated"));
  });
  try {
    const manifest = makeKokoroManifest(badSrv.url, badSrv.url);
    const cacheDir = tmp();
    await assert.rejects(
      resolveKokoro({
        spec: "kokoro-v1.0", dtype: "fp32", manifest, cacheDir, endpoint: badSrv.url,
        kokoroVoicesDir: makeFakeVoicesDir(), offline: false,
      }),
      /wrong size.*kokoro-v1\.0\/kokoro-v1\.0\.onnx/,
    );
    assert.equal(walkFiles(cacheDir).filter((f) => f.endsWith(".part")).length, 0);

    const modelsDir = tmp();
    writeDir(path.join(modelsDir, "kokoro-v1.0"), KOKORO_FILES);
    const tampered = path.join(modelsDir, "kokoro-v1.0", "config.json");
    const b = Buffer.from(KOKORO_FILES["config.json"]);
    b[0] ^= 0xff;
    fs.writeFileSync(tampered, b);
    await assert.rejects(
      resolveKokoro({
        spec: "kokoro-v1.0", dtype: "fp32", manifest, modelsDir, cacheDir: tmp(),
        endpoint: "http://127.0.0.1:9", kokoroVoicesDir: makeFakeVoicesDir(), offline: true, fetchFn: noFetch().fn,
      }),
      /damaged: config\.json/,
    );
  } finally {
    await badSrv.close();
  }
});

test("availableKokoroDtypesInFiles parses onnx/model suffixes", () => {
  assert.deepEqual(availableKokoroDtypesInFiles([
    "onnx/model.onnx",
    "onnx/model_fp16.onnx",
    "onnx/model_quantized.onnx",
    "onnx/model_q4f16.onnx",
  ]), ["fp16", "fp32", "q4f16", "q8"]);
});

test("resolveKokoro cached repo model works offline and detects a damaged byte", async () => {
  const hfSrv = await startServer(hfHandler({ repo: "acme/kokoro-repo", files: KOKORO_REPO_FILES }));
  try {
    const manifest = makeKokoroManifest("http://127.0.0.1:9", hfSrv.url);
    const cacheDir = tmp();
    const voicesDir = makeFakeVoicesDir(["af_heart", "bm_george"]);
    const first = await resolveKokoro({
      spec: "kokoro-82m-v1.0", dtype: "q8", voices: "bm_george,af_heart", manifest, cacheDir,
      endpoint: hfSrv.url, kokoroVoicesDir: voicesDir, offline: false, log: () => undefined,
    });
    assert.deepEqual(first.voices, ["bm_george", "af_heart"]);
    assert.deepEqual(first.voiceFiles.map((v) => v.voice), ["bm_george", "af_heart"]);

    const nf = noFetch();
    const offline = await resolveKokoro({
      spec: "kokoro-82m-v1.0", dtype: "q8", voices: "af_heart,bm_george", manifest, cacheDir,
      endpoint: hfSrv.url, kokoroVoicesDir: voicesDir, offline: true, fetchFn: nf.fn,
    });
    assert.equal(nf.calls(), 0);
    assert.equal(offline.modelFile, "onnx/model_quantized.onnx");
    assert.deepEqual(offline.missing, []);
    assert.equal(offline.sha256, sha256(KOKORO_REPO_FILES["onnx/model_quantized.onnx"]));

    const cached = path.join(cacheDir, first.folderName, "onnx/model_quantized.onnx");
    const bad = Buffer.from(fs.readFileSync(cached));
    bad[0] ^= 0xff;
    fs.writeFileSync(cached, bad);
    await assert.rejects(
      resolveKokoro({
        spec: "kokoro-82m-v1.0", dtype: "q8", voices: "af_heart", manifest, cacheDir,
        endpoint: hfSrv.url, kokoroVoicesDir: voicesDir, offline: true, fetchFn: noFetch().fn,
      }),
      /cached file is damaged/,
    );
  } finally {
    await hfSrv.close();
  }
});

test("resolveKokoro stops when the type is not in the repo file list", async () => {
  const entries = hfTree(KOKORO_REPO_FILES);
  const hfSrv = await startServer(hfHandler({ repo: "acme/kokoro-repo", entries }));
  try {
    const manifest = makeKokoroManifest("http://127.0.0.1:9", hfSrv.url);
    await assert.rejects(
      resolveKokoro({
        spec: "kokoro-82m-v1.0", dtype: "fp16", manifest, cacheDir: tmp(),
        endpoint: hfSrv.url, kokoroVoicesDir: makeFakeVoicesDir(["af_heart"]), offline: false,
        log: () => undefined,
      }),
      (e) => /onnx\/model_fp16\.onnx/.test(e.message) && /fp32/.test(e.message) && /q8/.test(e.message),
    );
  } finally {
    await hfSrv.close();
  }
});

test("fetchFromLinks falls back on 404 or wrong hash, supports per-link bytes/sha256, and names all hosts on total failure", async () => {
  const payloadA = Buffer.from("variant-a-bytes");
  const payloadB = Buffer.from("variant-b-different-size");
  let mode = "404-then-ok";
  const srvA = await startServer((req, res) => {
    if (mode === "404-then-ok") { res.writeHead(404); res.end("missing"); return; }
    if (mode === "bad-then-ok") { res.writeHead(200); res.end("wrong"); return; }
    res.writeHead(500); res.end("err");
  });
  const srvB = await startServer((req, res) => {
    if (mode === "all-fail") { res.writeHead(502); res.end("down"); return; }
    res.writeHead(200); res.end(payloadB);
  });
  try {
    const fileSpec = {
      path: "vi.tzf.gz",
      bytes: payloadA.length,
      sha256: sha256(payloadA),
      links: [
        `${srvA.url}/vi.tzf.gz`,
        { url: `${srvB.url}/vi.tzf.gz`, bytes: payloadB.length, sha256: sha256(payloadB) },
      ],
    };
    const c1 = tmp();
    const r1 = await fetchFromLinks({
      cacheRoot: c1, cacheTarget: path.join(c1, "vi.tzf.gz"), fileSpec, endpoint: srvB.url, token: "hf_tok", label: "vi/vi.tzf.gz",
    });
    assert.equal(r1.sha256, sha256(payloadB));
    assert.equal(srvA.requests[0].auth, undefined);
    assert.equal(srvB.requests[0].auth, "Bearer hf_tok");

    // Second offline read accepts variant B hash with 0 network requests.
    const r1Off = await fetchFromLinks({
      cacheRoot: c1, cacheTarget: path.join(c1, "vi.tzf.gz"), fileSpec, endpoint: srvB.url, offline: true, fetchFn: noFetch().fn, label: "vi/vi.tzf.gz",
    });
    assert.equal(r1Off.sha256, sha256(payloadB));

    mode = "bad-then-ok";
    const c2 = tmp();
    const r2 = await fetchFromLinks({
      cacheRoot: c2, cacheTarget: path.join(c2, "vi.tzf.gz"), fileSpec, endpoint: srvB.url, label: "vi/vi.tzf.gz",
    });
    assert.equal(r2.sha256, sha256(payloadB));
    assert.equal(walkFiles(c2).filter((f) => f.endsWith(".part")).length, 0);

    mode = "all-fail";
    const c3 = tmp();
    await assert.rejects(
      fetchFromLinks({
        cacheRoot: c3, cacheTarget: path.join(c3, "vi.tzf.gz"), fileSpec, endpoint: srvB.url, label: "vi/vi.tzf.gz",
      }),
      (e) => e.message.includes(new URL(srvA.url).host) && e.message.includes(new URL(srvB.url).host),
    );
    assert.equal(walkFiles(c3).filter((f) => f.endsWith(".part")).length, 0);
  } finally {
    await srvA.close();
    await srvB.close();
  }
});

test("resolveOwnModel supports tinyasr file/link, kitten folder, pocket folder, and rejects bad inputs", async () => {
  const m = makeManifest();
  const tokA = Buffer.from('{"tok":1}');
  const tokB = Buffer.from('{"cfg":1}');
  m.entries = [{
    id: "kitten-nano-en", kind: "tts", runtime: "kitten", languages: ["en"],
    files: [
      { role: "tokenizer", path: "tokenizer.json", bytes: tokA.length, sha256: sha256(tokA), links: ["http://127.0.0.1:9/t.json"] },
      { role: "tokenizerConfig", path: "tokenizer_config.json", bytes: tokB.length, sha256: sha256(tokB), links: ["http://127.0.0.1:9/tc.json"] },
    ],
  }];

  const tzDir = tmp();
  const tzFile = path.join(tzDir, "my-vi.tzf.gz");
  fs.writeFileSync(tzFile, Buffer.from("tiny-bytes"));
  const ownTz = await resolveOwnModel({
    spec: tzFile, kind: "stt", runtime: "tinyasr", languages: ["vi"], manifest: m,
    cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.equal(ownTz.id, "my-vi");
  assert.equal(ownTz.filesMap.model.sha256, sha256(Buffer.from("tiny-bytes")));

  const kDir = tmp();
  writeDir(kDir, {
    "voice.onnx": Buffer.from("ko"), "speakers.npz": Buffer.from("kn"),
    "tokenizer.json": tokA, "tokenizer_config.json": tokB,
  });
  const ownK = await resolveOwnModel({
    spec: kDir, kind: "tts", runtime: "kitten", languages: ["en"], manifest: m,
    cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.deepEqual(Object.keys(ownK.filesMap).sort(), ["model", "tokenizer", "tokenizerConfig", "voices"]);

  const pDir = tmp();
  writeDir(pDir, { "m.onnx": Buffer.from("po"), "g2p.js": Buffer.from("g"), "en_lexicon.js": Buffer.from("l") });
  const ownP = await resolveOwnModel({
    spec: pDir, kind: "tts", runtime: "pocket", languages: ["vi"], manifest: m,
    cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.deepEqual(Object.keys(ownP.filesMap).sort(), ["g2p", "lexicon", "model"]);

  const twoOnnx = tmp();
  writeDir(twoOnnx, { "a.onnx": Buffer.from("a"), "b.onnx": Buffer.from("b"), "g2p.js": Buffer.from("g") });
  await assert.rejects(
    resolveOwnModel({
      spec: twoOnnx, kind: "tts", runtime: "pocket", languages: ["vi"], manifest: m,
      cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
    }),
    /a\.onnx.*b\.onnx/,
  );

  await assert.rejects(
    resolveOwnModel({
      spec: "https://example.test/m.onnx", kind: "tts", runtime: "pocket", languages: ["vi"], manifest: m,
      cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
    }),
    /needs a local folder/,
  );

  await assert.rejects(
    resolveOwnModel({
      spec: tzFile, kind: "stt", runtime: "bogus", languages: ["vi"], manifest: m,
      cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
    }),
    /transformers.*tinyasr.*kokoro.*kitten.*pocket/,
  );
});

test("resolveLinkUrl rewrites huggingface.co to HF_ENDPOINT and preserves other hosts", () => {
  assert.deepEqual(
    resolveLinkUrl("https://huggingface.co/org/repo/resolve/main/a.bin", "https://mirror.test/hf"),
    { url: "https://mirror.test/org/repo/resolve/main/a.bin", isHf: true },
  );
  assert.deepEqual(
    resolveLinkUrl("https://raw.githubusercontent.com/a/b/c", "https://mirror.test"),
    { url: "https://raw.githubusercontent.com/a/b/c", isHf: false },
  );
});

test("readOrInitIndex reads an old index.json without stt/tts/runtimes", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({
    version: 1,
    models: { "tiny-q8": { folder: "tiny-q8", dtype: "q8" } },
    vad: { file: "silero-vad/silero_vad_v5.onnx" },
  }));
  const idx = readOrInitIndex(dir);
  assert.equal(idx.models["tiny-q8"].folder, "tiny-q8");
  assert.equal(idx.vad.file, "silero-vad/silero_vad_v5.onnx");
  writeListIndex(dir, {
    whisperEntries: [],
    vad: idx.vad,
    kokoroEntry: null,
    stt: [{ id: "tinyasr-vi", runtime: "tinyasr", folder: "tinyasr-vi", languages: ["vi"], files: {} }],
    tts: [],
    runtimes: { tinyasr: { engine: "runtimes/tinyasr/tinyasr.wasm", sha256: "a".repeat(64) } },
  });
  const next = readOrInitIndex(dir);
  assert.equal(next.models["tiny-q8"].folder, "tiny-q8");
  assert.equal(next.stt[0].id, "tinyasr-vi");
  assert.equal(next.runtimes.tinyasr.sha256, "a".repeat(64));
  fs.mkdirSync(path.join(dir, "tinyasr-vi"));
  const found = findLocalListEntryDir(dir, "tinyasr-vi", "stt");
  assert.equal(found.fromIndex, true);
  assert.equal(found.folder, "tinyasr-vi");
});

test("resolveTinyAsrEngine and resolveListEntry verify a tinyasr model from the cache with 0 requests", async () => {
  const wasm = Buffer.from("tinyasr-wasm");
  const pack = Buffer.from("vi-pack");
  const m = makeManifest();
  m.runtimes = {
    tinyasr: { engine: { path: "tinyasr.wasm", bytes: wasm.length, sha256: sha256(wasm), links: ["http://127.0.0.1:9/tinyasr.wasm"] } },
  };
  m.entries = [{
    id: "tinyasr-vi", kind: "stt", runtime: "tinyasr", languages: ["vi"],
    files: [{ role: "model", path: "vi.tzf.gz", bytes: pack.length, sha256: sha256(pack), links: ["http://127.0.0.1:9/vi.tzf.gz"] }],
  }];
  const cacheDir = tmp();
  const missing = await resolveTinyAsrEngine({
    manifest: m, modelsDir: null, cacheDir, offline: true, endpoint: "http://127.0.0.1:9", token: null, fetchFn: noFetch().fn,
  });
  assert.equal(missing.missing.length, 1);
  writeDir(path.join(cacheDir, "runtimes", "tinyasr"), { "tinyasr.wasm": wasm });
  writeDir(path.join(cacheDir, "tinyasr-vi"), { "vi.tzf.gz": pack });
  const engine = await resolveTinyAsrEngine({
    manifest: m, modelsDir: null, cacheDir, offline: true, endpoint: "http://127.0.0.1:9", token: null, fetchFn: noFetch().fn,
  });
  assert.equal(engine.rel, "runtimes/tinyasr/tinyasr.wasm");
  assert.equal(engine.sha256, sha256(wasm));
  const entry = await resolveListEntry({
    entry: m.entries[0], modelsDir: null, cacheDir, offline: true, endpoint: "http://127.0.0.1:9", token: null, fetchFn: noFetch().fn,
  });
  assert.equal(entry.filesMap.model.sha256, sha256(pack));
  assert.equal(entry.missing.length, 0);
});

test("listModelsData and formatModelsTable list every entry and the GPL note", () => {
  const m = makeManifest();
  m.entries = [
    { id: "a", kind: "stt", runtime: "tinyasr", languages: ["en"], licence: "Apache-2.0", files: [{ bytes: 2048 }] },
    { id: "b", kind: "tts", runtime: "kitten", languages: ["en", "vi"], licence: "Apache-2.0", notes: "eSpeak NG (GPL-3.0)", files: [{ bytes: 1024 * 1024 }] },
    { id: "tiny-q8", kind: "stt", runtime: "transformers", languages: ["en"], licence: "MIT", ref: "models.tiny-q8" },
    { id: "kokoro-v1.0", kind: "tts", runtime: "kokoro", languages: ["en"], licence: "Apache-2.0", files: [{ bytes: 325536041 }] },
    { id: "whisper-base.en", kind: "stt", runtime: "transformers", languages: ["en"], licence: "MIT", files: [{ bytes: 81131503 }] },
  ];
  const rows = listModelsData(m);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b", "tiny-q8", "kokoro-v1.0", "whisper-base.en"]);
  assert.equal(rows[0].bytes, 2048);
  assert.equal(rows[1].notes, "eSpeak NG (GPL-3.0)");
  const expectedTiny = Object.values(FILES).reduce((sum, b) => sum + b.length, 0);
  assert.equal(rows[2].bytes, expectedTiny);
  const table = formatModelsTable(rows);
  assert.match(table, /a\s+stt\s+tinyasr\s+en\s+2 KB\s+Apache-2\.0/);
  assert.match(table, /b\s+tts\s+kitten\s+en,vi\s+1\.0 MB\s+Apache-2\.0/);
  assert.match(table, /kokoro-v1\.0\s+tts\s+kokoro\s+en\s+325\.5 MB\s+Apache-2\.0/);
  assert.match(table, /whisper-base\.en\s+stt\s+transformers\s+en\s+81\.1 MB\s+MIT/);
  assert.match(table, /eSpeak NG \(GPL-3\.0\)/);
});

test("parseLanguages rejects an empty language code part", () => {
  assert.deepEqual(parseLanguages("en,vi"), ["en", "vi"]);
  assert.throws(() => parseLanguages("en,,vi"), (e) => e.isUsageError && /empty language code/.test(e.message));
  assert.throws(() => parseLanguages("en,"), (e) => e.isUsageError && /empty language code/.test(e.message));
  assert.throws(() => parseLanguages(",en"), (e) => e.isUsageError && /empty language code/.test(e.message));
});

test("own model file names are made URL-safe and keep their extension", async () => {
  const m = makeManifest();
  const tzDir = tmp();
  writeDir(tzDir, { "a#b?c%20d.tzf.gz": Buffer.from("tiny-bytes") });
  const tzFile = path.join(tzDir, "a#b?c%20d.tzf.gz");
  const ownTz = await resolveOwnModel({
    spec: tzFile, kind: "stt", runtime: "tinyasr", languages: ["vi"], manifest: m,
    cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.equal(ownTz.filesMap.model.path, "a-b-c-20d.tzf.gz");
  assert.equal(ownTz.fileResults[0].srcPath, tzFile);

  const url = "https://example.test/a%20b.tzf.gz";
  const cacheDir = tmp();
  const folder = ownUrlCacheFolder(deriveOwnId(url), url);
  writeDir(path.join(cacheDir, folder), { "a-20b.tzf.gz": Buffer.from("link-bytes") });
  const ownLink = await resolveOwnModel({
    spec: url, kind: "stt", runtime: "tinyasr", languages: ["vi"], manifest: m,
    cacheDir, endpoint: "https://huggingface.co", offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.equal(ownLink.filesMap.model.path, "a-20b.tzf.gz");
  assert.equal(ownLink.missing.length, 0);

  m.entries = [{
    id: "kitten-nano-en", kind: "tts", runtime: "kitten", languages: ["en"],
    files: [
      { role: "tokenizer", path: "tokenizer.json", bytes: 9, sha256: sha256(Buffer.from('{"tok":1}')), links: ["http://127.0.0.1:9/t.json"] },
      { role: "tokenizerConfig", path: "tokenizer_config.json", bytes: 9, sha256: sha256(Buffer.from('{"cfg":1}')), links: ["http://127.0.0.1:9/tc.json"] },
    ],
  }];
  const kDir = tmp();
  writeDir(kDir, {
    "voice#1.onnx": Buffer.from("ko"), "speakers?1.npz": Buffer.from("kn"),
    "tokenizer.json": Buffer.from('{"tok":1}'), "tokenizer_config.json": Buffer.from('{"cfg":1}'),
  });
  const ownK = await resolveOwnModel({
    spec: kDir, kind: "tts", runtime: "kitten", languages: ["en"], manifest: m,
    cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.equal(ownK.filesMap.model.path, "voice-1.onnx");
  assert.equal(ownK.filesMap.voices.path, "speakers-1.npz");
  assert.equal(ownK.filesMap.tokenizer.path, "tokenizer.json");

  const pDir = tmp();
  writeDir(pDir, { "m#odel.onnx": Buffer.from("po"), "g2p.js": Buffer.from("g") });
  const ownP = await resolveOwnModel({
    spec: pDir, kind: "tts", runtime: "pocket", languages: ["vi"], manifest: m,
    cacheDir: tmp(), endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: () => undefined,
  });
  assert.equal(ownP.filesMap.model.path, "m-odel.onnx");
  assert.equal(ownP.filesMap.g2p.path, "g2p.js");
});

