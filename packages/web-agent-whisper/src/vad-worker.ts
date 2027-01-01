import { guard } from "./worker-guard.js"; // FIRST import: the fetch guard
import * as ort from "onnxruntime-web";
import { createVadHandler } from "./vad-core.js";
import type { VadOrtLib, VadWorkerRequest, VadWorkerResponse } from "./types.js";

// The DOM lib types `self` as Window; a dedicated worker has these two members.
const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<VadWorkerRequest>) => void) | null;
  postMessage(msg: VadWorkerResponse): void;
};

const lib = ort as VadOrtLib;
const handle = createVadHandler(
  () => Promise.resolve(lib),
  (msg) => scope.postMessage(msg),
);

// One message at a time, so frames stay in order.
let chain: Promise<void> = Promise.resolve();
scope.onmessage = (ev) => {
  if (ev.data.type === "load") {
    guard.allow(ev.data.modelUrl);
    guard.allow(ev.data.wasmUrl);
  }
  chain = chain.then(() => handle(ev.data));
};
