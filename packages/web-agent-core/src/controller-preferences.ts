// Per-chat user preferences. They live in `SessionMeta.preferences`, so a host's
// own session store receives them with the chat.
import type { SessionPreferences } from "./loop/types.js";
import type { SessionRuntime } from "./controller-runtime.types.js";

/** A new object with `changes` applied. An `undefined` value removes its key. */
function merge(base: Record<string, unknown>, changes: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries({ ...base, ...changes }).filter(([, value]) => value !== undefined));
}

/** A failed save keeps the value in memory. The `await` in `try` also covers a
 *  store that throws at once or has no `saveMeta`. */
async function save(st: SessionRuntime, id: string, preferences: Record<string, unknown>): Promise<void> {
  if (!st.sessionStore) return;
  try {
    await st.sessionStore.saveMeta(id, { preferences });
  } catch (err) {
    console.error("[preferences] saveMeta failed:", err);
  }
}

function change(st: SessionRuntime, changes: Record<string, unknown>): void {
  const id = st.activeSessionId;
  const next = merge(st.preferences, changes);
  st.preferences = next;
  st.editedPreferences.set(id, next);
  const meta = st.sessions.find((s) => s.id === id);
  if (meta) meta.preferences = next;
  void save(st, id, next);
}

/** Makes `id` the active chat. Its preferences change in the same step, because
 *  listeners can run before the session list is loaded again. */
export function activateSession(st: SessionRuntime, id: string, stored?: Record<string, unknown>): void {
  st.activeSessionId = id;
  st.preferences = st.editedPreferences.get(id) ?? stored ?? {};
  const waiting = st.waitingPreferences;
  if (!waiting) return;
  st.waitingPreferences = undefined;
  change(st, waiting);
}

/** The object behind `AgentSession.preferences`. */
export function createSessionPreferences(st: SessionRuntime): SessionPreferences {
  return {
    get: (key) => (st.activeSessionId ? st.preferences : st.waitingPreferences)?.[key],
    set(key, value) {
      if (st.activeSessionId) change(st, { [key]: value });
      else st.waitingPreferences = { ...st.waitingPreferences, [key]: value };
    },
  };
}
