import { afterEach, describe, expect, it, vi } from "vitest";

const guardedAtImport: Record<string, boolean> = {};
let stub: ReturnType<typeof vi.fn>;

async function boot(file: "./worker.js" | "./vad-worker.js" | "./kokoro-worker.js") {
  vi.resetModules();
  stub = vi.fn(() => Promise.resolve(new Response("{}")));
  vi.stubGlobal("fetch", stub);
  (globalThis as unknown as { onmessage: unknown }).onmessage = null;
  vi.doMock("onnxruntime-web", () => {
    guardedAtImport.ort = globalThis.fetch !== stub; // runs when vad-worker.ts imports ORT
    return { env: { wasm: {} } };
  });
  await import(file);
}

afterEach(() => vi.unstubAllGlobals());

describe.each(["./worker.js", "./vad-worker.js", "./kokoro-worker.js"] as const)("%s", (file) => {
  it("W1 refuses a request to another host, and the real fetch is not called", async () => {
    await boot(file);
    await expect(fetch("https://huggingface.co/onnx-community/x.bin")).rejects.toThrow("blocked request to huggingface.co");
    expect(stub).not.toHaveBeenCalled();
  });
  it("W2 allows the model folder of the load message", async () => {
    await boot(file);
    await fetch(`${location.origin}/web-agent-whisper/models/models.json`);
    expect(stub).toHaveBeenCalledTimes(1);
  });
});

it("W3 the Silero worker imports ORT after the guard is in place", async () => {
  delete guardedAtImport.ort;
  await boot("./vad-worker.js");
  expect(guardedAtImport.ort).toBe(true);
});
