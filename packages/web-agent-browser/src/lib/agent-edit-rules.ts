import type { ChatSuggestion } from "@cuatoi/web-agent-lit";
import type { AgentBrand, BrandAgent } from "./types";
import type { AgentEdit, AgentStorage, AgentStore, ListedAgent, UserAgent } from "./agent-store.types";
import type { AgentDraft, AgentDraftErrors } from "./agent-editor.types";
import type { MultiSelectValue } from "./multi-select.types";
import type { McpToolChoice } from "./brand-mcp.types";
import { AGENT_EDITS_KEY, USER_AGENTS_KEY, isRecord, readAgentStore } from "./agent-store";
import { brandRef } from "./model-store";

export const ERR_DISPLAY_NAME = "Enter a display name.";
export const ERR_DESCRIPTION = "Enter a description.";
export const ERR_INSTRUCTIONS = "Enter the system instructions.";
export const ERR_SKILLS = "Choose at least one skill or All skills (*)";
export const ERR_TOOLS = "Choose at least one tool or All tools (*)";

/** The message the MCP section shows for one server with no tool and no All tools. */
export const errMcpChoice = (serverName: string): string =>
  `Choose at least one tool or All tools (*) for ${serverName}.`;

const copy = (v: MultiSelectValue): MultiSelectValue => (v === "*" ? "*" : [...v]);

/** One tool choice, copied so a draft never shares an array with the store. */
export function copyChoice(c: McpToolChoice): McpToolChoice {
  return {
    tools: c.tools === "*" ? "*" : [...(c.tools ?? [])],
    excludeTools: [...(c.excludeTools ?? [])],
  };
}

/** The whole `mcp` map, copied one choice at a time. */
export function copyMcp(m: Record<string, McpToolChoice>): Record<string, McpToolChoice> {
  const out: Record<string, McpToolChoice> = {};
  for (const [name, choice] of Object.entries(m)) out[name] = copyChoice(choice);
  return out;
}

export const SUGGESTION_SLOTS = 3;

/** Always returns 3 fresh rows for the editor form, copying the first 3 entries
 *  and padding remaining slots with `{ label: "", prompt: "" }`. */
export function padSuggestions(rows?: readonly ChatSuggestion[]): ChatSuggestion[] {
  const out: ChatSuggestion[] = [];
  for (let i = 0; i < SUGGESTION_SLOTS; i++) {
    const r = rows?.[i];
    out.push({ label: r?.label ?? "", prompt: r?.prompt ?? "" });
  }
  return out;
}

/** Extracts non-empty suggestion rows from a draft, trimming label and prompt
 *  and omitting `prompt` when blank. */
export function rowsFromDraft(d: AgentDraft): ChatSuggestion[] {
  return d.suggestions
    .map((r) => ({ label: r.label.trim(), prompt: (r.prompt ?? "").trim() }))
    .filter((r) => r.label !== "")
    .map((r) => (r.prompt ? { label: r.label, prompt: r.prompt } : { label: r.label }));
}

/** Order-sensitive equality for two suggestion lists. */
export function sameSuggestions(
  x: readonly ChatSuggestion[],
  y: readonly ChatSuggestion[],
): boolean {
  if (x.length !== y.length) return false;
  return x.every(
    (a, i) => a.label === y[i].label && (a.prompt ?? "") === (y[i].prompt ?? ""),
  );
}

/** The design's onEdit draft. Copies every list so typing never changes the store. */
export function draftFromAgent(a: ListedAgent): AgentDraft {
  return {
    displayName: a.displayName,
    description: a.description,
    instructions: a.instructions,
    model: a.model ?? null,
    tools: copy(a.tools),
    excludeTools: [...(a.excludeTools ?? [])],
    skills: copy(a.skills),
    excludeSkills: [...(a.excludeSkills ?? [])],
    mcp: copyMcp(a.mcp ?? {}),
    suggestions: padSuggestions(a.suggestions),
  };
}

