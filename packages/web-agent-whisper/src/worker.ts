import { guard, stall } from "./worker-guard.js"; // FIRST import: the fetch guard and limit
import { createWorkerHandler } from "./worker-core.js";
import type { TransformersLib, WorkerRequest, WorkerResponse } from "./types.js";

// The DOM lib types `self` as Window; a dedicated worker has these two members.
const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(msg: WorkerResponse): void;
};

stall.onBytes = () => scope.postMessage({ type: "alive" });

const handle = createWorkerHandler(
  async () =>
    (await import(/* webpackChunkName: "transformers" */ "@huggingface/transformers")) as unknown as TransformersLib,
  (msg) => scope.postMessage(msg),
  globalThis.fetch,
  {
    stalled: () => stall.tripped(),
    setVisible: (v) => stall.setVisible(v),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  },
);

scope.onmessage = (ev) => {
  if (ev.data.type === "load") {
    guard.allow(ev.data.modelUrl);
    guard.allow(ev.data.wasmUrl);
  }
  void handle(ev.data);
};
