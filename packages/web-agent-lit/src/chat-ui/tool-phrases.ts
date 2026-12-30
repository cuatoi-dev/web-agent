import { formatHumanEvery, parseSavedOutput, TOOL_ABORTED_TEXT, type AuditEntry, type CompactionRowStatus, type ToolCallStatus } from "@cuatoi/web-agent-core";
import type { PhraseBuilder, ToolPhraseDef } from "./types.js";

const GENERIC_AGENT = "Agent";

function agentLabel(agentShortName?: string): string {
  const trimmed = agentShortName?.trim();
  return trimmed ? trimmed : GENERIC_AGENT;
}

function asRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" ? (input as Record<string, unknown>) : {};
}

/** 'role "name"' or bare 'role' (from DomAdapter.describeElement()) →
 *  'the role "name"' / 'the role'. */
export function describeThing(desc: string): string {
  const m = /^(\S+)(?: "(.+)")?$/.exec(desc.trim());
  if (!m) return "an element";
  const [, role, name] = m;
  return name ? `the ${role} "${name}"` : `the ${role}`;
}

function extractClickDesc(outcomeSummary: string): string | undefined {
  // The desc ends at the `.` before the trailing note or at the end, so a name
  // with a dot (for example "Version 4.2") stays whole.
  const m = /^Clicked \[[^\]]+\] (.+?)\.(?= (?:Warning: |Page may have changed;|Note: )|$)/.exec(outcomeSummary);
  return m?.[1]?.trim();
}

function extractFillDesc(outcomeSummary: string): string | undefined {
  const m = /^Filled \[[^\]]+\] ([^→]+)→/.exec(outcomeSummary);
  return m?.[1]?.trim();
}

/** Failure texts that three built-in phrases know. Each test is written once and
 *  used by both the phrase and the failed-call rule in baseToolStepPhrase. */
const isLoadSkillMissingName = (summary: string): boolean =>
  summary.startsWith("load_skill was called without a skill name");
const isLoadSkillNotFound = (summary: string): boolean => /^Skill ".*" not found\./.test(summary);
// Two distinct failure messages from skill-tools.ts differ in case:
// "create_skill failed: …" (validation) and "Failed to save skill …"
// (registry.save rejection) — match case-insensitively so both count.
const isCreateSkillFailure = (summary: string): boolean =>
  summary.includes("not confirmed") || /failed/i.test(summary);
const isTodoReadOff = (summary: string): boolean => summary === "Todo tracking is turned off in this app.";

/** Built-in phrases that know only some failure texts. For any other failure
 *  their success wording would be untrue, so the generic failed line is used. */
const KNOWN_FAILURE_TEXT: Record<string, (summary: string) => boolean> = {
  load_skill: (s) => isLoadSkillMissingName(s) || isLoadSkillNotFound(s),
  create_skill: isCreateSkillFailure,
  todo_read: isTodoReadOff,
};

/** Built-in phrases that treat every failure as a failure (they test for the success text). */
const SELF_CHECKING_FAILURE_BUILDERS: ReadonlySet<string> = new Set([
  "click",
  "fill",
  "select_option",
  "see",
  "todo_write",
]);

