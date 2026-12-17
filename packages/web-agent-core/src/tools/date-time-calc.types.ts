export type DateTimeCalcOperation = "now" | "difference" | "add" | "subtract";

export type DateTimeCalcUnit =
  | "years"
  | "months"
  | "weeks"
  | "days"
  | "hours"
  | "minutes"
  | "seconds"
  | "business_days";

export type DateTimeCalcField =
  | "from"
  | "to"
  | "date"
  | "amount"
  | "unit"
  | "timezone";

/** Epoch milliseconds. Injected by tests so "now" is fixed without touching the global clock. */
export type DateTimeCalcClock = () => number;
