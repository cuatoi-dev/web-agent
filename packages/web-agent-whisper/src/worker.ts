import { createWorkerHandler } from "./worker-core.js";
import type { TransformersLib, WorkerRequest, WorkerResponse } from "./types.js";

// The DOM lib types `self` as Window; a dedicated worker has these two members.
const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(msg: WorkerResponse): void;
};

const handle = createWorkerHandler(
  async () =>
    (await import(/* webpackChunkName: "transformers" */ "@huggingface/transformers")) as unknown as TransformersLib,
  (msg) => scope.postMessage(msg),
);

scope.onmessage = (ev) => {
  void handle(ev.data);
};
