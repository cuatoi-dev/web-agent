import { describe, expect, it } from "vitest";
import { LIVE_REMINDER_TEXT } from "./labels.js";
import { createLiveReminder } from "./live-reminder.js";

const call = (name: string, content = "ok", isError = false) => ({
  name,
  input: {},
  outcome: { content, ...(isError ? { isError: true } : {}) },
});

function run(r: ReturnType<typeof createLiveReminder>, names: string[]) {
  return names.map((n) => r.onPostTool(call(n)));
}

describe("createLiveReminder", () => {
  it("1. the 4th tool call gets the note, the first three do not", () => {
    const r = createLiveReminder(() => true);
    expect(r.onPostTool(call("a"))).toBeUndefined();
    expect(r.onPostTool(call("b"))).toBeUndefined();
    expect(r.onPostTool(call("c"))).toBeUndefined();
    const res = r.onPostTool(call("d", "X"));
    expect(res?.outcome?.content.startsWith("X\n\n")).toBe(true);
    expect(res?.outcome?.content.endsWith(LIVE_REMINDER_TEXT)).toBe(true);
  });

  it("2. at most one note per 4 calls", () => {
    const r = createLiveReminder(() => true);
    const results = run(r, ["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(results[0]).toBeUndefined();
    expect(results[1]).toBeUndefined();
    expect(results[2]).toBeUndefined();
    expect(results[3]?.outcome?.content.endsWith(LIVE_REMINDER_TEXT)).toBe(true);
    expect(results[4]).toBeUndefined();
    expect(results[5]).toBeUndefined();
    expect(results[6]).toBeUndefined();
    expect(results[7]?.outcome?.content.endsWith(LIVE_REMINDER_TEXT)).toBe(true);
  });

  it("3. say starts the count again", () => {
    const r = createLiveReminder(() => true);
    const results = run(r, ["a", "b", "c", "say", "e", "f", "g"]);
    expect(results.every((x) => x === undefined)).toBe(true);
  });

  it("4. reset starts the count again", () => {
    const r = createLiveReminder(() => true);
    expect(run(r, ["a", "b", "c"]).every((x) => x === undefined)).toBe(true);
    r.reset();
    expect(r.onPostTool(call("d"))).toBeUndefined();
  });

  it("5. a failed 4th call gets no note; the next success does", () => {
    const r = createLiveReminder(() => true);
    expect(run(r, ["a", "b", "c"]).every((x) => x === undefined)).toBe(true);
    expect(r.onPostTool(call("d", "boom", true))).toBeUndefined();
    const res = r.onPostTool(call("e", "ok", false));
    expect(res?.outcome?.content.endsWith(LIVE_REMINDER_TEXT)).toBe(true);
    expect(res?.outcome && "isError" in res.outcome).toBe(false);
  });

  it("6. nothing while inactive", () => {
    let on = false;
    const r = createLiveReminder(() => on);
    expect(run(r, ["a", "b", "c", "d", "e", "f", "g", "h"]).every((x) => x === undefined)).toBe(true);
    on = true;
    expect(run(r, ["a", "b", "c"]).every((x) => x === undefined)).toBe(true);
    expect(r.onPostTool(call("d"))?.outcome?.content.endsWith(LIVE_REMINDER_TEXT)).toBe(true);
  });

  it("7. the note keeps images and block", () => {
    const r = createLiveReminder(() => true);
    run(r, ["a", "b", "c"]);
    const img = { data: "abc", mimeType: "image/png" };
    const res = r.onPostTool({ name: "d", input: {}, outcome: { content: "ok", images: [img] } });
    expect(res?.outcome?.images).toBeDefined();
    expect(res?.outcome?.images).toHaveLength(1);
    expect(res?.outcome?.images?.[0]).toEqual(img);
    expect(res?.outcome?.content.endsWith(LIVE_REMINDER_TEXT)).toBe(true);
  });
});