/** The design's validate(draft, origin). No rule on the exclude fields. */
export function validateDraft(d: AgentDraft, origin: "brand" | "user"): AgentDraftErrors {
  const errs: AgentDraftErrors = {};
  if (origin === "user" && d.displayName.trim() === "") errs.displayName = ERR_DISPLAY_NAME;
  if (d.description.trim() === "") errs.description = ERR_DESCRIPTION;
  if (d.instructions.trim() === "") errs.instructions = ERR_INSTRUCTIONS;
  if (d.skills !== "*" && d.skills.length === 0) errs.skills = ERR_SKILLS;
  if (d.tools !== "*" && d.tools.length === 0) errs.tools = ERR_TOOLS;
  // The first server with neither a tool nor All tools. One message is enough:
  // the section shows it once, under the whole block.
  for (const [name, choice] of Object.entries(d.mcp)) {
    if (choice.tools !== "*" && choice.tools.length === 0) {
      errs.mcp = errMcpChoice(name);
      break;
    }
  }
  return errs;
}

/** The design's pruneMcpOnSave: drops every stored tool name that a listed
 *  server no longer offers, from `tools` (when it is a list) and from
 *  `excludeTools`. A server with no entry in `listed` (still listing, or the
 *  listing failed) keeps its choice exactly as it is. Runs before
 *  validateDraft, so a list that becomes empty gets the usual message. */
export function pruneMcpOnSave(
  mcp: Record<string, McpToolChoice>,
  listed: ReadonlyMap<string, readonly string[]>,
): void {
  for (const [name, choice] of Object.entries(mcp)) {
    const offered = listed.get(name);
    if (offered === undefined) continue;
    if (choice.tools !== "*") choice.tools = (choice.tools ?? []).filter((t) => offered.includes(t));
    choice.excludeTools = (choice.excludeTools ?? []).filter((t) => offered.includes(t));
  }
}

export function sameSet(x: string[], y: string[]): boolean {
  return x.length === y.length && x.every((n) => y.includes(n));
}

export function sameList(x: MultiSelectValue, y: MultiSelectValue): boolean {
  if (x === "*" || y === "*") return x === y;
  return sameSet(x, y);
}

/** Same servers, same tool choice per server. Order-insensitive. */
export function sameMcp(
  x: Record<string, McpToolChoice>,
  y: Record<string, McpToolChoice>,
): boolean {
  const names = Object.keys(x);
  if (names.length !== Object.keys(y).length) return false;
  return names.every((name) => {
    const b = y[name];
    if (b === undefined) return false;
    const a = x[name];
    return sameList(a.tools, b.tools) && sameSet(a.excludeTools ?? [], b.excludeTools ?? []);
  });
}

/** b = the agent as brand.json holds it, never the merged one. */
export function equalsBrand(edit: AgentEdit, b: BrandAgent): boolean {
  return (
    // Trimmed on both sides: editFromDraft trims, and brand.json keeps the
    // trailing newline of the YAML `|` block (dist/brand.json: chromagent and
    // tesagent instructions both end with "\n").
    edit.description === b.description.trim() &&
    edit.instructions === b.instructions.trim() &&
    edit.model === (b.model ? brandRef(b.model) : null) &&
    sameList(edit.tools, b.tools) &&
    sameSet(edit.excludeTools, b.excludeTools ?? []) &&
    sameList(edit.skills, b.skills) &&
    sameSet(edit.excludeSkills, b.excludeSkills ?? []) &&
    sameMcp(edit.mcp ?? {}, b.mcp ?? {}) &&
    edit.suggestions === undefined
  );
}

export function editFromDraft(d: AgentDraft, brandAgent?: BrandAgent): AgentEdit {
  const rows = rowsFromDraft(d);
  const matchesBrand =
    brandAgent !== undefined && sameSuggestions(rows, brandAgent.suggestions ?? []);
  return {
    description: d.description.trim(),
    instructions: d.instructions.trim(),
    model: d.model,
    tools: d.tools,
    excludeTools: d.excludeTools,
    skills: d.skills,
    excludeSkills: d.excludeSkills,
    mcp: copyMcp(d.mcp),
    ...(matchesBrand ? {} : { suggestions: rows }),
  };
}

