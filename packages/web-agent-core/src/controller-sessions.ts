// Session lifecycle and persistence: opening, creating, switching and deleting
// a session, flushing a turn to the store, the auto-title, and the compaction
// rows a rehydrated journal implies. Moved out of `controller.ts` unchanged —
// each former closure variable is now read from the `SessionRuntime` passed in.
import type { SessionStore } from "./loop/session-store.js";
import { buildFlushRecord, dropOrphanToolResults, reconstructState } from "./loop/session-lifecycle.js";
import { runBareTurn } from "./loop/agent.js";
import { ContextManager, type JournalEntry } from "./loop/context-manager.js";
import type { CompactionObserver, TurnFlushRecord } from "./loop/types.js";
import { runHooks } from "./hooks/run-hooks.js";
import type { TodoItem } from "./todo.js";
import type { CompactionRow } from "./controller.types.js";
import type { SessionRuntime } from "./controller-runtime.types.js";
import { buildUserContent, normaliseInput } from "./utils/types.js";
import type { ContentPart } from "./types.js";
import { activateSession } from "./controller-preferences.js";
import { abort, notifyListeners } from "./controller-state.js";


export function persistTodos(st: SessionRuntime, items: TodoItem[]) {
  const sess = st.sessions.find((s) => s.id === st.activeSessionId);
  if (sess) {
    sess.todos = items;
  }
  if (!st.sessionStore || !st.activeSessionId) return;
  st.sessionStore.saveMeta(st.activeSessionId, { todos: items })
    .catch((err) => console.error("[todo] saveMeta failed:", err));
}

/** Rebuilds the fallback rows a rehydrated journal should show.
 *  Persisted state carries tombstones but never the live `stats` a
 *  `CompactionRow` holds during a run, so every tombstone becomes a "done"
 *  row with no stats: the single-line fallback the render path already has
 *  for exactly this case (`compaction?.status === "done" && !stats`). Without
 *  this, a reloaded or switched-to session has tombstones in its journal but
 *  an empty `compactionRows`, so no compaction row renders at all. */
export function compactionRowsFromJournal(
  st: SessionRuntime,
  journal: JournalEntry[],
): CompactionRow[] {
  const rows: CompactionRow[] = [];
  for (const entry of journal) {
    if (entry.meta.tombstone) {
      rows.push({
        id: `compaction-${++st.compactionRowSeq}`,
        afterTurnId: entry.meta.turnId,
        status: "done",
      });
    }
  }
  return rows;
}

/** The compaction row this session shows while `runCompaction` works. */
export function createCompactionObserver(st: SessionRuntime): CompactionObserver {
  return {
    onStart() {
      st.compactionAbort = new AbortController();
      st.compacting = true;
      const j = st.cm.journal;
      st.activeCompactionRowId = `compaction-${++st.compactionRowSeq}`;
      st.compactionRows.push({
        id: st.activeCompactionRowId,
        afterTurnId: j.length ? j[j.length - 1].meta.turnId : "",
        status: "running",
      });
      notifyListeners(st);
      return st.compactionAbort.signal;
    },
    onSettle(outcome, _error, stats) {
      const row = st.compactionRows.find((r) => r.id === st.activeCompactionRowId);
      if (row) {
        row.status = outcome === "compacted" ? "done" : outcome;
        if (stats) row.stats = stats;
      }
      st.activeCompactionRowId = undefined;
      st.compactionAbort = undefined;
      st.compacting = false;
      notifyListeners(st);
    },
  };
}

export async function refreshSessions(st: SessionRuntime) {
  if (st.sessionStore) {
    st.sessions = await st.sessionStore.loadAllMetadata();
  } else {
    st.sessions = [
      {
        id: st.activeSessionId || "default-session",
        title: "Default Session",
        titleManual: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messageCount: st.cm.journal.length,
      },
    ];
  }
}

/** The size of the newest stored record. A retry rewinds exactly that record. */
function lastRecordSize(records: TurnFlushRecord[]): number {
  return records[records.length - 1]?.journalDelta.length ?? 0;
}

/** How many records one `readRange` call asks for. */
const SESSION_PAGE_SIZE = 200;

/** Every record of a session, oldest-first, read back one page at a time.
 *  Pages arrive newest-block-first, so each is PREPENDED: `reconstructState`
 *  takes `audit` from the LAST record it sees, so a page in the wrong place
 *  silently loses the audit. */
