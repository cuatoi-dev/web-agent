export interface DateTimeCalculationExampleOk {
  readonly input: Record<string, string | number>;
  readonly result: string;
}

export interface DateTimeCalculationExampleFail {
  readonly input: Record<string, string | number>;
  readonly fix: Record<string, string | number>;
}
