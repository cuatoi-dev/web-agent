import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { dateTimeCalcTool, runDateTimeCalc } from "./date-time-calc.js";
import { dateTimeCalcTool as exportedTool } from "../date-time.js";
import * as coreMain from "../index.js";
import type { ToolContext } from "./build-tools.js";

const FIXED_ZONE = "Asia/Singapore";
const FIXED_NOW_MS = Date.parse("2026-09-14T22:41:07+08:00");
const fixedClock = () => FIXED_NOW_MS;

function makeContext(signal?: AbortSignal): ToolContext {
  return { app: {}, signal: signal ?? new AbortController().signal };
}

beforeEach(() => {
  const original: (this: Intl.DateTimeFormat) => Intl.ResolvedDateTimeFormatOptions =
    Reflect.get(Intl.DateTimeFormat.prototype, "resolvedOptions");
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...original.call(this), timeZone: FIXED_ZONE };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("dateTimeCalcTool", () => {
  it("is exported from the date-time subpath and not from the main entry", () => {
    expect(exportedTool).toBe(dateTimeCalcTool);
    expect(dateTimeCalcTool.name).toBe("date_time_calc");
    expect(Object.keys(coreMain)).not.toContain("dateTimeCalcTool");
    expect(Object.keys(coreMain)).not.toContain("dateTimeCalculationSkill");
  });

  describe("results", () => {
    it("R1: now returns fixed stamp with system timezone and weekday", () => {
      const out = runDateTimeCalc({ operation: "now" }, makeContext(), fixedClock);
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe("2026-09-14 22:41:07 (Asia/Singapore, system timezone), Monday");
    });

    it("R2: difference in hours between two wall-clock times", () => {
      const out = runDateTimeCalc(
        { operation: "difference", from: "2026-09-14T09:30", to: "2026-09-15T14:15", unit: "hours" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "From 2026-09-14 09:30:00 to 2026-09-15 14:15:00 (Asia/Singapore, system timezone): 28.75 hours (1 day 4 hours 45 minutes)",
      );
    });

    it("R3: difference from now to 2026-12-25 in default days", () => {
      const out = runDateTimeCalc(
        { operation: "difference", from: "now", to: "2026-12-25" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "From 2026-09-14 22:41:07 to 2026-12-25 00:00:00 (Asia/Singapore, system timezone): 101.05 days (101 days 1 hour 18 minutes 53 seconds)",
      );
    });

    it("R4: DST fall-back in America/New_York counts 25 elapsed hours", () => {
      const out = runDateTimeCalc(
        {
          operation: "difference",
          from: "2026-10-31T12:00",
          to: "2026-11-01T12:00",
          unit: "hours",
          timezone: "America/New_York",
        },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "From 2026-10-31 12:00:00 to 2026-11-01 12:00:00 (America/New_York): 25 hours (1 day 1 hour)",
      );
    });

    it("R5: add 1 month to 2026-01-31 clamps to Feb 28 with clamp note", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "2026-01-31", amount: 1, unit: "months" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "2026-01-31 00:00:00 plus 1 month is 2026-02-28 00:00:00 (Asia/Singapore, system timezone), Saturday. The day was clamped to the last day of February.",
      );
    });

    it("R6: add 1 month to 2028-01-31 clamps to leap-year Feb 29 with clamp note", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "2028-01-31", amount: 1, unit: "months" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "2028-01-31 00:00:00 plus 1 month is 2028-02-29 00:00:00 (Asia/Singapore, system timezone), Tuesday. The day was clamped to the last day of February.",
      );
    });

    it("R7: subtract 3 business days from Monday 2026-09-14 skips weekend", () => {
      const out = runDateTimeCalc(
        { operation: "subtract", date: "2026-09-14", amount: 3, unit: "business_days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "2026-09-14 00:00:00 minus 3 business days is 2026-09-09 00:00:00 (Asia/Singapore, system timezone), Wednesday. Business days skip Saturday and Sunday; holidays are not known.",
      );
    });

    it("R8: add 1 business day to Saturday 2026-09-19T10:00 lands on Monday", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "2026-09-19T10:00", amount: 1, unit: "business_days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "2026-09-19 10:00:00 plus 1 business day is 2026-09-21 10:00:00 (Asia/Singapore, system timezone), Monday. Business days skip Saturday and Sunday; holidays are not known.",
      );
    });

    it("R9: difference in business days between 2026-09-14 and 2026-09-25", () => {
      const out = runDateTimeCalc(
        { operation: "difference", from: "2026-09-14", to: "2026-09-25", unit: "business_days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "From 2026-09-14 to 2026-09-25: 9 business days (weekdays after the start date, up to and including the end date; holidays are not known)",
      );
    });

    it("R10: reversed difference in days gives negative total and positive breakdown", () => {
      const out = runDateTimeCalc(
        { operation: "difference", from: "2026-09-17", to: "2026-09-14", unit: "days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "From 2026-09-17 00:00:00 to 2026-09-14 00:00:00 (Asia/Singapore, system timezone): -3 days (3 days)",
      );
    });

    it("R11: reversed difference in business days gives negative count", () => {
      const out = runDateTimeCalc(
        { operation: "difference", from: "2026-09-17", to: "2026-09-14", unit: "business_days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(
        "From 2026-09-17 to 2026-09-14: -3 business days (weekdays after the start date, up to and including the end date; holidays are not known)",
      );
    });

    it("R12: offset instant converted to explicit timezone without system timezone label", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "2026-09-14T09:30:00Z", amount: 0, unit: "days", timezone: "Asia/Singapore" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe("2026-09-14 17:30:00 plus 0 days is 2026-09-14 17:30:00 (Asia/Singapore), Monday.");
      expect(out.content).not.toContain("system timezone");
    });
  });

  describe("errors", () => {
    it("E1: bad date format", () => {
      const out = runDateTimeCalc(
        { operation: "difference", from: "14/09/2026", to: "now" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe(
        '"from" is not a date this tool reads: "14/09/2026". Use YYYY-MM-DD, YYYY-MM-DDTHH:mm, or "now", for example "2026-09-14T09:30".',
      );
    });

    it("E2: unknown timezone", () => {
      const out = runDateTimeCalc(
        { operation: "now", timezone: "Singapore Time" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe(
        'Unknown timezone "Singapore Time". Use an IANA timezone name such as "Asia/Singapore", "Europe/London" or "UTC", or omit the timezone to use the system timezone.',
      );
    });

    it("E3: missing required field", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "now", unit: "days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe(
        '"add" needs "amount". Call date_time_calc again with, for example, {"operation": "add", "date": "now", "amount": 7, "unit": "days"}.',
      );
    });

    it("E4: fractional amount for months", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "now", amount: 1.5, unit: "months" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe(
        '"amount" must be a whole number when "unit" is "months". Use a whole number of months, or convert to days.',
      );
    });

    it("E5: unused field for operation", () => {
      const out = runDateTimeCalc({ operation: "now", amount: 1 }, makeContext(), fixedClock);
      expect(out.isError).toBe(true);
      expect(out.content).toBe('"now" does not use "amount". Call date_time_calc again without it.');
    });

    it("E6: negative amount", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "now", amount: -1, unit: "days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe('"amount" must be 0 or more. Use "subtract" to go back in time.');
    });

    it("E7: fractional amount for weeks", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "now", amount: 1.5, unit: "weeks" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe(
        '"amount" must be a whole number when "unit" is "weeks". Use a whole number of weeks, or convert to days.',
      );
    });

    it("E8: pre-aborted signal returns abort text and does not call clock", () => {
      const controller = new AbortController();
      controller.abort();
      const clockSpy = vi.fn(fixedClock);
      const out = runDateTimeCalc({ operation: "now", amount: 1 }, makeContext(controller.signal), clockSpy);
      expect(out.isError).toBe(true);
      expect(out.content).toBe("Date calculation aborted before starting.");
      expect(clockSpy).not.toHaveBeenCalled();
    });

    it("E9: natural-language date fails", () => {
      const out = runDateTimeCalc(
        { operation: "difference", from: "now", to: "today" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe(
        '"to" is not a date this tool reads: "today". Use YYYY-MM-DD, YYYY-MM-DDTHH:mm, or "now", for example "2026-09-14T09:30".',
      );
    });

    it("E10: impossible calendar date fails", () => {
      const out = runDateTimeCalc(
        { operation: "add", date: "2026-02-30", amount: 1, unit: "days" },
        makeContext(),
        fixedClock,
      );
      expect(out.isError).toBe(true);
      expect(out.content).toBe(
        '"date" is not a date this tool reads: "2026-02-30". Use YYYY-MM-DD, YYYY-MM-DDTHH:mm, or "now", for example "2026-09-14T09:30".',
      );
    });

    it("E11: subtract with whole days and add with fractional hours are both accepted", () => {
      const subOut = runDateTimeCalc(
        { operation: "subtract", date: "now", amount: 1, unit: "days" },
        makeContext(),
        fixedClock,
      );
      expect(subOut.isError).toBeFalsy();

      const addOut = runDateTimeCalc(
        { operation: "add", date: "now", amount: 1.5, unit: "hours" },
        makeContext(),
        fixedClock,
      );
      expect(addOut.isError).toBeFalsy();
      expect(addOut.content).toBe(
        "2026-09-14 22:41:07 plus 1.5 hours is 2026-09-15 00:11:07 (Asia/Singapore, system timezone), Tuesday.",
      );
    });
  });

  describe("phrases and schema", () => {
    it("formats inProgressPhrase and phrase for all operations and failure", () => {
      expect(dateTimeCalcTool.inProgressPhrase!("Store assistant")).toBe(
        "Store assistant is calculating dates…",
      );
      expect(
        dateTimeCalcTool.phrase!({ input: { operation: "now" }, outcomeSummary: "x", failed: false }, "Store assistant"),
      ).toBe("Store assistant checked the date");
      expect(
        dateTimeCalcTool.phrase!(
          { input: { operation: "difference", from: "2026-09-14T09:30", to: "2026-09-15T14:15" }, outcomeSummary: "x", failed: false },
          "Store assistant",
        ),
      ).toBe("Store assistant calculated the time between 2026-09-14 09:30 and 2026-09-15 14:15");
      expect(
        dateTimeCalcTool.phrase!(
          { input: { operation: "add", date: "now", amount: 7, unit: "days" }, outcomeSummary: "x", failed: false },
          "Store assistant",
        ),
      ).toBe("Store assistant calculated now plus 7 days");
      expect(
        dateTimeCalcTool.phrase!(
          { input: { operation: "subtract", date: "2026-09-14", amount: 3, unit: "business_days" }, outcomeSummary: "x", failed: false },
          "Store assistant",
        ),
      ).toBe("Store assistant calculated 2026-09-14 minus 3 business days");
      expect(
        dateTimeCalcTool.phrase!(
          { input: { operation: "now" }, outcomeSummary: "error", failed: true },
          "Store assistant",
        ),
      ).toBe("Store assistant tried to calculate dates");
      expect(
        dateTimeCalcTool.phrase!({ input: {}, outcomeSummary: "x", failed: false }, "Store assistant"),
      ).toBe("Store assistant calculated dates");
    });

    it("validates operation and unit in inputSchema", () => {
      expect(dateTimeCalcTool.inputSchema.safeParse({ operation: "now" }).success).toBe(true);
      expect(dateTimeCalcTool.inputSchema.safeParse({ operation: "multiply" }).success).toBe(false);
      expect(dateTimeCalcTool.inputSchema.safeParse({ operation: "add", unit: "fortnights" }).success).toBe(false);
    });
  });
});