const PHRASE_BUILDERS: Record<string, PhraseBuilder> = {
  click: (entry, agent) => {
    if (!entry.outcomeSummary.startsWith("Clicked [")) {
      return `${agent} tried to click an element`;
    }
    const desc = extractClickDesc(entry.outcomeSummary);
    return desc ? `${agent} clicked ${describeThing(desc)}` : `${agent} clicked an element`;
  },
  fill: (entry, agent) => {
    const { value } = asRecord(entry.input);
    const valueStr = typeof value === "string" ? value : undefined;
    if (!entry.outcomeSummary.startsWith("Filled [")) {
      return valueStr ? `${agent} tried to enter "${valueStr}"` : `${agent} tried to fill in a field`;
    }
    const desc = extractFillDesc(entry.outcomeSummary);
    const target = desc ? describeThing(desc) : "a field";
    return valueStr ? `${agent} entered "${valueStr}" into ${target}` : `${agent} filled in ${target}`;
  },
  select_option: (entry, agent) => {
    const { option } = asRecord(entry.input);
    const optionStr = typeof option === "string" ? option : undefined;
    if (!entry.outcomeSummary.startsWith('Selected "')) {
      return optionStr ? `${agent} tried to select "${optionStr}"` : `${agent} tried to select an option`;
    }
    return optionStr ? `${agent} selected "${optionStr}"` : `${agent} selected an option`;
  },
  see: (entry, agent) => {
    if (!entry.outcomeSummary.startsWith("Screenshot captured.")) {
      return `${agent} tried to take a screenshot`;
    }
    const { ref } = asRecord(entry.input);
    return typeof ref === "string" && ref
      ? `${agent} took a screenshot of part of the page`
      : `${agent} took a screenshot of the page`;
  },
  snapshot_page: (_entry, agent) => `${agent} looked at the page`,
  query_state: (_entry, agent) => `${agent} checked the app's data`,
  wait_for: (_entry, agent) => `${agent} waited for the page to update`,
  wait: (entry, agent) => {
    const { seconds } = asRecord(entry.input);
    return typeof seconds === "number" ? `${agent} waited ${seconds}s` : `${agent} waited`;
  },
  list_data_sources: (_entry, agent) => `${agent} looked at the available data`,
  query_data: (entry, agent) => {
    const { source } = asRecord(entry.input);
    return typeof source === "string" && source
      ? `${agent} looked through the ${source} data`
      : `${agent} looked through the data`;
  },
  show_generative_ui: (entry, agent) => {
    const { type } = asRecord(entry.input);
    return type === "form"
      ? `${agent} showed you a form`
      : `${agent} showed you some options`;
  },
  search_skills: (entry, agent) => {
    const { query } = asRecord(entry.input);
    return typeof query === "string" && query
      ? `${agent} searched skills for "${query}"`
      : `${agent} searched its skills`;
  },
  load_skill: (entry, agent) => {
    const { name } = asRecord(entry.input);
    const summary = entry.outcomeSummary;
    if (isLoadSkillMissingName(summary))
      return `${agent} could not load a skill — no skill name was given`;
    if (isLoadSkillNotFound(summary))
      return typeof name === "string" && name
        ? `${agent} could not load the ${name} skill — there is no such skill`
        : `${agent} could not load a skill — there is no such skill`;
    return typeof name === "string" && name
      ? `${agent} loaded the ${name} skill`
      : `${agent} loaded a skill`;
  },
  show_chart: (entry, agent) => {
    const { title } = asRecord(entry.input);
    return typeof title === "string" && title
      ? `${agent} drew a chart: ${title}`
      : `${agent} drew a chart`;
  },
  create_skill: (entry, agent) => {
    const { name } = asRecord(entry.input);
    const summary = entry.outcomeSummary;
    if (isCreateSkillFailure(summary)) {
      return typeof name === "string" && name
        ? `${agent} tried to save the ${name} skill`
        : `${agent} tried to save a skill`;
    }
    return typeof name === "string" && name
      ? `${agent} saved the ${name} skill`
      : `${agent} saved a skill`;
  },
  set_schedule: (entry, agent) => {
    const { name, every } = asRecord(entry.input);
    const nameStr = typeof name === "string" && name.trim() ? name.trim() : undefined;
    const humanEvery = formatHumanEvery(every);

    if (nameStr && humanEvery) {
      return `${agent} set the schedule "${nameStr}" to run every ${humanEvery}`;
    }
    if (humanEvery) {
      return `${agent} set a schedule of ${humanEvery}`;
    }
    if (nameStr) {
      return `${agent} set the schedule "${nameStr}"`;
    }
    return `${agent} set a schedule`;
  },
  list_schedules: (_entry, agent) => `${agent} checked what is scheduled`,
  cancel_schedule: (entry, agent) => {
    const { name } = asRecord(entry.input);
    const nameStr = typeof name === "string" && name.trim() ? name.trim() : typeof name === "number" ? `${name}` : undefined;
    return nameStr ? `${agent} cancelled the schedule "${nameStr}"` : `${agent} cancelled a schedule`;
  },
  get_time: (_entry, agent) => `${agent} checked the time`,
  // A committed plan renders as a numbered list whose first line starts
  // "1. [" (todo.ts renderList). Every other non-empty summary is one of the
  // store's rejection strings, so matching the SHAPE avoids hard-coding those
  // strings: if renderList's format ever changes, the phrase degrades to
  // "tried to update" instead of going wrong silently.
  todo_write: (entry, agent) => {
    if (!/^1\. \[/.test(entry.outcomeSummary)) {
      return `${agent} tried to update its plan`;
    }
    const { items, updates } = asRecord(entry.input);
    if (Array.isArray(items)) {
      return items.length === 0
        ? `${agent} cleared its plan`
        : `${agent} set a ${items.length}-step plan`;
    }
    // `updates`, and the malformed-input case that is still a write.
    void updates;
    return `${agent} updated its plan`;
  },
  todo_read: (entry, agent) =>
    isTodoReadOff(entry.outcomeSummary)
      ? `${agent} tried to check its plan`
      : `${agent} checked its plan`,
};

const IN_PROGRESS_PHRASES: Record<string, (agent: string) => string> = {
  click: (agent) => `${agent} is clicking…`,
  fill: (agent) => `${agent} is typing…`,
  select_option: (agent) => `${agent} is selecting an option…`,
  see: (agent) => `${agent} is taking a screenshot…`,
  snapshot_page: (agent) => `${agent} is looking at the page…`,
  query_state: (agent) => `${agent} is checking the app's data…`,
  wait_for: (agent) => `${agent} is waiting for the page to update…`,
  wait: (agent) => `${agent} is waiting…`,
  list_data_sources: (agent) => `${agent} is looking at the available data…`,
  query_data: (agent) => `${agent} is searching the data…`,
  show_generative_ui: (agent) => `${agent} is preparing some options…`,
  search_skills: (agent) => `${agent} is searching its skills…`,
  load_skill: (agent) => `${agent} is loading a skill…`,
  show_chart: (agent) => `${agent} is drawing a chart…`,
  create_skill: (agent) => `${agent} is saving a skill…`,
  set_schedule: (agent) => `${agent} is setting a schedule…`,
  list_schedules: (agent) => `${agent} is checking what is scheduled…`,
  cancel_schedule: (agent) => `${agent} is cancelling a schedule…`,
  get_time: (agent) => `${agent} is checking the time…`,
  todo_write: (agent) => `${agent} is updating its plan…`,
  todo_read: (agent) => `${agent} is checking its plan…`,
};

/** True when a non-live tool call ended because the turn was stopped. */
export function isStoppedToolCall(entry: AuditEntry, status?: ToolCallStatus): boolean {
  const live = status === "waiting" || status === "running";
  return !live && entry.failed === true && entry.outcomeSummary === TOOL_ABORTED_TEXT;
}

function runningPhrase(
  entry: AuditEntry,
  agent: string,
  def: ToolPhraseDef | undefined,
  status: "waiting" | "running",
  passStep: boolean,
): string {
  if (def?.inProgressPhrase) {
    try {
      return passStep
        ? def.inProgressPhrase(agent, { input: asRecord(entry.input), status })
        : def.inProgressPhrase(agent);
    } catch (err) {
      console.error(`Tool inProgressPhrase error for ${entry.name}`, err);
    }
  }
  const inProgress = IN_PROGRESS_PHRASES[entry.name];
  return inProgress ? inProgress(agent) : `${agent} is using ${entry.name}…`;
}

/** Friendly, host-facing phrase for one tool-step audit entry. Falls back
 *  to "{Agent} used the tool {name}" for any tool with no defined phrase
 *  (custom tools, or built-ins not in the friendly set). An unresolved
 *  (empty) outcomeSummary means the tool is still in progress, not failed —
 *  route it to a neutral present-tense phrase instead of the "tried to" wording.
 *  A tool that carries its own phrase wins over the built-in list; a phrase that throws is logged and falls through.
 *  A live call ("waiting" or "running") always uses the running wording; inProgressPhrase gets the input and the status.
 *  A stopped call shows the running wording without a trailing "…" plus " · stopped".
 *  A failed call shows the running wording without a trailing "…" plus " · failed", unless
 *  the tool has its own phrase, or its built-in phrase already words this failure. */
export function baseToolStepPhrase(
  entry: AuditEntry,
  agentShortName?: string,
  toolPhrases?: Map<string, ToolPhraseDef>,
  status?: ToolCallStatus,
): string {
  const agent = agentLabel(agentShortName);
  const def = toolPhrases?.get(entry.name);
  if (isStoppedToolCall(entry, status)) {
    const running = runningPhrase(entry, agent, def, "running", true).replace(/…$/, "");
    return `${running} · stopped`;
  }
  // A live pill ("waiting"/"running") always takes the running wording. A
  // finished line (status absent or "done") keeps today's rule exactly.
  if (status === "waiting" || status === "running") {
    return runningPhrase(entry, agent, def, status, true);
  }
  if (!entry.outcomeSummary && (!entry.images || entry.images.length === 0)) {
    return runningPhrase(entry, agent, def, "running", false);
  }
  if (def?.phrase) {
    try {
      return def.phrase({ input: asRecord(entry.input), outcomeSummary: entry.outcomeSummary, failed: entry.failed === true }, agent);
    } catch (err) {
      // A broken phrase degrades the wording; it never breaks the thread.
      console.error(`Tool phrase error for ${entry.name}`, err);
    }
  }
  if (entry.failed === true && !SELF_CHECKING_FAILURE_BUILDERS.has(entry.name)) {
    const knows = KNOWN_FAILURE_TEXT[entry.name]?.(entry.outcomeSummary) === true;
    if (!knows) {
      const running = runningPhrase(entry, agent, def, "running", true).replace(/…$/, "");
      return `${running} · failed`;
    }
  }
  const builder = PHRASE_BUILDERS[entry.name];
  return builder ? builder(entry, agent) : `${agent} used the tool ${entry.name}`;
}

/** Append the saved-output path to the phrase chosen above. A saved
 *  result without a path (the block could not be saved) gets no suffix. */
export function toolStepPhrase(
  entry: AuditEntry,
  agentShortName?: string,
  toolPhrases?: Map<string, ToolPhraseDef>,
  status?: ToolCallStatus,
): string {
  const phrase = baseToolStepPhrase(entry, agentShortName, toolPhrases, status);
  const saved = parseSavedOutput(entry.outcomeSummary);
  return saved?.saved && saved.path
    ? phrase + " — full output saved to " + saved.path
    : phrase;
}

/** Friendly, host-facing phrase for the permanent compaction transcript row.
 *  Same agent-name resolution as toolStepPhrase (host's agentShortName, or the
 *  "Agent" fallback) — only "done" carries no status suffix. */
export function compactionPhrase(agentShortName: string | undefined, status: CompactionRowStatus): string {
  const agent = agentLabel(agentShortName);
  const suffix =
    status === "running" ? " · running"
    : status === "cancelled" ? " · cancelled"
    : status === "failed" ? " · failed"
    : "";
  return `${agent} compacts its context${suffix}`;
}
