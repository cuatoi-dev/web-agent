import { guard, stall } from "../worker-guard.js"; // FIRST import: the fetch guard and limit
import { sha256Hex } from "../cached-fetch.js";
import type { KokoroOrtLib } from "../kokoro.types.js";
import type { PocketGlobals, PocketRequest, PocketResponse } from "./pocket.types.js";
import { createPocketHandler } from "./worker-core.js";

// The DOM lib types `self` as Window; a dedicated worker has these members.
const scope = self as unknown as PocketGlobals & {
  onmessage: ((ev: MessageEvent<PocketRequest>) => void) | null;
  postMessage(msg: PocketResponse, transfer?: Transferable[]): void;
  isSecureContext: boolean;
};

stall.onBytes = () => scope.postMessage({ type: "alive" });

const handle = createPocketHandler({
  // Read `fetch` at call time: it is the guarded one.
  fetch: (input, init) => fetch(input, init),
  caches: typeof caches === "undefined" ? null : caches,
  digest: scope.isSecureContext && typeof crypto !== "undefined" && crypto.subtle ? sha256Hex : null,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  stalled: () => stall.tripped(),
  setVisible: (v) => stall.setVisible(v),
  post: (msg, transfer) => scope.postMessage(msg, transfer ?? []),
  allow: (address) => guard.allow(address),
  // Text-rule files are sha256-checked first, then imported from their own-server address (never eval).
  importScript: async (url) => {
    await import(/* webpackIgnore: true */ url);
  },
  getGlobals: () => scope,
  // Literal specifier, one chunk name: ONNX Runtime loads only after "load" has set the guard.
  loadOrt: async () => {
    const ort = (await import(/* webpackChunkName: "pocket" */ "onnxruntime-web")) as unknown;
    return ort as KokoroOrtLib;
  },
});

// Messages are handled in arrival order; createPocketHandler chains the pieces itself.
scope.onmessage = (ev) => {
  void handle(ev.data);
};
