export interface IssueLike {
  code: string;
  path?: Array<string | number>;
  message: string;
  unionErrors?: Array<{ issues: IssueLike[] }>;
  errors?: IssueLike[][];
}
