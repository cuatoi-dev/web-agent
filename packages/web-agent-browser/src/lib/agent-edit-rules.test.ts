import { describe, expect, it, vi } from "vitest";
import {
  addAgent,
  draftFromAgent,
  editFromDraft,
  emptyDraft,
  equalsBrand,
  ERR_DESCRIPTION,
  ERR_DISPLAY_NAME,
  ERR_INSTRUCTIONS,
  ERR_SKILLS,
  ERR_TOOLS,
  errMcpChoice,
  makeId,
  padSuggestions,
  pruneMcpOnSave,
  resetAgent,
  rowsFromDraft,
  sameList,
  sameMcp,
  sameSet,
  sameSuggestions,
  saveAgent,
  takenIds,
  validateDraft,
} from "./agent-edit-rules";
import type { AgentEdit, AgentStorage, ListedAgent, UserAgent } from "./agent-store.types";
import type { McpToolChoice } from "./brand-mcp.types";
import type { AgentBrand, BrandAgent } from "./types";
import { AGENT_EDITS_KEY, USER_AGENTS_KEY } from "./agent-store";

function fakeStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const set = vi.fn((items: Record<string, unknown>) => {
    Object.assign(store, items);
    return Promise.resolve();
  });
  const get = vi.fn((keys: string | string[]) => {
    const list = Array.isArray(keys) ? keys : [keys];
    const out: Record<string, unknown> = {};
    for (const k of list) out[k] = store[k];
    return Promise.resolve(out);
  });
  return { store, storage: { get, set } as AgentStorage, get, set };
}

const TESAGENT: BrandAgent = {
  id: "tesagent",
  displayName: "tesagent",
  description: "Test agent — website testing and Playwright scripts",
  // Ends with a newline, as in brand.json from YAML block scalar (|)
  instructions: "You are Tesagent, a test agent.\n",
  tools: "*",
  skills: "*", mcp: {},
};

const listed: ListedAgent = {
  ...TESAGENT,
  origin: "brand",
  edited: false,
};

const brand = {
  agents: [TESAGENT],
  defaultAgent: "tesagent",
  prompts: {},
  tools: {},
  skills: {},
  options: {},
  models: [],
  skillDefs: [],
  hosts: [],
} as unknown as AgentBrand;

const CT = {
  id: "checkout-tester", displayName: "Checkout tester", description: "d", instructions: "i",
  model: null, tools: "*", excludeTools: [], skills: "*", excludeSkills: [],
};

const validDraft = () => draftFromAgent(listed);