/** The design's onSave write: exactly one storage.set. The raw key is read,
 *  not readAgentStore's cleaned copy, so every other stored entry is written
 *  back exactly as it was. */
export async function saveAgent(
  storage: AgentStorage,
  brand: AgentBrand,
  agent: ListedAgent,
  draft: AgentDraft,
): Promise<void> {
  if (agent.origin === "brand") {
    const brandAgent = brand.agents.find((b) => b.id === agent.id);
    const edit = editFromDraft(draft, brandAgent);
    const got = await storage.get(AGENT_EDITS_KEY);
    const raw = got[AGENT_EDITS_KEY];
    const edits: Record<string, unknown> = isRecord(raw) ? { ...raw } : {};
    if (brandAgent !== undefined && equalsBrand(edit, brandAgent)) {
      delete edits[agent.id];
    } else {
      edits[agent.id] = edit;
    }
    await storage.set({ [AGENT_EDITS_KEY]: edits });
    return;
  }

  const got = await storage.get(USER_AGENTS_KEY);
  const raw = got[USER_AGENTS_KEY];
  const users: unknown[] = Array.isArray(raw) ? [...(raw as unknown[])] : [];
  const index = users.findIndex((u) => isRecord(u) && u.id === agent.id);
  // The card came from this key, so the entry exists; nothing to replace otherwise.
  if (index === -1) return;
  const record: UserAgent = {
    id: agent.id, // the id never changes
    displayName: draft.displayName.trim(),
    ...editFromDraft(draft),
  };
  users[index] = record;
  await storage.set({ [USER_AGENTS_KEY]: users });
}

/** The design's onReset write. */
export async function resetAgent(storage: AgentStorage, id: string): Promise<void> {
  const got = await storage.get(AGENT_EDITS_KEY);
  const raw = got[AGENT_EDITS_KEY];
  const edits: Record<string, unknown> = isRecord(raw) ? { ...raw } : {};
  delete edits[id];
  await storage.set({ [AGENT_EDITS_KEY]: edits });
}

/** The design's onAdd draft. */
export function emptyDraft(): AgentDraft {
  return {
    displayName: "",
    description: "",
    instructions: "",
    model: null,
    tools: "*",
    excludeTools: [],
    skills: "*",
    excludeSkills: [],
    // A new agent starts with no MCP servers (plan, "Decisions").
    mcp: {},
    suggestions: padSuggestions(),
  };
}

/** The design's takenIds(store): brand agent ids and stored user agent ids. */
export function takenIds(brand: AgentBrand, store: AgentStore): Set<string> {
  return new Set([...brand.agents.map((a) => a.id), ...store.users.map((u) => u.id)]);
}

/** The design's makeId(name, taken). Only `[a-z0-9-]` survives, so a name
 *  with no ASCII letter or digit becomes `agent`. */
export function makeId(name: string, taken: ReadonlySet<string>): string {
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (base === "") base = "agent";
  let id = base;
  let n = 2;
  while (taken.has(id)) {
    id = `${base}-${n}`;
    n = n + 1;
  }
  return id;
}

/** The design's onSave for NEW: the store is read again, because another
 *  options page tab may have added an agent since this one painted. Exactly
 *  one storage.set. Returns the new id. */
export async function addAgent(
  storage: AgentStorage,
  brand: AgentBrand,
  draft: AgentDraft,
): Promise<string> {
  const store = await readAgentStore(storage);
  const displayName = draft.displayName.trim();
  const id = makeId(displayName, takenIds(brand, store));
  const record: UserAgent = { id, displayName, ...editFromDraft(draft) };
  await storage.set({ [USER_AGENTS_KEY]: [...store.users, record] });
  return id;
}
