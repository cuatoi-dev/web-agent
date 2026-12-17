import { z } from "zod";
import { Temporal } from "temporal-polyfill";
import type { CustomToolDef, ToolContext, ToolOutcome } from "./types.js";
import type {
  DateTimeCalcClock,
  DateTimeCalcField,
  DateTimeCalcOperation,
  DateTimeCalcUnit,
} from "./date-time-calc.types.js";
import { unknownTimezoneMessage } from "./get-time.js";

const USES: Record<DateTimeCalcOperation, readonly DateTimeCalcField[]> = {
  now: ["timezone"],
  difference: ["from", "to", "unit", "timezone"],
  add: ["date", "amount", "unit", "timezone"],
  subtract: ["date", "amount", "unit", "timezone"],
};
const NEEDS: Record<DateTimeCalcOperation, readonly DateTimeCalcField[]> = {
  now: [],
  difference: ["from", "to"],
  add: ["date", "amount", "unit"],
  subtract: ["date", "amount", "unit"],
};
const CHECKED_FIELDS: readonly DateTimeCalcField[] = [
  "from", "to", "date", "amount", "unit", "timezone",
];
const DATE_FIELDS = ["from", "to", "date"] as const;
const WHOLE_NUMBER_UNITS: readonly DateTimeCalcUnit[] = [
  "years", "months", "weeks", "business_days",
];
const EXAMPLE_JSON: Partial<Record<DateTimeCalcOperation, string>> = {
  difference: '{"operation": "difference", "from": "now", "to": "2026-12-25"}',
  add: '{"operation": "add", "date": "now", "amount": 7, "unit": "days"}',
  subtract: '{"operation": "subtract", "date": "now", "amount": 7, "unit": "days"}',
};
const DATE_INPUT_RE = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::(\d{2}))?)?(Z|[+-]\d{2}:\d{2})?$/;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const SINGULAR_UNIT: Record<DateTimeCalcUnit, string> = {
  years: "year", months: "month", weeks: "week", days: "day",
  hours: "hour", minutes: "minute", seconds: "second", business_days: "business day",
};

export const dateTimeCalcInputSchema = z
  .object({
    operation: z
      .enum(["now", "difference", "add", "subtract"])
      .describe('Operation: "now" reads the current date and time; "difference" finds the time between "from" and "to"; "add" and "subtract" move "date" by "amount" of "unit".'),
    from: z
      .string()
      .optional()
      .describe('Start date for "difference". YYYY-MM-DD, YYYY-MM-DDTHH:mm, YYYY-MM-DDTHH:mm:ss, any of those with Z or ±HH:mm, or "now".'),
    to: z
      .string()
      .optional()
      .describe('End date for "difference". Same formats as "from": YYYY-MM-DD, YYYY-MM-DDTHH:mm, YYYY-MM-DDTHH:mm:ss, any of those with Z or ±HH:mm, or "now".'),
    date: z
      .string()
      .optional()
      .describe('Date for "add" or "subtract". YYYY-MM-DD, YYYY-MM-DDTHH:mm, YYYY-MM-DDTHH:mm:ss, any of those with Z or ±HH:mm, or "now".'),
    amount: z
      .number()
      .optional()
      .describe('Number of units for "add" or "subtract". Must be 0 or more. Must be a whole number when "unit" is years, months, weeks or business_days.'),
    unit: z
      .enum(["years", "months", "weeks", "days", "hours", "minutes", "seconds", "business_days"])
      .optional()
      .describe('Unit for "difference", "add" or "subtract". For "difference" the default is days.'),
    timezone: z
      .string()
      .optional()
      .describe('Optional IANA timezone name, for example "Asia/Singapore", "Europe/London" or "UTC". Omit it to use the system timezone.'),
  })
  .strict();

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function stamp(zdt: Temporal.ZonedDateTime): string {
  return `${String(zdt.year).padStart(4, "0")}-${pad2(zdt.month)}-${pad2(zdt.day)} ` +
    `${pad2(zdt.hour)}:${pad2(zdt.minute)}:${pad2(zdt.second)}`;
}

function weekday(zdt: Temporal.ZonedDateTime): string {
  return WEEKDAYS[zdt.dayOfWeek - 1];
}

function monthName(zdt: Temporal.ZonedDateTime): string {
  return MONTHS[zdt.month - 1];
}

function unitWord(n: number, unit: DateTimeCalcUnit): string {
  if (n === 1) return SINGULAR_UNIT[unit];
  return unit === "business_days" ? "business days" : unit;
}

function formatNumber(x: number): string {
  const rounded = Math.round(x * 100) / 100;
  return String(rounded === 0 ? 0 : rounded);
}

function formatBreakdown(ms: number): string {
  let seconds = Math.floor(Math.abs(ms) / 1000);
  const days = Math.floor(seconds / 86400);
  seconds -= days * 86400;
  const hours = Math.floor(seconds / 3600);
  seconds -= hours * 3600;
  const minutes = Math.floor(seconds / 60);
  seconds -= minutes * 60;
  const parts: Array<[number, DateTimeCalcUnit]> = [
    [days, "days"], [hours, "hours"], [minutes, "minutes"], [seconds, "seconds"],
  ];
  const out = parts
    .filter(([n]) => n > 0)
    .map(([n, u]) => `${n} ${unitWord(n, u)}`);
  return out.length > 0 ? out.join(" ") : "0 seconds";
}

