import { describe, expect, it, vi } from "vitest";
import { installFetchGuard } from "./fetch-guard.js";

function scope() {
  const real = vi.fn(() => Promise.resolve(new Response("ok")));
  const s = { fetch: real as unknown as typeof fetch, location: { href: "https://shop.test/assets/kokoro-worker.js" } };
  return { s, real, guard: installFetchGuard(s) };
}

describe("installFetchGuard", () => {
  it("G1 refuses another host and never calls the real fetch", async () => {
    const { s, real } = scope();
    await expect(s.fetch("https://huggingface.co/x/voices/af_heart.bin")).rejects.toThrow("blocked request to huggingface.co");
    expect(real).not.toHaveBeenCalled();
  });
  it("G2 allows the own origin, relative addresses, blob: and data:", async () => {
    const { s, real } = scope();
    await s.fetch("/web-agent-whisper/models/models.json");
    await s.fetch("https://shop.test/x");
    await s.fetch("data:text/plain,hi");
    await s.fetch("blob:https://shop.test/1234");
    expect(real).toHaveBeenCalledTimes(4);
  });
  it("G3 allow() adds the origin of a model folder on another host", async () => {
    const { s, real, guard } = scope();
    guard.allow("https://cdn.shop.test/models/");
    await s.fetch("https://cdn.shop.test/models/models.json");
    await expect(s.fetch("https://cdn2.shop.test/")).rejects.toThrow("blocked request to cdn2.shop.test");
    expect(real).toHaveBeenCalledTimes(1);
  });
  it("G4 rewrite() sends the voice address to our folder", async () => {
    const { s, real, guard } = scope();
    guard.rewrite("https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/", "/m/kokoro-v1.0/voices/");
    await s.fetch("https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/af_heart.bin");
    expect(real).toHaveBeenCalledWith("https://shop.test/m/kokoro-v1.0/voices/af_heart.bin", undefined);
  });
  it("G5 a Request object and a URL object are checked too", async () => {
    const { s } = scope();
    await expect(s.fetch(new Request("https://evil.test/a"))).rejects.toThrow("evil.test");
    await expect(s.fetch(new URL("https://evil.test/b"))).rejects.toThrow("evil.test");
  });
});
