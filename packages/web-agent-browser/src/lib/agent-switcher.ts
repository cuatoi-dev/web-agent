import { resolveAgent } from "./brand-capabilities";
import type { AgentBrand, BrandAgent } from "./types";
import type {
  AgentSwitcher,
  AgentSwitcherDeps,
  PanelEntry,
} from "./agent-switcher.types";

export type { AgentSwitcher, AgentSwitcherDeps, SwitchablePanel } from "./agent-switcher.types";

/** The side panel agents in list order: the brand's default agent first, then
 *  the rest by display name. */
export function orderAgents(brand: AgentBrand): BrandAgent[] {
  const first = brand.agents.find((a) => a.id === brand.defaultAgent);
  const rest = brand.agents
    .filter((a) => a.id !== brand.defaultAgent)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  return first ? [first, ...rest] : rest;
}

/** One panel per agent, created the first time the agent is shown and kept,
 *  hidden, afterwards. A panel built before the latest saved settings is
 *  replaced before it is shown again. Switching away from a busy agent asks
 *  first. */
export function createAgentSwitcher(deps: AgentSwitcherDeps): AgentSwitcher {
  const panels = new Map<string, PanelEntry>();
  const busy = new Map<string, boolean>();
  let activeId = "";

  function removeEntry(entry: PanelEntry): void {
    entry.el.remove();
    entry.el.dispose?.();
  }

  function buildEntry(agent: BrandAgent): PanelEntry {
    const el = deps.buildPanel(agent);
    // detail.running is true while a turn runs or the session compacts
    // (web-agent-lit/src/chat-ui/chat-panel-session.ts:99-109).
    el.addEventListener("agent-running-change", (e) => {
      busy.set(agent.id, (e as CustomEvent<{ running: boolean }>).detail.running);
    });
    deps.container.appendChild(el);
    const entry: PanelEntry = { el, generation: deps.getGeneration() };
    panels.set(agent.id, entry);
    return entry;
  }

  function ensureFresh(agent: BrandAgent): PanelEntry {
    const existing = panels.get(agent.id);
    if (!existing) return buildEntry(agent);
    if (existing.generation >= deps.getGeneration()) return existing;
    const fresh = buildEntry(agent);
    removeEntry(existing);
    return fresh;
  }

  function show(agent: BrandAgent): void {
    ensureFresh(agent);
    for (const [id, entry] of panels) entry.el.hidden = id !== agent.id;
    activeId = agent.id;
    deps.onShow(agent);
    deps.saveLastId(agent.id);
  }

  async function select(nextId: string): Promise<void> {
    if (nextId === activeId) return;
    const brand = deps.getBrand();
    const current = brand.agents.find((a) => a.id === activeId);
    const next = brand.agents.find((a) => a.id === nextId);
    const entry = panels.get(activeId);
    if (!current || !next || !entry) return;

    if (busy.get(activeId) === true) {
      const ok = await deps.confirm(entry.el, {
        action: "switch_agent",
        title: `Switch to ${next.displayName}?`,
        message: `${current.displayName} is still working. Stop it and switch to ${next.displayName}?`,
        confirmLabel: "Stop and switch",
        cancelLabel: "Cancel",
      });
      // The combo keeps showing the current agent; its turn keeps running.
      if (!ok) return;
      entry.el.stop();
    }
    show(next);
  }

  function onNewChat(): void {
    const entry = panels.get(activeId);
    if (!entry || entry.generation >= deps.getGeneration()) return;
    const brand = deps.getBrand();
    const agent = brand.agents.find((a) => a.id === activeId);
    if (!agent) {
      // The active agent was deleted. Its open chat stayed until this new chat;
      // now drop it and move to the default agent.
      panels.delete(activeId);
      removeEntry(entry);
      const fallback = resolveAgent(brand, undefined);
      if (fallback) show(fallback);
      return;
    }
    show(agent);
  }

  return { show, select, activeId: () => activeId, onNewChat };
}
