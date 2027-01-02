import { guard, stall } from "../worker-guard.js"; // FIRST import: the fetch guard and the fetch limit
import { sha256Hex } from "../cached-fetch.js";
import type { TinyasrRequest, TinyasrResponse } from "./tinyasr.types.js";
import { instantiateTinyasr } from "./wasm.js";
import { createTinyasrHandler } from "./worker-core.js";

// The DOM lib types `self` as Window; a dedicated worker has these members.
const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<TinyasrRequest>) => void) | null;
  postMessage(msg: TinyasrResponse): void;
  isSecureContext: boolean;
  close(): void;
};

const handle = createTinyasrHandler({
  // Read `fetch` at call time: it is the guarded one.
  fetch: (input, init) => fetch(input, init),
  caches: typeof caches === "undefined" ? null : caches,
  digest: scope.isSecureContext && typeof crypto !== "undefined" && crypto.subtle ? sha256Hex : null,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  stalled: () => stall.tripped(),
  setVisible: (visible) => stall.setVisible(visible),
  post: (msg) => scope.postMessage(msg),
  allow: (address) => guard.allow(address),
  gunzip: async (bytes) => new Uint8Array(
    await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
  ),
  instantiate: (bytes) => instantiateTinyasr(bytes, () => performance.now()),
  close: () => scope.close(),
});

stall.onBytes = () => scope.postMessage({ type: "alive" }); // every fetch, also a file outside the percent

scope.onmessage = (ev) => {
  void handle(ev.data);
};