async function loadAllRecords(
  store: SessionStore,
  id: string,
): Promise<TurnFlushRecord[]> {
  const all: TurnFlushRecord[] = [];
  let cursor: number | undefined;
  for (;;) {
    const page = await store.readRange(id, { before: cursor, limit: SESSION_PAGE_SIZE });
    all.unshift(...(page.records as TurnFlushRecord[]));
    if (page.cursor === undefined) break;
    cursor = page.cursor;
  }
  // Repaired here, so the journal and the record sizes stay consistent.
  return dropOrphanToolResults(all);
}

export async function openOrCreateActiveSession(st: SessionRuntime) {
  // Snapshot sessionStore once: this function `await`s across several ticks,
  // and a concurrent updateConfig({ persist: false }) reassigns
  // `st.sessionStore` to undefined mid-flight (buildConfig() runs
  // synchronously). Reading `st.sessionStore` again after an await
  // would then throw "Cannot read properties of undefined (reading
  // 'createSession')" instead of completing the in-flight init.
  const store = st.sessionStore;
  if (!store) {
    activateSession(st, "default-session");
    st.todoStore.reset([]);
    st.flushedJournalLength = 0;
    st.flushedSeq = 0;
    await refreshSessions(st);
    await runHooks(st.agentConfig.hooks, "onSessionStart", { sessionId: st.activeSessionId });
    notifyListeners(st);
    return;
  }

  try {
    const allSessions = await store.loadAllMetadata();
    let sessId = "";
    let loadedJournalLength = 0;
    if (allSessions.length === 0) {
      sessId = crypto.randomUUID();
      const now = Date.now();
      await store.createSession({
        id: sessId,
        title: "",
        titleManual: false,
        createdAt: now,
        updatedAt: now,
        messageCount: 0,
      });
      st.flushedSeq = 0;
    } else {
      sessId = allSessions[0].id;
      st.todoStore.reset(allSessions[0].todos ?? []);
      const records = await loadAllRecords(store, sessId);
      const { journal, audit } = reconstructState(records);
      st.cm.rehydrateState(journal, audit);
      st.compactionRows = compactionRowsFromJournal(st, journal);
      loadedJournalLength = journal.length;
      st.lastRecordEntryCount = lastRecordSize(records);
      st.flushedSeq = allSessions[0].lastSeq ?? 0;
    }

    activateSession(st, sessId, allSessions[0]?.preferences);
    st.flushedJournalLength = loadedJournalLength;
    await refreshSessions(st);
  } catch (err) {
    console.error("[session] init failed:", err);
  }
  await runHooks(st.agentConfig.hooks, "onSessionStart", { sessionId: st.activeSessionId });
  notifyListeners(st);
}

export function flushTurn(st: SessionRuntime) {
  if (!st.sessionStore || !st.activeSessionId) return;
  const newEntries = st.cm.journal.slice(st.flushedJournalLength);
  // The real size of the record about to be written, so a resume can
  // rewind exactly this record. A turn that also compacts flushes twice, so
  // this is NOT the size of the turn.
  st.lastRecordEntryCount = newEntries.length;
  st.flushedJournalLength = st.cm.journal.length;
  const record = buildFlushRecord(newEntries, st.cm.audit);
  st.flushedSeq += 1;
  // The history list reads `st.sessions`, so it gets the same values as the
  // store, in the store's order (newest first).
  const patch = { updatedAt: Date.now(), messageCount: st.cm.journal.length };
  st.sessions = st.sessions
    .map((s) => (s.id === st.activeSessionId ? { ...s, ...patch } : s))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  st.sessionStore
    .appendRecords(st.activeSessionId, [record])
    .catch((err) => console.error("[session] appendRecords failed:", err));
  st.sessionStore
    .saveMeta(st.activeSessionId, patch)
    .catch((err) => console.error("[session] saveMeta failed:", err));
}

