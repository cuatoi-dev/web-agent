import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { makeNpy, makeZip, voicesNpz } from "./kitten-fakes.test-helpers.js";
import { readVoicesNpz } from "./npz.js";

describe("readVoicesNpz", () => {
  it("reads stored and deflated .npy entries as float32 arrays", async () => {
    const zip = await voicesNpz();
    const stored = await readVoicesNpz(zip, () => Promise.reject(new Error("no inflate needed")));
    expect(Object.keys(stored).sort()).toEqual(["danny", "serena"]);
    expect(stored.serena.length).toBe(510 * 256);
    expect(stored.serena[0]).toBe(1);
    expect(stored.danny[5]).toBe(2);
  });

  it("uses the inflate function for a deflated entry", async () => {
    const npy = makeNpy(510, 256, () => 7);
    const deflated = new Uint8Array(deflateRawSync(npy));
    const zip = await makeZip({ "serena.npy": npy }, () => Promise.resolve(deflated));
    const got = await readVoicesNpz(zip, () => Promise.resolve(npy));
    expect(got.serena[0]).toBe(7);
  });

  it("rejects a file that is not a zip, and an array of the wrong shape", async () => {
    await expect(readVoicesNpz(new Uint8Array(100), (d) => Promise.resolve(d))).rejects.toThrow("not a zip file");
    const wrongShape = await makeZip({ "serena.npy": makeNpy(2, 256) });
    await expect(readVoicesNpz(wrongShape, (d) => Promise.resolve(d))).rejects.toThrow("not a float32 array of [510, 256]");
    const wrongType = await makeZip({ "serena.npy": makeNpy(510, 256) });
    const bytes = wrongType.slice();
    const at = bytes.indexOf(0x3c); // '<f4' in the header
    bytes[at + 1] = "i".charCodeAt(0);
    await expect(readVoicesNpz(bytes, (d) => Promise.resolve(d))).rejects.toThrow("not a float32 array of [510, 256]");
  });
});
