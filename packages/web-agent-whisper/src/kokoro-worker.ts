import { guard, stall } from "./worker-guard.js"; // FIRST import: the fetch guard and limit
import { createKokoroHandler } from "./kokoro-worker-core.js";
import { sha256Hex } from "./cached-fetch.js";
import type { KokoroLibs, KokoroRequest, KokoroResponse } from "./kokoro.types.js";

// The DOM lib types `self` as Window; a dedicated worker has these members.
const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<KokoroRequest>) => void) | null;
  postMessage(msg: KokoroResponse, transfer?: Transferable[]): void;
  isSecureContext: boolean;
};

stall.onBytes = () => scope.postMessage({ type: "alive" });

const handle = createKokoroHandler({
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
  rewrite: (from, to) => guard.rewrite(from, to),
  // Literal specifiers, one chunk name: the libraries load only after "load" has set the guard.
  loadLibs: async () => {
    const [transformers, ort, kokoro] = (await Promise.all([
      import(/* webpackChunkName: "kokoro" */ "@huggingface/transformers"),
      import(/* webpackChunkName: "kokoro" */ "onnxruntime-web"),
      import(/* webpackChunkName: "kokoro" */ "kokoro-js"),
    ])) as [unknown, unknown, { KokoroTTS: unknown }];
    return {
      transformers: transformers as KokoroLibs["transformers"],
      ort: ort as KokoroLibs["ort"],
      KokoroTTS: kokoro.KokoroTTS as KokoroLibs["KokoroTTS"],
    };
  },
});

// Messages are handled in arrival order; createKokoroHandler chains the pieces itself.
scope.onmessage = (ev) => {
  void handle(ev.data);
};