/** Flat one-level objects only (every skill example is flat). Exact spacing is part of the decided text. */
export function formatInputJson(input: Record<string, unknown>): string {
  return "{" + Object.entries(input)
    .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`)
    .join(", ") + "}";
}

function parseDateInput(
  value: string,
  zone: string,
  now: Temporal.ZonedDateTime,
): Temporal.ZonedDateTime | null {
  const trimmed = value.trim();
  if (trimmed === "now") return now;
  const match = DATE_INPUT_RE.exec(trimmed);
  if (!match) return null;
  const [, datePart, hm, , offset] = match;
  try {
    if (offset !== undefined) {
      const iso = hm === undefined
        ? `${datePart}T00:00:00${offset}`
        : trimmed;
      return Temporal.Instant.from(iso).toZonedDateTimeISO(zone);
    }
    const wall = hm === undefined ? `${datePart}T00:00:00` : trimmed;
    // No disambiguation option: Temporal's default "compatible" resolves a DST
    // gap or overlap, as decided in the plan.
    return Temporal.PlainDateTime.from(wall).toZonedDateTime(zone);
  } catch {
    return null;
  }
}

function countWeekdaysBetween(
  start: Temporal.PlainDate,
  end: Temporal.PlainDate,
): number {
  let count = 0;
  let cursor = start.add({ days: 1 });
  while (Temporal.PlainDate.compare(cursor, end) <= 0) {
    if (cursor.dayOfWeek >= 1 && cursor.dayOfWeek <= 5) count += 1;
    cursor = cursor.add({ days: 1 });
  }
  return count;
}

function differenceResult(
  from: Temporal.ZonedDateTime,
  to: Temporal.ZonedDateTime,
  unit: DateTimeCalcUnit,
  zoneLabel: string,
): ToolOutcome {
  if (unit === "business_days") {
    const fromDate = from.toPlainDate();
    const toDate = to.toPlainDate();
    const count = Temporal.PlainDate.compare(toDate, fromDate) < 0
      ? -countWeekdaysBetween(toDate, fromDate)
      : countWeekdaysBetween(fromDate, toDate);
    return {
      content: `From ${fromDate.toString()} to ${toDate.toString()}: ${count} ${unitWord(count, "business_days")} (weekdays after the start date, up to and including the end date; holidays are not known)`,
    };
  }
  const elapsed = to.epochMilliseconds - from.epochMilliseconds;
  let total: number;
  if (unit === "hours" || unit === "minutes" || unit === "seconds") {
    const msPerUnit = unit === "hours" ? 3_600_000 : unit === "minutes" ? 60_000 : 1_000;
    total = elapsed / msPerUnit;
  } else {
    total = from.until(to, { largestUnit: unit }).total({ unit, relativeTo: from });
  }
  return {
    content: `From ${stamp(from)} to ${stamp(to)} ${zoneLabel}: ${formatNumber(total)} ${unitWord(total, unit)} (${formatBreakdown(elapsed)})`,
  };
}

function addOrSubtractResult(
  date: Temporal.ZonedDateTime,
  amount: number,
  unit: DateTimeCalcUnit,
  op: "add" | "subtract",
  zoneLabel: string,
): ToolOutcome {
  const sign = op === "add" ? 1 : -1;
  let result: Temporal.ZonedDateTime;
  let note = "";
  if (unit === "business_days") {
    result = date;
    let counted = 0;
    while (counted < amount) {
      result = sign > 0 ? result.add({ days: 1 }) : result.subtract({ days: 1 });
      if (result.dayOfWeek >= 1 && result.dayOfWeek <= 5) counted += 1;
    }
    note = " Business days skip Saturday and Sunday; holidays are not known.";
  } else if (unit === "hours" || unit === "minutes" || unit === "seconds") {
    const msPerUnit = unit === "hours" ? 3_600_000 : unit === "minutes" ? 60_000 : 1_000;
    result = Temporal.Instant.fromEpochMilliseconds(
      date.epochMilliseconds + sign * Math.round(amount * msPerUnit),
    ).toZonedDateTimeISO(date.timeZoneId);
  } else if (unit === "days" && !Number.isInteger(amount)) {
    const wholeDays = Math.trunc(amount);
    const remMs = Math.round((amount - wholeDays) * 86_400_000);
    const stepped = wholeDays > 0
      ? (sign > 0 ? date.add({ days: wholeDays }) : date.subtract({ days: wholeDays }))
      : date;
    result = Temporal.Instant.fromEpochMilliseconds(
      stepped.epochMilliseconds + sign * remMs,
    ).toZonedDateTimeISO(date.timeZoneId);
  } else {
    const duration: Temporal.DurationLikeObject = {};
    duration[unit] = amount;
    result = sign > 0 ? date.add(duration) : date.subtract(duration);
    if ((unit === "months" || unit === "years") && result.day < date.day) {
      note = ` The day was clamped to the last day of ${monthName(result)}.`;
    }
  }
  const verb = op === "add" ? "plus" : "minus";
  return {
    content: `${stamp(date)} ${verb} ${formatNumber(amount)} ${unitWord(amount, unit)} is ${stamp(result)} ${zoneLabel}, ${weekday(result)}.${note}`,
  };
}

export function runDateTimeCalc(
  input: Record<string, unknown>,
  ctx: ToolContext,
  clock: DateTimeCalcClock = Date.now,
): ToolOutcome {
  if (ctx.signal.aborted) {
    return { content: "Date calculation aborted before starting.", isError: true };
  }
  const op = input.operation as DateTimeCalcOperation;
  for (const field of CHECKED_FIELDS) {
    if (input[field] !== undefined && !USES[op].includes(field)) {
      return {
        content: `"${op}" does not use "${field}". Call date_time_calc again without it.`,
        isError: true,
      };
    }
  }
  for (const field of NEEDS[op]) {
    if (input[field] === undefined) {
      return {
        content: `"${op}" needs "${field}". Call date_time_calc again with, for example, ${EXAMPLE_JSON[op]}.`,
        isError: true,
      };
    }
  }
  const trimmedZone = typeof input.timezone === "string" ? input.timezone.trim() : "";
  const zoneGiven = trimmedZone !== "";
  const zone = zoneGiven ? trimmedZone : Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    return { content: unknownTimezoneMessage(zone), isError: true };
  }
  try {
    const now = Temporal.Instant.fromEpochMilliseconds(clock()).toZonedDateTimeISO(zone);
    const parsed: Partial<Record<"from" | "to" | "date", Temporal.ZonedDateTime>> = {};
    for (const field of DATE_FIELDS) {
      const raw = input[field];
      if (raw === undefined) continue;
      const date = typeof raw === "string" ? parseDateInput(raw, zone, now) : null;
      if (!date) {
        const rawText = typeof raw === "string" ? raw : JSON.stringify(raw);
        return {
          content: `"${field}" is not a date this tool reads: "${rawText}". Use YYYY-MM-DD, YYYY-MM-DDTHH:mm, or "now", for example "2026-09-14T09:30".`,
          isError: true,
        };
      }
      parsed[field] = date;
    }
    const unit = (typeof input.unit === "string" ? input.unit : "days") as DateTimeCalcUnit;
    const zoneLabel = zoneGiven ? `(${zone})` : `(${zone}, system timezone)`;
    if (op === "now") {
      return { content: `${stamp(now)} ${zoneLabel}, ${weekday(now)}` };
    }
    if (op === "difference") {
      return differenceResult(parsed.from!, parsed.to!, unit, zoneLabel);
    }
    const amount = typeof input.amount === "number" ? input.amount : Number.NaN;
    if (!Number.isFinite(amount) || amount < 0) {
      return {
        content: '"amount" must be 0 or more. Use "subtract" to go back in time.',
        isError: true,
      };
    }
    if (WHOLE_NUMBER_UNITS.includes(unit) && !Number.isInteger(amount)) {
      return {
        content: `"amount" must be a whole number when "unit" is "${unit}". Use a whole number of ${unit}, or convert to days.`,
        isError: true,
      };
    }
    return addOrSubtractResult(parsed.date!, amount, unit, op, zoneLabel);
  } catch (err) {
    return {
      content: err instanceof Error ? err.message : String(err),
      isError: true,
    };
  }
}

function showDateValue(value: unknown): string {
  return typeof value === "string" ? value.replace("T", " ") : "";
}

export const dateTimeCalcTool: CustomToolDef = {
  name: "date_time_calc",
  description:
    "Do date and time arithmetic in an IANA timezone: read the current date, find the time between two dates, add or subtract a duration, or count business days. Use this tool for every date or time question. Never use calc for dates.",
  inputSchema: dateTimeCalcInputSchema,
  promptSnippet:
    'Use date_time_calc for any date or time arithmetic: the time between two dates, adding or subtracting a duration, or business days. Never use calc for dates. Before the first date_time_calc call in a chat, call load_skill("date_time_calculation").',
  phraseWraps: () => true,
  inProgressPhrase: (agent) => `${agent} is calculating dates…`,
  phrase: (step, agent) => {
    if (step.failed) return `${agent} tried to calculate dates`;
    const input = step.input;
    const op = input.operation;
    if (op === "now") return `${agent} checked the date`;
    if (op === "difference") {
      return `${agent} calculated the time between ${showDateValue(input.from)} and ${showDateValue(input.to)}`;
    }
    if (op === "add" || op === "subtract") {
      const amount = typeof input.amount === "number" ? input.amount : 0;
      const unit = (typeof input.unit === "string" ? input.unit : "days") as DateTimeCalcUnit;
      const verb = op === "add" ? "plus" : "minus";
      return `${agent} calculated ${showDateValue(input.date)} ${verb} ${amount} ${unitWord(amount, unit)}`;
    }
    return `${agent} calculated dates`;
  },
  execute: (input, ctx) => Promise.resolve(runDateTimeCalc(input, ctx)),
};
