import { describe, it, expect, vi, afterEach } from "vitest";
import { createAgentSession } from "./controller.js";
import type { ToolProvider } from "./tools/tool-provider.js";
import type { CustomToolDef } from "./tools/build-tools.js";
import type { SkillRegistry } from "./skills/skill-registry.js";

interface RequestBody {
  model?: string;
  system?: string | { text?: string }[];
  tools?: { name: string }[];
  messages?: { role: string; content: unknown }[];
}

const textResp = (text: string) => ({
  id: "msg_x", type: "message", role: "assistant",
  content: [{ type: "text", text }],
  stop_reason: "end_turn", stop_sequence: null, model: "test-model",
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
});
function seqFetch(bodies: unknown[]) {
  let i = 0;
  return vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>().mockImplementation(() => {
    const b = bodies[Math.min(i, bodies.length - 1)];
    i++;
    return Promise.resolve(new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } }));
  });
}
const bodyOf = (f: ReturnType<typeof seqFetch>, call: number) =>
  JSON.parse(f.mock.calls[call][1]!.body as string) as RequestBody;
const systemText = (b: RequestBody) =>
  typeof b.system === "string" ? b.system : (b.system ?? []).map((s) => s.text ?? "").join("\n");
const toolNames = (f: ReturnType<typeof seqFetch>, call: number) =>
  (bodyOf(f, call).tools ?? []).map((t) => t.name);
const mkTool = (name: string): CustomToolDef => ({
  name, description: `Tool ${name}`, inputSchema: { type: "object", properties: {} },
  execute: vi.fn(() => Promise.resolve({ content: "ok" })),
});
const baseConfig = (fetchFn: typeof fetch) => ({
  persist: false, model: "test-model", endpointType: "anthropic" as const,
  baseURL: "http://localhost:9999/v1", fetch: fetchFn,
});
/** Resolves with `value` after 200 ms — the delay the acceptance criteria use. */
const after200 = <T>(value: T): Promise<T> =>
  new Promise<T>((resolve) => { setTimeout(() => resolve(value), 200); });
/** Rejects with `error` after 200 ms. */
const rejectAfter200 = (error: Error): Promise<never> =>
  new Promise<never>((_, reject) => { setTimeout(() => reject(error), 200); });
/** The promise's value, or the rejection reason. */
const settled = <T>(p: Promise<T>): Promise<unknown> => p.then(() => undefined, (e: unknown) => e);

