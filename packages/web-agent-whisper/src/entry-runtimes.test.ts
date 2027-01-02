import { describe, it, expect, afterAll } from "vitest";
import path from "path";

// esbuild checks `new TextEncoder().encode("") instanceof Uint8Array` at module load time; see
// entry-framework-agnostic.test.ts. Restore Node's Uint8Array before importing esbuild.
const origUint8Array = globalThis.Uint8Array;
const nodeUint8ArrayProto = Object.getPrototypeOf(new TextEncoder().encode("")) as { constructor: typeof Uint8Array };
globalThis.Uint8Array = nodeUint8ArrayProto.constructor;

/** Every bare package and every source file of this package that the graph of `entry` reaches. */
async function graphOf(entry: string): Promise<{ packages: string[]; files: string[] }> {
  const esbuild = (await import("esbuild")).default;
  const out = await esbuild.build({
    entryPoints: [path.resolve(__dirname, entry)],
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "browser",
    logLevel: "silent",
    plugins: [{
      name: "externals",
      setup(build) {
        build.onResolve({ filter: /^[^./]/ }, (args) => (args.kind === "entry-point" ? null : { path: args.path, external: true }));
      },
    }],
  });
  const packages = new Set<string>();
  for (const input of Object.values(out.metafile.inputs)) for (const i of input.imports) if (i.external) packages.add(i.path);
  const files = Object.keys(out.metafile.inputs).map((f) => path.relative(__dirname, path.resolve(process.cwd(), f)));
  return { packages: [...packages], files };
}

describe("runtime entries", () => {
  afterAll(() => {
    globalThis.Uint8Array = origUint8Array;
  });

  it("the `.` entry reaches no kokoro-js, no TinyASR, no Kokoro, no Kitten and no Pocket file", async () => {
    const g = await graphOf("./index.ts");
    expect(g.packages.filter((p) => p.startsWith("kokoro-js"))).toEqual([]);
    expect(
      g.files.filter((f) => f.startsWith("tinyasr") || f.startsWith("kitten") || f.startsWith("kokoro") || f.startsWith("pocket")),
    ).toEqual([]);
  }, 30_000);

  // Positive controls: the same detector finds them in the entries that hold them.
  it("each runtime entry reaches its engine", async () => {
    expect((await graphOf("./kokoro.ts")).files).toContain("kokoro-engine.ts");
    expect((await graphOf("./tinyasr/index.ts")).files).toContain(path.join("tinyasr", "engine.ts"));
    expect((await graphOf("./kitten/index.ts")).files).toContain(path.join("kitten", "engine.ts"));
    expect((await graphOf("./pocket/index.ts")).files).toContain(path.join("pocket", "engine.ts"));
  }, 30_000);
});
