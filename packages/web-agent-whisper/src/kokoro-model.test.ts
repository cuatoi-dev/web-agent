import { describe, expect, it, vi } from "vitest";
import { createModelFn, MAX_INPUT_IDS, TooLongError } from "./kokoro-model.js";

class T { constructor(public type: string, public data: unknown, public dims: readonly number[]) {} }
function session(inputNames: string[], outputNames: string[]) {
  return { inputNames, outputNames, run: vi.fn(() => Promise.resolve({ [outputNames[0]]: new T("float32", new Float32Array(3), [1, 3]) })), release: vi.fn(() => Promise.resolve(undefined)) };
}
const ids = (n: number) => new T("int64", new BigInt64Array(n), [1, n]);
const inputs = (n: number) => ({ input_ids: ids(n), style: new T("float32", new Float32Array(256), [1, 256]), speed: new T("float32", new Float32Array([1]), [1]) });

describe("createModelFn", () => {
  it.each([
    [["tokens", "style", "speed"], ["audio"], "tokens"],
    [["input_ids", "style", "speed"], ["waveform"], "input_ids"],
  ])("M1 %j feeds the ids under its own name", async (ins, outs, idName) => {
    const s = session(ins, outs);
    const fn = await createModelFn(s, T);
    const out = await fn(inputs(10));
    expect(Object.keys(s.run.mock.calls[0][0]).sort()).toEqual([idName, "speed", "style"].sort());
    expect(out.waveform).toBeInstanceOf(T);
  });
  it("M2 320 ids or more throw TooLongError and the session never runs", async () => {
    const s = session(["tokens", "style", "speed"], ["audio"]);
    const fn = await createModelFn(s, T);
    await expect(fn(inputs(MAX_INPUT_IDS))).rejects.toBeInstanceOf(TooLongError);
    await expect(fn(inputs(MAX_INPUT_IDS - 1))).resolves.toBeDefined();
    expect(s.run).toHaveBeenCalledTimes(1);
  });
  it("M3 other input names release the session and fail the load", async () => {
    const s = session(["input"], ["output"]); // for example the Silero file
    await expect(createModelFn(s, T)).rejects.toThrow("unknown inputs or outputs");
    expect(s.release).toHaveBeenCalled();
  });
});
