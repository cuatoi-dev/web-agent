// The shapes for the agent card editor (agent-edit-rules.ts,
// agent-edit-form.ts, agent-editor.ts, and the view hook in agent-cards.ts).

import type { ChatSuggestion } from "@cuatoi/web-agent-lit";
import type { AgentBrand, BrandAgent, ModelStore } from "./types";
import type { AgentStorage, ListedAgent } from "./agent-store.types";
import type { MultiSelectGroup, MultiSelectValue } from "./multi-select.types";
import type { McpToolChoice } from "./brand-mcp.types";
import type { McpConnectFn, McpStore, McpToolListResult } from "./mcp-store.types";

export interface AgentDraft {
  displayName: string;
  description: string;
  instructions: string;
  /** A ModelRef; null = "Use the options page model". */
  model: string | null;
  tools: MultiSelectValue;
  excludeTools: string[];
  skills: MultiSelectValue;
  excludeSkills: string[];
  /** server name → tool choice. Always present; `{}` = no MCP servers. */
  mcp: Record<string, McpToolChoice>;
  /** Always 3 rows in the editor form (padded with `{ label: "", prompt: "" }`). */
  suggestions: ChatSuggestion[];
}

/** The fields validation can report on, in form order. */
export type AgentDraftField =
  | "displayName" | "description" | "instructions" | "skills" | "tools" | "mcp";

export type AgentDraftErrors = Partial<Record<AgentDraftField, string>>;

/** One option of the agent editor's Model select. */
export interface AgentModelOption {
  value: string;
  text: string;
}

export interface AgentEditLists {
  tools: MultiSelectGroup[];
  skills: MultiSelectGroup[];
  /** The enabled models, as "label — provider". */
  models: AgentModelOption[];
}

export interface EditFormHandlers {
  onCancel(): void;
  onSave(): void;
  onReset(): void;
  /** Non-null only for a saved user agent; shows Delete agent. */
  onDelete: (() => void) | null;
  /** Non-null only for the new card; returns the id the hint shows
   *  for the display name typed so far. */
  idHint: ((displayName: string) => string) | null;
  /** Switches the options page to the MCP tab; the empty-state link. */
  onOpenMcpTab?: () => void;
}

export interface EditForm {
  root: HTMLElement;
  showErrors(errors: AgentDraftErrors): void;
  /** Repaints the MCP servers section in place from the current draft and store. */
  refreshMcp(mcp: AgentMcpDeps): void;
  /** Drops, from the draft, tool names a listed MCP server no longer offers
   *  (pruneMcpOnSave). Called by onSave before validateDraft. */
  pruneMcp(): void;
}

/** Passed to renderAgents to switch a card into edit mode and wire per-card switches. */
export interface CardView {
  editingId: string | null;
  onEdit(agent: ListedAgent): void;
  /** Called once, for the card whose id is editingId. */
  editBody(agent: ListedAgent): HTMLElement;
  /** Current user switches (`settings.memoryEnabled`). */
  memoryEnabled?: Record<string, boolean>;
  /** Called when the user flips an agent's Memory switch. */
  onMemoryToggle?: (agentId: string, on: boolean) => void;
}

export interface AgentEditorDeps {
  container: HTMLElement;
  /** The brand as brand.json holds it — never the merged brand. */
  brand: AgentBrand;
  storage: AgentStorage;
  /** `#add-agent-btn`. Enabled while no card is open. */
  addButton: HTMLButtonElement;
  /** `indexedDB.deleteDatabase` in the page; a fake in unit tests. Not awaited. */
  deleteDatabase: (name: string) => void;
  /** Called after a delete has been written and the cards repainted, so the
   *  options page can repaint the Skills tab list. */
  onAgentDeleted: () => Promise<void>;
  /** Called after an agent edit, add, or reset is written so other tabs can refresh. */
  onAgentChanged?: () => Promise<void>;
  /** The stored model store, read by the options page. Absent in
   *  unit tests that do not care; the empty store is used then. */
  modelStore?: ModelStore;
  /** Initial `settings.memoryEnabled` map. Defaults to `{}`. */
  memoryEnabled?: Record<string, boolean>;
  /** Persists `settings.memoryEnabled[agentId]`. */
  onMemoryToggle?: (agentId: string, on: boolean) => void;
  /** The MCP tab's store, read each time a card opens. Defaults to the empty store. */
  getMcpStore?: () => McpStore;
  /** Test seam replacing `connectMcpClient` when the editor lists tools. */
  mcpConnect?: McpConnectFn;
  /** Switches the options page to the MCP tab. Wired to the empty-state link. */
  onOpenMcpTab?: () => void;
}

/** The open Delete agent dialog, as `openDeleteDialog` resolves it. */
export interface DeleteDialogResult {
  /** true = the user selected Delete agent; false = Cancel or Escape. */
  confirmed: boolean;
  /** Closes and removes the dialog. Safe to call more than once. On Cancel
   *  and Escape it has already been called. */
  close(): void;
}

/** The MCP server list state and test seams for the editor's MCP section. */
export interface AgentMcpDeps {
  /** The MCP tab's store: brand keys and the user's servers. */
  store: McpStore;
  /** Test seam replacing `connectMcpClient`. */
  connect?: McpConnectFn;
  /** One entry per server per editor open. */
  cache: Map<string, Promise<McpToolListResult>>;
}

/** Options for `mountAgentMcpSection` (`agent-mcp-section.ts`). */
export interface AgentMcpSectionOptions extends AgentMcpDeps {
  /** Prefix for every element id, e.g. `edit-tesagent`. */
  id: string;
  /** Read and written in place: the section never copies the draft. */
  draft: AgentDraft;
  brand: AgentBrand;
  /** The empty-state link. Without it the link is not rendered. */
  onOpenMcpTab?: () => void;
}

/** What `mountAgentMcpSection` returns. */
export interface AgentMcpSection {
  root: HTMLElement;
  /** The focusable element that carries the validation error: the server
   *  combobox, or the empty-state block when there is no server. */
  box: HTMLElement;
  /** server name → the tool names that server listed in this editor open.
   *  A server still listing, or whose listing failed, has no entry. */
  listed(): ReadonlyMap<string, readonly string[]>;
}

/** Options for `mountAgentSuggestionsSection` (`agent-suggestions-section.ts`). */
export interface AgentSuggestionsSectionOptions {
  /** Prefix for every element id, e.g. `edit-tesagent`. */
  id: string;
  /** Read and written in place: the section never copies the draft. */
  draft: AgentDraft;
  /** The brand.json entry for a brand agent, or undefined for a user agent. */
  brandAgent?: BrandAgent;
}

/** What `mountAgentEditor` resolves with. */
export interface AgentEditorHandle {
  /** Re-reads the stored agents and repaints. Does nothing while a card is open. */
  reload(): Promise<void>;
}
