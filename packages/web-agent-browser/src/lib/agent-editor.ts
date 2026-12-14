import type { ListedAgent } from "./agent-store.types";
import type { AgentDraft, AgentEditorDeps, AgentEditorHandle, EditForm } from "./agent-editor.types";
import type { McpToolListResult, McpStore } from "./mcp-store.types";
import { EMPTY_MCP_STORE } from "./mcp-store";
import { readAgentStore } from "./agent-store";
import { NEW_AGENT_ID, renderAgents } from "./agent-cards";
import { buildEditForm } from "./agent-edit-form";
import {
  addAgent,
  draftFromAgent,
  emptyDraft,
  makeId,
  resetAgent,
  saveAgent,
  takenIds,
  validateDraft,
} from "./agent-edit-rules";
import { deleteAgent, deleteMessage, ownedSkillCount } from "./agent-delete";
import { openDeleteDialog } from "./agent-delete-dialog";
import type { ModelContext } from "./types";
import { EMPTY_MODEL_STORE, listModels } from "./model-store";
import { modelOptions, skillNames, toolGroups } from "./agent-options";

/** The Agents tab state machine: one card open at a time, the new card
 *  included. Resolves after the first paint. */
export async function mountAgentEditor(deps: AgentEditorDeps): Promise<AgentEditorHandle> {
  const { container, brand, storage, addButton, deleteDatabase, onAgentDeleted } = deps;
  // The model list as the options page has it now. A model turned
  // on or off on the Models tab shows here after the page is reopened.
  const modelStore = deps.modelStore ?? EMPTY_MODEL_STORE;
  const models: ModelContext = { entries: listModels(brand, modelStore), store: modelStore };
  const lists = { tools: toolGroups(brand), skills: skillNames(brand), models: modelOptions(models.entries) };
  let store = await readAgentStore(storage);
  const memoryEnabled: Record<string, boolean> = { ...(deps.memoryEnabled ?? {}) };
  let editingId: string | null = null;
  let draft: AgentDraft | null = null;
  let form: EditForm | null = null;
  // The MCP tool lists are fetched once per server per editor open: a
  // tick/untick/tick cycle must not connect three times.
  let mcpCache = new Map<string, Promise<McpToolListResult>>();

  const onMemoryToggle = (agentId: string, on: boolean): void => {
    memoryEnabled[agentId] = on;
    deps.onMemoryToggle?.(agentId, on);
  };

  const paint = (): void => {
    renderAgents(
      container,
      brand,
      store,
      { editingId, onEdit, editBody, memoryEnabled, onMemoryToggle },
      models,
    );
    // Add agent is disabled while a card is open.
    addButton.disabled = editingId !== null;
  };

  const closeAndReload = async (): Promise<void> => {
    editingId = null;
    draft = null;
    form = null;
    store = await readAgentStore(storage);
    paint();
    await deps.onAgentChanged?.();
  };

  function onEdit(agent: ListedAgent): void {
    if (editingId !== null) return;
    editingId = agent.id;
    mcpCache = new Map();
    draft = draftFromAgent(agent);
    paint();
  }

  function onAdd(): void {
    if (editingId !== null) return;
    editingId = NEW_AGENT_ID;
    mcpCache = new Map();
    draft = emptyDraft();
    paint();
  }

  async function onDelete(agent: ListedAgent): Promise<void> {
    const n = await ownedSkillCount(storage, agent.id);
    const dialog = await openDeleteDialog(deleteMessage(agent.displayName, n));
    if (!dialog.confirmed) return; // the dialog is closed; the card stays in edit mode
    await deleteAgent(storage, agent.id, deleteDatabase);
    dialog.close();
    await closeAndReload();
    await onAgentDeleted();
  }

  function editBody(agent: ListedAgent): HTMLElement {
    // editBody is called only for the card whose id is editingId, after onEdit
    // or onAdd set draft.
    const d = draft as AgentDraft;
    const isNew = agent.id === NEW_AGENT_ID;
    const mcpStore: McpStore = deps.getMcpStore?.() ?? EMPTY_MCP_STORE;
    form = buildEditForm(agent, d, brand, lists, {
      onCancel: () => {
        editingId = null; // nothing written; a new card disappears
        draft = null;
        form = null;
        paint();
      },
      onSave: () => {
        form?.pruneMcp(); // drop tool names a listed server no longer offers
        const errs = validateDraft(d, agent.origin);
        if (Object.keys(errs).length > 0) {
          form?.showErrors(errs); // keep the card open; write nothing
          return;
        }
        if (isNew) {
          void addAgent(storage, brand, d).then(closeAndReload);
          return;
        }
        void saveAgent(storage, brand, agent, d).then(closeAndReload);
      },
      onReset: () => {
        void resetAgent(storage, agent.id).then(closeAndReload);
      },
      onDelete: agent.origin === "user" && !isNew ? () => void onDelete(agent) : null,
      idHint: isNew ? (name) => makeId(name.trim(), takenIds(brand, store)) : null,
      ...(deps.onOpenMcpTab !== undefined ? { onOpenMcpTab: deps.onOpenMcpTab } : {}),
    }, {
      store: mcpStore,
      ...(deps.mcpConnect !== undefined ? { connect: deps.mcpConnect } : {}),
      cache: mcpCache,
    });
    return form.root;
  }

  addButton.addEventListener("click", onAdd);
  paint();
  return {
    reload: async (): Promise<void> => {
      store = await readAgentStore(storage);
      if (editingId === null) {
        paint();
        return;
      }
      // Keep the open card's draft in sync with MCP server additions/deletions
      // without discarding the user's unsaved edits in other fields.
      const mcpStore: McpStore = deps.getMcpStore?.() ?? EMPTY_MCP_STORE;
      const validNames = new Set([
        ...(brand.mcp ?? []).map((s) => s.name),
        ...mcpStore.servers.map((s) => s.name),
      ]);
      if (draft !== null) {
        for (const name of Object.keys(draft.mcp)) {
          if (!validNames.has(name)) delete draft.mcp[name];
        }
      }
      for (const name of [...mcpCache.keys()]) {
        if (!validNames.has(name)) mcpCache.delete(name);
      }
      form?.refreshMcp({
        store: mcpStore,
        ...(deps.mcpConnect !== undefined ? { connect: deps.mcpConnect } : {}),
        cache: mcpCache,
      });
    },
  };
}
