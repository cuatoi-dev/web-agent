import { guard, stall } from "../worker-guard.js"; // FIRST import: the fetch guard and limit
import { sha256Hex } from "../cached-fetch.js";
import { createKittenHandler } from "./worker-core.js";
import type { KittenLibs, KittenRequest, KittenResponse } from "./kitten.types.js";

// The DOM lib types `self` as Window; a dedicated worker has these members.
const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<KittenRequest>) => void) | null;
  postMessage(msg: KittenResponse, transfer?: Transferable[]): void;
  isSecureContext: boolean;
};

stall.onBytes = () => scope.postMessage({ type: "alive" });

const handle = createKittenHandler({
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
  // Literal specifiers, one chunk name: the libraries load only after "load" has set the guard.
  loadLibs: async () => {
    const [transformers, ort, kokoro] = (await Promise.all([
      import(/* webpackChunkName: "kitten" */ "@huggingface/transformers"),
      import(/* webpackChunkName: "kitten" */ "onnxruntime-web"),
      import(/* webpackChunkName: "kitten" */ "kokoro-js"),
    ])) as [unknown, unknown, { KokoroTTS: unknown }];
    return {
      transformers: transformers as KittenLibs["transformers"],
      ort: ort as KittenLibs["ort"],
      KokoroTTS: kokoro.KokoroTTS as KittenLibs["KokoroTTS"],
      inflate: async (data) =>
        new Uint8Array(
          await new Response(new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer(),
        ),
    };
  },
});

// Messages are handled in arrival order; createKittenHandler chains the pieces itself.
scope.onmessage = (ev) => {
  void handle(ev.data);
};
