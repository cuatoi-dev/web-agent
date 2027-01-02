import { guard, stall } from "./worker-guard.js"; // FIRST import: the fetch guard and limit
import * as ort from "onnxruntime-web";
import { createVadHandler } from "./vad-core.js";
import type { VadOrtLib, VadWorkerRequest, VadWorkerResponse } from "./types.js";

// The DOM lib types `self` as Window; a dedicated worker has these two members.
const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<VadWorkerRequest>) => void) | null;
  postMessage(msg: VadWorkerResponse): void;
};

stall.onBytes = () => scope.postMessage({ type: "alive" });

const lib = ort as VadOrtLib;
const handle = createVadHandler(
  () => Promise.resolve(lib),
  (msg) => scope.postMessage(msg),
  globalThis.fetch,
  { stalled: () => stall.tripped(), setVisible: (v) => stall.setVisible(v) },
);

// One message at a time, so frames stay in order.
let chain: Promise<void> = Promise.resolve();
scope.onmessage = (ev) => {
  if (ev.data.type === "visible") {
    void handle(ev.data); // outside the chain: stops or restarts the fetch timers while a load runs
    return;
  }
  if (ev.data.type === "load") {
    guard.allow(ev.data.modelUrl);
    guard.allow(ev.data.wasmUrl);
  }
  chain = chain.then(() => handle(ev.data));
};