describe("agent-edit-rules", () => {
  it("R1 draftFromAgent", () => {
    const d = draftFromAgent(listed);
    expect(d.model).toBeNull();
    expect(d.excludeTools).toEqual([]);
    expect(d.excludeSkills).toEqual([]);
    expect(d.tools).toBe("*");

    const withTools: ListedAgent = {
      ...listed,
      tools: ["a"],
    };
    const dTools = draftFromAgent(withTools);
    expect(dTools.tools).toEqual(["a"]);
    expect(dTools.tools).not.toBe(withTools.tools);
  });

  it("R2 validateDraft", () => {
    expect(validateDraft(validDraft(), "brand")).toEqual({});

    const emptyDesc = { ...validDraft(), description: "  " };
    expect(validateDraft(emptyDesc, "brand")).toEqual({ description: ERR_DESCRIPTION });

    const emptyInst = { ...validDraft(), instructions: "" };
    expect(validateDraft(emptyInst, "brand")).toEqual({ instructions: ERR_INSTRUCTIONS });

    const emptySkills = { ...validDraft(), skills: [] };
    expect(validateDraft(emptySkills, "brand")).toEqual({ skills: ERR_SKILLS });

    const emptyTools = { ...validDraft(), tools: [] };
    expect(validateDraft(emptyTools, "brand")).toEqual({ tools: ERR_TOOLS });

    const emptyNameBrand = { ...validDraft(), displayName: "" };
    expect(validateDraft(emptyNameBrand, "brand")).toEqual({});

    const emptyNameUser = { ...validDraft(), displayName: "" };
    expect(validateDraft(emptyNameUser, "user")).toEqual({ displayName: ERR_DISPLAY_NAME });

    const fullExcludes = {
      ...validDraft(),
      excludeTools: ["read_tabs", "open_tab"],
      excludeSkills: ["tab_management"],
    };
    expect(validateDraft(fullExcludes, "brand")).toEqual({});
  });

  it("R3 sameSet / sameList", () => {
    expect(sameSet(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameSet(["a"], ["a", "b"])).toBe(false);
    expect(sameList("*", "*")).toBe(true);
    expect(sameList("*", [])).toBe(false);
    expect(sameList(["a", "b"], ["b", "a"])).toBe(true);
  });

  it("R4 equalsBrand", () => {
    expect(equalsBrand(editFromDraft(validDraft(), TESAGENT), TESAGENT)).toBe(true);

    const withModel = { ...validDraft(), model: "anthropic-sonnet" };
    expect(equalsBrand(editFromDraft(withModel, TESAGENT), TESAGENT)).toBe(false);

    const emptyTools = { ...validDraft(), tools: [] };
    expect(equalsBrand(editFromDraft(emptyTools, TESAGENT), TESAGENT)).toBe(false);

    const spacesDesc = { ...validDraft(), description: `  ${TESAGENT.description}  ` };
    expect(equalsBrand(editFromDraft(spacesDesc, TESAGENT), TESAGENT)).toBe(true);

    const tesWithModel: BrandAgent = { ...TESAGENT, model: "anthropic-sonnet" };
    const draftBrandModel = { ...validDraft(), model: "brand:anthropic-sonnet" };
    expect(equalsBrand(editFromDraft(draftBrandModel, tesWithModel), tesWithModel)).toBe(true);
    const draftRawModel = { ...validDraft(), model: "anthropic-sonnet" };
    expect(equalsBrand(editFromDraft(draftRawModel, tesWithModel), tesWithModel)).toBe(false);
  });

  it("Correction 2: brand agent whose instructions end in a newline, saved unchanged, stores no edit", async () => {
    const brandWithNewline: BrandAgent = {
      id: "agent_nl",
      displayName: "Agent Newline",
      description: "Desc",
      instructions: "Line 1\nLine 2\n",
      tools: "*",
      skills: "*", mcp: {},
    };
    const agentListed: ListedAgent = {
      ...brandWithNewline,
      origin: "brand",
      edited: false,
    };
    const b = {
      agents: [brandWithNewline],
      defaultAgent: "agent_nl",
      prompts: {},
      tools: {},
      skills: {},
      options: {},
      models: [],
      skillDefs: [],
      hosts: [],
    } as unknown as AgentBrand;

    // The draft has trimmed or untrimmed instructions; editFromDraft trims it.
    const draft = draftFromAgent(agentListed);
    const edit = editFromDraft(draft, brandWithNewline);
    expect(equalsBrand(edit, brandWithNewline)).toBe(true);

    const { storage, set } = fakeStorage({
      [AGENT_EDITS_KEY]: { agent_nl: { description: "prior edit" } },
    });
    await saveAgent(storage, b, agentListed, draft);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({ [AGENT_EDITS_KEY]: {} });
  });

  it("R5 saveAgent brand, differs", async () => {
    const existingEdit: AgentEdit = {
      description: "c",
      instructions: "ci",
      model: null,
      tools: "*",
      excludeTools: [],
      skills: "*",
      excludeSkills: [],
    };
    const { storage, set } = fakeStorage({
      [AGENT_EDITS_KEY]: { chromagent: existingEdit },
    });

    const draft = { ...validDraft(), description: "  New  " };
    await saveAgent(storage, brand, listed, draft);

    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({
      [AGENT_EDITS_KEY]: {
        chromagent: existingEdit,
        tesagent: {
          description: "New",
          instructions: TESAGENT.instructions.trim(),
          model: null,
          tools: "*",
          excludeTools: [],
          skills: "*",
          excludeSkills: [],
          mcp: {},
        },
      },
    });
  });

  it("R6 saveAgent brand, equal", async () => {
    const { storage, set } = fakeStorage({
      [AGENT_EDITS_KEY]: {
        tesagent: { description: "old" },
        chromagent: { description: "c" },
      },
    });
    await saveAgent(storage, brand, listed, validDraft());
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({
      [AGENT_EDITS_KEY]: { chromagent: { description: "c" } },
    });
  });

  it("R7 saveAgent user", async () => {
    const analyst: UserAgent = {
      id: "analyst",
      displayName: "Data Analyst",
      description: "ad",
      instructions: "ai",
      model: null,
      tools: "*",
      excludeTools: [],
      skills: "*",
      excludeSkills: [],
    };
    const other: UserAgent = {
      id: "other",
      displayName: "Other",
      description: "od",
      instructions: "oi",
      model: null,
      tools: "*",
      excludeTools: [],
      skills: "*",
      excludeSkills: [],
    };
    const { storage, set } = fakeStorage({
      [USER_AGENTS_KEY]: [analyst, other],
    });

    const agent: ListedAgent = {
      ...analyst,
      origin: "user",
      edited: false,
      model: undefined,
      mcp: {},
    };
    const draft = {
      ...draftFromAgent(agent),
      displayName: " Analyst 2 ",
      tools: ["read_tabs"],
    };

    await saveAgent(storage, brand, agent, draft);
    expect(set).toHaveBeenCalledTimes(1);
    const savedUsers = set.mock.calls[0][0][USER_AGENTS_KEY] as UserAgent[];
    expect(savedUsers[0]).toEqual({
      id: "analyst",
      displayName: "Analyst 2",
      description: "ad",
      instructions: "ai",
      model: null,
      tools: ["read_tabs"],
      excludeTools: [],
      skills: "*",
      excludeSkills: [],
      mcp: {},
      suggestions: [],
    });
    expect(savedUsers[1]).toBe(other);
  });

  it("R8 saveAgent user not found", async () => {
    const { storage, set } = fakeStorage({ [USER_AGENTS_KEY]: [] });
    const userAgent: ListedAgent = {
      id: "missing",
      displayName: "Missing",
      description: "d",
      instructions: "i",
      tools: "*",
      skills: "*", mcp: {},
      origin: "user",
      edited: false,
    };
    await saveAgent(storage, brand, userAgent, draftFromAgent(userAgent));
    expect(set).not.toHaveBeenCalled();
  });

  it("R9 corrupt key", async () => {
    const { storage, set } = fakeStorage({ [AGENT_EDITS_KEY]: "broken" });
    const draft = { ...validDraft(), description: "New description" };
    await saveAgent(storage, brand, listed, draft);
    expect(set).toHaveBeenCalledWith({
      [AGENT_EDITS_KEY]: {
        tesagent: {
          description: "New description",
          instructions: TESAGENT.instructions.trim(),
          model: null,
          tools: "*",
          excludeTools: [],
          skills: "*",
          excludeSkills: [],
          mcp: {},
        },
      },
    });
  });

  it("R10 resetAgent", async () => {
    const { storage, set } = fakeStorage({
      [AGENT_EDITS_KEY]: {
        tesagent: { description: "d" },
        chromagent: { description: "c" },
      },
    });
    await resetAgent(storage, "tesagent");
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({
      [AGENT_EDITS_KEY]: { chromagent: { description: "c" } },
    });
  });

  it("R11 makeId examples", () => {
    const brandIds = new Set(["chromagent", "tesagent"]);
    expect(makeId("Checkout tester", brandIds)).toBe("checkout-tester");
    expect(makeId("Checkout tester", new Set([...brandIds, "checkout-tester"]))).toBe("checkout-tester-2");
    expect(makeId("Checkout tester", new Set([...brandIds, "checkout-tester", "checkout-tester-2"]))).toBe("checkout-tester-3");
    expect(makeId("Tesagent", brandIds)).toBe("tesagent-2");
    expect(makeId("Été QA!", brandIds)).toBe("t-qa");
    expect(makeId("!!!", brandIds)).toBe("agent");
    expect(makeId("", brandIds)).toBe("agent");
    expect(makeId("  --A  b--  ", brandIds)).toBe("a-b");
  });

  it("R12 takenIds joins brand and user ids", () => {
    const b = { agents: [{ id: "chromagent" }, { id: "tesagent" }] } as unknown as AgentBrand;
    const ids = takenIds(b, { edits: {}, users: [CT as UserAgent] });
    expect([...ids].sort()).toEqual(["checkout-tester", "chromagent", "tesagent"]);
  });

  it("R13 addAgent stores one trimmed record with a free id, in one set", async () => {
    const { store, storage, set } = fakeStorage({ userAgents: [CT] });
    const b = { agents: [{ id: "chromagent" }, { id: "tesagent" }] } as unknown as AgentBrand;
    const draft = { ...emptyDraft(), displayName: "  Checkout tester ", description: " D ", instructions: " I ", tools: ["read_tabs", "page_eval"] };
    const id = await addAgent(storage, b, draft);
    expect(id).toBe("checkout-tester-2");
    expect(set).toHaveBeenCalledTimes(1);
    expect(store.userAgents).toEqual([
      CT,
      { id: "checkout-tester-2", displayName: "Checkout tester", description: "D", instructions: "I", model: null,
        tools: ["read_tabs", "page_eval"], excludeTools: [], skills: "*", excludeSkills: [], mcp: {}, suggestions: [] },
    ]);
    const second = await addAgent(storage, b, { ...emptyDraft(), displayName: "Tesagent", description: "d", instructions: "i" });
    expect(second).toBe("tesagent-2");
  });

  it("R14 emptyDraft defaults", () => {
    expect(emptyDraft()).toEqual({ displayName: "", description: "", instructions: "", model: null,
      tools: "*", excludeTools: [], skills: "*", excludeSkills: [], mcp: {},
      suggestions: [{ label: "", prompt: "" }, { label: "", prompt: "" }, { label: "", prompt: "" }] });
  });

  it("R15 draftFromAgent copies mcp deeply", () => {
    const listed: ListedAgent = {
      id: "tesagent",
      displayName: "Tesagent",
      description: "D",
      instructions: "I",
      tools: "*",
      skills: "*",
      mcp: { orders: { tools: ["place_order"], excludeTools: [] } },
      origin: "brand",
      edited: false,
    };
    const d = draftFromAgent(listed);
    expect(d.mcp.orders.tools).not.toBe(listed.mcp.orders.tools);
    (d.mcp.orders.tools as string[]).push("get_order");
    expect(listed.mcp.orders.tools).toEqual(["place_order"]);
  });

  it("R16 editFromDraft copies mcp deeply", () => {
    const d = { ...emptyDraft(), mcp: { orders: { tools: ["place_order"], excludeTools: [] } } };
    const e = editFromDraft(d);
    expect(e.mcp!.orders.tools).not.toBe(d.mcp.orders.tools);
    (e.mcp!.orders.tools as string[]).push("get_order");
    expect(d.mcp.orders.tools).toEqual(["place_order"]);
  });

  it("R17 validateDraft reports mcp when a server has empty tools list", () => {
    const base = { ...emptyDraft(), description: "D", instructions: "I" };
    expect(validateDraft({ ...base, mcp: { orders: { tools: [], excludeTools: [] } } }, "brand")).toEqual({
      mcp: errMcpChoice("orders"),
    });
    expect(validateDraft({ ...base, mcp: { orders: { tools: "*", excludeTools: [] } } }, "brand")).toEqual({});
    expect(validateDraft({ ...base, mcp: { orders: { tools: ["place_order"], excludeTools: [] } } }, "brand")).toEqual({});
  });

  it("R18 equalsBrand and sameMcp compare mcp", () => {
    const b: BrandAgent = {
      id: "tesagent",
      displayName: "Tesagent",
      description: "D",
      instructions: "I",
      tools: "*",
      skills: "*",
      mcp: { orders: { tools: "*", excludeTools: [] } },
    };
    const edit: AgentEdit = {
      description: "D",
      instructions: "I",
      model: null,
      tools: "*",
      excludeTools: [],
      skills: "*",
      excludeSkills: [],
      mcp: {},
    };
    expect(equalsBrand(edit, b)).toBe(false);
    expect(equalsBrand({ ...edit, mcp: { orders: { tools: "*", excludeTools: [] } } }, b)).toBe(true);
    expect(
      sameMcp(
        { a: { tools: "*", excludeTools: [] }, b: { tools: ["x"], excludeTools: [] } },
        { b: { tools: ["x"], excludeTools: [] }, a: { tools: "*", excludeTools: [] } },
      ),
    ).toBe(true);
    expect(
      sameMcp(
        { a: { tools: "*", excludeTools: ["x"] } },
        { a: { tools: "*", excludeTools: [] } },
      ),
    ).toBe(false);
  });

  it("R19 padSuggestions / draftFromAgent", () => {
    const empty = padSuggestions();
    expect(empty).toEqual([
      { label: "", prompt: "" },
      { label: "", prompt: "" },
      { label: "", prompt: "" },
    ]);

    const one = padSuggestions([{ label: "A", prompt: "P" }]);
    expect(one).toEqual([
      { label: "A", prompt: "P" },
      { label: "", prompt: "" },
      { label: "", prompt: "" },
    ]);

    const three = padSuggestions([
      { label: "A" },
      { label: "B", prompt: "P" },
      { label: "C" },
    ]);
    expect(three).toEqual([
      { label: "A", prompt: "" },
      { label: "B", prompt: "P" },
      { label: "C", prompt: "" },
    ]);

    // Fresh rows: mutating a padded row never changes the input array.
    const input = [{ label: "A", prompt: "P" }];
    const padded = padSuggestions(input);
    padded[0].label = "changed";
    expect(input[0].label).toBe("A");

    const withSug: ListedAgent = { ...listed, suggestions: [{ label: "A" }] };
    const d = draftFromAgent(withSug);
    expect(d.suggestions).toEqual([
      { label: "A", prompt: "" },
      { label: "", prompt: "" },
      { label: "", prompt: "" },
    ]);
  });

  it("R20 rowsFromDraft", () => {
    const d = {
      ...emptyDraft(),
      suggestions: [
        { label: "  A  ", prompt: "  Do  " },
        { label: "   ", prompt: "orphan" },
        { label: " B ", prompt: "   " },
      ],
    };
    const rows = rowsFromDraft(d);
    expect(rows).toEqual([{ label: "A", prompt: "Do" }, { label: "B" }]);
    expect("prompt" in rows[1]).toBe(false);
  });

  it("R21 sameSuggestions", () => {
    expect(sameSuggestions([{ label: "A" }], [{ label: "A", prompt: "" }])).toBe(true);
    expect(
      sameSuggestions([{ label: "A" }, { label: "B" }], [{ label: "B" }, { label: "A" }]),
    ).toBe(false);
    expect(sameSuggestions([{ label: "A" }], [{ label: "A" }, { label: "B" }])).toBe(false);
    expect(
      sameSuggestions([{ label: "A", prompt: "x" }], [{ label: "A", prompt: "y" }]),
    ).toBe(false);
  });

  it("R22 editFromDraft & equalsBrand with suggestions", async () => {
    const SUGGESTED: BrandAgent = {
      ...TESAGENT,
      suggestions: [
        { label: "A", prompt: "Do A" },
        { label: "B" },
      ],
    };
    const suggestedBrand: AgentBrand = { ...brand, agents: [SUGGESTED] };
    const suggestedListed: ListedAgent = { ...SUGGESTED, origin: "brand", edited: false };

    const draft = draftFromAgent(suggestedListed);
    const equalEdit = editFromDraft(draft, SUGGESTED);
    expect("suggestions" in equalEdit).toBe(false);
    expect(equalsBrand(equalEdit, SUGGESTED)).toBe(true);

    const emptied = {
      ...draft,
      suggestions: [
        { label: "", prompt: "" },
        { label: "", prompt: "" },
        { label: "", prompt: "" },
      ],
    };
    const emptiedEdit = editFromDraft(emptied, SUGGESTED);
    expect(emptiedEdit.suggestions).toEqual([]);
    expect(equalsBrand(emptiedEdit, SUGGESTED)).toBe(false);

    // Brand save: description changed, suggestions still equal brand → no suggestions key.
    const { storage, set } = fakeStorage({});
    await saveAgent(storage, suggestedBrand, suggestedListed, {
      ...draft,
      description: "New description",
    });
    const stored = (set.mock.calls[0][0][AGENT_EDITS_KEY] as Record<string, unknown>).tesagent as AgentEdit;
    expect(stored.description).toBe("New description");
    expect("suggestions" in stored).toBe(false);

    // User agent addAgent stores rowsFromDraft(draft).
    const added = fakeStorage({});
    await addAgent(added.storage, brand, {
      ...emptyDraft(),
      displayName: "Helper",
      description: "D",
      instructions: "I",
      suggestions: [
        { label: " Check ", prompt: " Do " },
        { label: "", prompt: "" },
        { label: "Only", prompt: "   " },
      ],
    });
    const addedUsers = added.store[USER_AGENTS_KEY] as UserAgent[];
    expect(addedUsers[0].suggestions).toEqual([
      { label: "Check", prompt: "Do" },
      { label: "Only" },
    ]);

    // User agent saveAgent stores rowsFromDraft(draft).
    const analyst: UserAgent = {
      id: "analyst",
      displayName: "Data Analyst",
      description: "ad",
      instructions: "ai",
      model: null,
      tools: "*",
      excludeTools: [],
      skills: "*",
      excludeSkills: [],
    };
    const savedUser = fakeStorage({ [USER_AGENTS_KEY]: [analyst] });
    const agent: ListedAgent = { ...analyst, origin: "user", edited: false, model: undefined, mcp: {} };
    await saveAgent(savedUser.storage, brand, agent, {
      ...draftFromAgent(agent),
      suggestions: [
        { label: "New", prompt: "Prompt" },
        { label: "", prompt: "" },
        { label: "", prompt: "" },
      ],
    });
    const savedUsers = savedUser.set.mock.calls[0][0][USER_AGENTS_KEY] as UserAgent[];
    expect(savedUsers[0].suggestions).toEqual([{ label: "New", prompt: "Prompt" }]);
  });
});

describe("pruneMcpOnSave", () => {
  it("P1 drops stale tools from explicit list", () => {
    const mcp: Record<string, McpToolChoice> = { a: { tools: ["x", "old"], excludeTools: [] } };
    pruneMcpOnSave(mcp, new Map([["a", ["x", "y"]]]));
    expect(mcp.a).toEqual({ tools: ["x"], excludeTools: [] });
  });

  it("P2 drops stale tools from excludeTools when tools is *", () => {
    const mcp: Record<string, McpToolChoice> = { a: { tools: "*", excludeTools: ["y", "gone"] } };
    pruneMcpOnSave(mcp, new Map([["a", ["x", "y"]]]));
    expect(mcp.a).toEqual({ tools: "*", excludeTools: ["y"] });
  });

  it("P3 leaves unlisted server unchanged", () => {
    const mcp: Record<string, McpToolChoice> = { b: { tools: ["old"], excludeTools: ["z"] } };
    const before = structuredClone(mcp);
    pruneMcpOnSave(mcp, new Map());
    expect(mcp).toEqual(before);
  });

  it("P4 list becoming empty triggers validateDraft error", () => {
    const d = emptyDraft();
    d.description = "D";
    d.instructions = "I";
    d.mcp = { a: { tools: ["old"], excludeTools: [] } };
    pruneMcpOnSave(d.mcp, new Map([["a", ["x"]]]));
    expect(validateDraft(d, "brand").mcp).toBe(errMcpChoice("a"));
  });
});