export async function createSession(st: SessionRuntime): Promise<void> {
  const previous = st.sessionTransition;
  let release!: () => void;
  const transition = new Promise<void>((resolve) => { release = resolve; });
  st.sessionTransition = transition;
  try {
    if (previous) await previous;
    leaveSession(st, true);

    const sessionId = crypto.randomUUID();
    if (st.sessionStore) {
      const now = Date.now();
      await st.sessionStore.createSession({
        id: sessionId,
        title: "",
        titleManual: false,
        createdAt: now,
        updatedAt: now,
        messageCount: 0,
      });
    }

    st.toolBlocks.clear();
    st.toolBlocksVersion++;
    st.turnCache.clear();
    st.cachedStateMessages = null;
    st.cachedStateKey = "";
    st.cachedContextWindow = null;
    st.cachedContextWindowUsage = null;
    st.compactionRows = [];
    st.activeCompactionRowId = undefined;
    st.queuedMessages = [];
    // A new session starts with no banner from the old one (for example
    // "Turn was aborted." left behind when the user stopped a turn), but a
    // required tool-provider failure is still true: keep that one visible.
    st.error = st.providerError;
    st.flushedJournalLength = 0;
    st.flushedSeq = 0;
    st.cm = new ContextManager(st.agentConfig.context);
    st.initAgent({ preserveJournal: true });
    activateSession(st, sessionId);
    st.scheduler.clearAll();
    st.todoStore.reset([]);
    await refreshSessions(st);
    notifyListeners(st);
  } finally {
    release();
    if (st.sessionTransition === transition) st.sessionTransition = undefined;
  }
}

/** Journals the input of a turn that has not journaled it yet. */
export function journalPendingInput(st: SessionRuntime) {
  if (st.pendingInput === undefined) return;
  const input = normaliseInput(st.pendingInput);
  st.pendingInput = undefined;
  st.cm.appendUser(
    { role: "user", content: buildUserContent(input) as string | ContentPart[] },
    input.userDisplayText,
    input.promptMeta,
  );
}

/** Stores what a running turn has written so far, as an aborted turn, in the
 *  session that is still active. A session change makes that turn stale, so its
 *  own end-of-turn flush never runs. */
function flushInterruptedTurn(st: SessionRuntime) {
  journalPendingInput(st);
  if (st.cm.journal.length <= st.flushedJournalLength) return;
  st.cm.journal[st.cm.journal.length - 1].meta.failed = {
    message: "Turn was aborted.",
    retryable: false,
  };
  flushTurn(st);
}

/** Ends the work of the active session before another session replaces it.
 *  `keep` stores what a running turn wrote; it is false when the session is
 *  being removed. Nothing the old turn does later reaches the next session. */
function leaveSession(st: SessionRuntime, keep: boolean) {
  // A stopped turn is no longer `running` but may not have stored itself yet.
  const open = st.running || st.openTurn !== undefined;
  if (st.running || st.compacting) abort(st);
  if (open && keep) flushInterruptedTurn(st);
  st.pendingInput = undefined;
  // The next session does not wait for the turn that is left behind.
  st.openTurn = undefined;
  st.sessionEpoch++;
  // The left turn's pills never reach the next session.
  st.liveStep = undefined;
  st.liveVersion++;
  st.compactionRequested = false;
  st.compactionFollowUp = undefined;
  st.compactionUnconfirmedAttempts = 0;
}

