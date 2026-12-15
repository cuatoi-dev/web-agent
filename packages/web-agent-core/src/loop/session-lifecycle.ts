import type { AuditEntry, JournalEntry, TurnFlushRecord } from "./types.js";
export type { TurnFlushRecord } from "./types.js";

export function buildFlushRecord(
  journalDelta: JournalEntry[],
  audit: AuditEntry[]
): TurnFlushRecord {
  return { _kind: "turn_flush", journalDelta, audit };
}

/** Removes a stored tool result that no earlier message called. A stopped turn
 *  could store one, and the model then refuses every later request. */
export function dropOrphanToolResults(records: TurnFlushRecord[]): TurnFlushRecord[] {
  const called = new Set<string>();
  const repair = (entry: JournalEntry): JournalEntry[] => {
    const { role, content } = entry.msg;
    if (!Array.isArray(content)) return [entry];
    if (role !== "tool") {
      for (const part of content) if (part.type === "tool-call") called.add(part.toolCallId);
      return [entry];
    }
    const kept = content.filter((p) => p.type !== "tool-result" || called.has(p.toolCallId));
    if (kept.length === content.length) return [entry];
    return kept.length ? [{ ...entry, msg: { ...entry.msg, content: kept } }] : [];
  };
  return records.map((r) => ({ ...r, journalDelta: r.journalDelta.flatMap(repair) }));
}

export function reconstructState(records: unknown[]): {
  journal: JournalEntry[];
  audit: AuditEntry[];
} {
  const flushRecords = records.filter(
    (r): r is TurnFlushRecord => (r as { _kind?: unknown })?._kind === "turn_flush"
  );
  const journal: JournalEntry[] = flushRecords.flatMap(r => r.journalDelta);
  const last = flushRecords[flushRecords.length - 1];
  return {
    journal,
    audit: last?.audit ?? [],
  };
}