describe("send() waits for the start-up load", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("first request has the tool of a toolProviders entry that loads after 200 ms", async () => {
    const f = seqFetch([textResp("ok")]);
    const provider: ToolProvider = {
      name: "slow", required: false,
      load: () => after200([mkTool("slow_tool")]),
    };
    const session = createAgentSession({ ...baseConfig(f), toolProviders: [provider] });
    await session.send([{ type: "text", text: "hi" }]);
    expect(toolNames(f, 0)).toContain("slow_tool");
  });

  it("first request's # Skills section has the skill of a skillRegistry that lists after 200 ms", async () => {
    const f = seqFetch([textResp("ok")]);
    const registry: SkillRegistry = {
      list: () => after200([{ name: "reg_skill", description: "From the registry", definition: "Do it.", command: true }]),
      get: () => Promise.resolve(undefined),
    };
    const session = createAgentSession({ ...baseConfig(f), skillRegistry: registry });
    await session.send([{ type: "text", text: "hi" }]);
    const sys = systemText(bodyOf(f, 0));
    expect(sys).toContain("# Skills");
    const skills = sys.slice(sys.indexOf("# Skills")).split(/\n# /)[0];
    expect(skills).toContain("- reg_skill — From the registry");
  });

  it("a required provider failure rejects a send() made while the load is pending with the same error object", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const f = seqFetch([textResp("ok")]);
    const provider: ToolProvider = {
      name: "broken", required: true,
      load: () => rejectAfter200(new Error("down")),
    };
    const session = createAgentSession({ ...baseConfig(f), toolProviders: [provider] });
    const sending = settled(session.send([{ type: "text", text: "hi" }]));
    const initError = await settled(session.initPromise);
    expect(initError).toBeInstanceOf(Error);
    expect(await sending).toBe(initError);
    expect(f).not.toHaveBeenCalled();
    expect(session.getState().messages).toHaveLength(0);
  });

  it("a required: false provider failure lets the turn run without its tools", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = seqFetch([textResp("ok")]);
    const provider: ToolProvider = {
      name: "optional_bad", required: false,
      load: () => rejectAfter200(new Error("down")),
    };
    const session = createAgentSession({ ...baseConfig(f), toolProviders: [provider] });
    await session.send([{ type: "text", text: "hi" }]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(session.getState().toolSourceFailures.map((x) => x.name)).toEqual(["optional_bad"]);
    expect(session.getState().error).toBeUndefined();
  });

  it("updateConfig() with a slow new toolProviders list is awaited by the next send()", async () => {
    const oldDispose = vi.fn();
    const oldProvider: ToolProvider = {
      name: "old", required: false,
      load: () => after200([mkTool("old_tool")]),
      dispose: oldDispose,
    };
    const newProvider: ToolProvider = {
      name: "new", required: false,
      load: () => after200([mkTool("new_tool")]),
    };
    const f = seqFetch([textResp("ok")]);
    const session = createAgentSession({ ...baseConfig(f), toolProviders: [oldProvider] });
    await session.initPromise;
    session.updateConfig({ toolProviders: [newProvider] });
    await session.send([{ type: "text", text: "hi" }]);
    expect(oldDispose).toHaveBeenCalledTimes(1);
    expect(toolNames(f, 0)).toContain("new_tool");
    expect(toolNames(f, 0)).not.toContain("old_tool");
  });

  it("two send() calls in the startup window both run, in call order", async () => {
    const f = seqFetch([textResp("one"), textResp("two")]);
    const provider: ToolProvider = {
      name: "slow", required: false,
      load: () => after200([mkTool("slow_tool")]),
    };
    const session = createAgentSession({ ...baseConfig(f), toolProviders: [provider] });
    const a = session.send([{ type: "text", text: "first message" }]);
    const b = session.send([{ type: "text", text: "second message" }]);
    await Promise.all([a, b]);
    const msgs = session.getState().messages;
    expect(msgs.filter((m) => m.role === "user").map((m) => m.text)).toEqual(["first message", "second message"]);
    expect(msgs.filter((m) => m.role === "assistant").map((m) => m.text)).toEqual(["one", "two"]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("a send() after the load is done does not wait", async () => {
    let ticks = 0;
    let spinning = true;
    let fetchTick = -1;
    const f = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>().mockImplementation(() => {
      if (fetchTick === -1) fetchTick = ticks;
      return Promise.resolve(new Response(JSON.stringify(textResp("ok")), { status: 200, headers: { "Content-Type": "application/json" } }));
    });
    const session = createAgentSession(baseConfig(f));
    await session.initPromise;
    const spin = () => { if (spinning) { ticks++; queueMicrotask(spin); } };
    queueMicrotask(spin);
    await session.send([{ type: "text", text: "hi" }]);
    spinning = false;
    expect(f).toHaveBeenCalledTimes(1);
    // 1 on the tree before this change (temp/npm-publish/010/ticks.mjs); an
    // extra `await` on an already-settled promise would make it 2.
    expect(fetchTick).toBeLessThanOrEqual(1);
  });

  it("after a start-up failure settles, send() still rejects until a successful reload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const f = seqFetch([textResp("ok")]);
    const broken: ToolProvider = {
      name: "broken", required: true,
      load: () => rejectAfter200(new Error("down")),
    };
    const session = createAgentSession({ ...baseConfig(f), toolProviders: [broken] });
    const initError = await settled(session.initPromise);
    expect(initError).toBeInstanceOf(Error);

    // A send() made after the rejection has settled rejects with the same object.
    const second = await settled(session.send([{ type: "text", text: "again" }]));
    expect(second).toBe(initError);
    expect(f).not.toHaveBeenCalled();
    expect(session.getState().messages).toHaveLength(0);

    // A successful reload clears the failure and the next send() runs a turn.
    session.updateConfig({
      toolProviders: [{ name: "good", required: false, load: () => after200([mkTool("good_tool")]) }],
    });
    await session.send([{ type: "text", text: "after reload" }]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(toolNames(f, 0)).toContain("good_tool");
    expect(session.getState().error).toBeUndefined();
  });

  it("dispose() while a send() waits for the load makes no model request", async () => {
    const f = seqFetch([textResp("ok")]);
    const provider: ToolProvider = {
      name: "slow", required: false,
      load: () => after200([mkTool("slow_tool")]),
    };
    const session = createAgentSession({ ...baseConfig(f), toolProviders: [provider] });
    const sending = session.send([{ type: "text", text: "hi" }]);
    session.dispose();
    await sending;
    expect(f).not.toHaveBeenCalled();
    expect(session.getState().messages).toHaveLength(0);
  });
});