export async function switchSession(st: SessionRuntime, id: string): Promise<void> {
  // With a switch or a new session pending, `activeSessionId` is about to
  // change, so a request for it must wait and then decide: the last call wins.
  if (!st.sessionTransition && st.activeSessionId === id) return;
  const previous = st.sessionTransition;
  let release!: () => void;
  const transition = new Promise<void>((resolve) => { release = resolve; });
  st.sessionTransition = transition;
  try {
    if (previous) await previous;
    if (st.activeSessionId === id) return;
    leaveSession(st, true);

    st.toolBlocks.clear();
    st.toolBlocksVersion++;
    st.cachedContextWindow = null;
    st.cachedContextWindowUsage = null;
    st.activeCompactionRowId = undefined;
    st.queuedMessages = [];

    if (st.sessionStore) {
      const metas = await st.sessionStore.loadAllMetadata();
      const records = await loadAllRecords(st.sessionStore, id);
      const { journal, audit } = reconstructState(records);
      st.turnCache.clear();
      st.cachedStateMessages = null;
      st.cachedStateKey = "";
      st.flushedJournalLength = journal.length;
      st.lastRecordEntryCount = lastRecordSize(records);
      st.flushedSeq = metas.find((m) => m.id === id)?.lastSeq ?? 0;
      // A fresh manager, not rehydrateState on the old one: the old turn's
      // closure still holds the previous cm, so its late recordStep() writes
      // land there and never in the switched-to journal.
      const nextCm = new ContextManager(st.agentConfig.context);
      nextCm.rehydrateState(journal, audit);
      st.cm = nextCm;
      // The agent records each step into the manager it was built with.
      st.initAgent({ preserveJournal: true });
      st.compactionRows = compactionRowsFromJournal(st, journal);
      activateSession(st, id, metas.find((m) => m.id === id)?.preferences);
    } else {
      st.turnCache.clear();
      st.cachedStateMessages = null;
      st.cachedStateKey = "";
      st.flushedJournalLength = 0;
      st.flushedSeq = 0;
      st.compactionRows = [];
      st.cm = new ContextManager(st.agentConfig.context);
      st.initAgent({ preserveJournal: true });
      activateSession(st, id);
    }
    st.scheduler.clearAll();
    // A switch drops the error of the session we left (for example
    // "Turn was aborted.") but keeps a still-true required tool-provider
    // failure, the same way createSession does.
    st.error = st.providerError;
    await refreshSessions(st);
    const switchedMeta = st.sessions.find((s) => s.id === id);
    st.todoStore.reset(switchedMeta?.todos ?? []);
    notifyListeners(st);
  } finally {
    release();
    if (st.sessionTransition === transition) st.sessionTransition = undefined;
  }
}

export async function deleteSession(st: SessionRuntime, id: string): Promise<void> {
  if (st.activeSessionId === id) leaveSession(st, false);
  if (st.sessionStore) {
    await st.sessionStore.deleteByIds([id]);
  }
  st.editedPreferences.delete(id);
  if (st.activeSessionId === id) {
    await createSession(st);
  } else {
    await refreshSessions(st);
    notifyListeners(st);
  }
}

export async function clearAllSessions(st: SessionRuntime): Promise<void> {
  leaveSession(st, false);
  if (st.sessionStore) {
    const all = await st.sessionStore.loadAllMetadata();
    if (all.length) await st.sessionStore.deleteByIds(all.map((m) => m.id));
  }
  st.editedPreferences.clear();
  await createSession(st);
}

export async function setTitle(st: SessionRuntime, id: string, t: string): Promise<void> {
  if (st.sessionStore) {
    await st.sessionStore.saveMeta(id, { title: t, titleManual: true });
  }
  await refreshSessions(st);
  notifyListeners(st);
}

export async function autoTitle(st: SessionRuntime): Promise<void> {
  if (!st.sessionStore || !st.activeSessionId) return;
  const targetSessionId = st.activeSessionId;
  const transcript = buildTitleTranscript(st.cm.journal);
  if (!transcript.trim()) return;

  const prompt =
    "Summarize the following conversation as a short UI title of 3-6 words. " +
    "Reply with ONLY the title text, no quotes, no punctuation at the end.\n\n" +
    transcript;

  try {
    const raw = await runBareTurn(prompt, st.agentConfig, { fetch: st.agentConfig.fetch });
    const title = (raw || "").trim().replace(/^["']|["']$/g, "").slice(0, 80);
    if (!title) return;
    await st.sessionStore.saveMeta(targetSessionId, { title, titleManual: false });
    await refreshSessions(st);
    notifyListeners(st);
  } catch (err) {
    console.error("[autotitle] generation failed:", err);
  }
}

export function buildTitleTranscript(journal: JournalEntry[]): string {
  const lines: string[] = [];
  for (const entry of journal) {
    const role = entry.msg?.role;
    if (role !== "user" && role !== "assistant") continue;
    let text: string;
    if (role === "user" && entry.meta?.userDisplayText !== undefined) {
      text = entry.meta.userDisplayText;
    } else {
      text = typeof entry.msg.content === "string"
        ? entry.msg.content
        : Array.isArray(entry.msg.content)
          ? entry.msg.content.map((p) => (p as { text?: string })?.text ?? "").join(" ")
          : "";
      if (!text.trim() && entry.meta?.userDisplayText !== undefined) {
        text = entry.meta.userDisplayText;
      }
    }
    if (text.trim()) lines.push(`${role}: ${text.trim()}`);
  }
  return lines.join("\n").slice(0, 1500);
}
