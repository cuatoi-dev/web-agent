import {
  AGENT_EDITS_KEY,
  USER_AGENTS_KEY,
  chromeAgentStorage,
  mergedBrand,
  readAgentStore,
} from "./agent-store";
import { MCP_BRAND_KEYS_KEY, MCP_SERVERS_KEY, readMcpStore } from "./mcp-store";
import type { McpStore } from "./mcp-store.types";
import { MODEL_STORE_KEY, listModels, readModelStore } from "./model-store";
import { SETTINGS_KEY, parseMemoryEnabled } from "./settings";
import type { AgentBrand, ModelContext } from "./types";

const WATCHED_KEYS = [
  AGENT_EDITS_KEY,
  USER_AGENTS_KEY,
  MODEL_STORE_KEY,
  MCP_SERVERS_KEY,
  MCP_BRAND_KEYS_KEY,
];

/** Subscribes to saved agent, model, and MCP store changes in `chrome.storage.local`
 *  and serializes reloads so the side panel never sees a half-updated snapshot. */
export function watchSavedAgentSettings(
  brand: AgentBrand,
  onUpdate: (next: { merged: AgentBrand; models: ModelContext; mcpStore: McpStore }) => void,
): () => void {
  let refreshQueue = Promise.resolve();
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ): void => {
    if (area !== "local" || !WATCHED_KEYS.some((key) => key in changes)) return;
    refreshQueue = refreshQueue
      .then(async () => {
        const [nextStore, nextModelStore, nextMcpStore] = await Promise.all([
          readAgentStore(chromeAgentStorage),
          readModelStore(),
          readMcpStore(),
        ]);
        const merged = mergedBrand(brand, nextStore);
        const models: ModelContext = { entries: listModels(brand, nextModelStore), store: nextModelStore };
        onUpdate({ merged, models, mcpStore: nextMcpStore });
      })
      .catch((err: unknown) => {
        console.error("[web-agent] failed to refresh saved agent settings:", err);
      });
  };
  chrome.storage.onChanged.addListener(listener);
  return () => {
    chrome.storage.onChanged.removeListener(listener);
  };
}

/** Subscribes to `SETTINGS_KEY` memory toggle changes in `chrome.storage.local`. */
export function watchMemorySetting(
  onChange: (memoryEnabled: Record<string, boolean>) => void,
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ): void => {
    if (area !== "local" || !(SETTINGS_KEY in changes)) return;
    const nextRaw: unknown = changes[SETTINGS_KEY].newValue;
    const nextObj: { memoryEnabled?: unknown } = nextRaw !== null && typeof nextRaw === "object"
      ? nextRaw
      : {};
    onChange(parseMemoryEnabled(nextObj.memoryEnabled));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => {
    chrome.storage.onChanged.removeListener(listener);
  };
}
