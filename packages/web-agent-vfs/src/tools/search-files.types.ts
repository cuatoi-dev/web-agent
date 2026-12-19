import type { VfsMount } from "../types.js";

/** One file collected for `search_files`, from a backend scan or search. */
export interface SearchCandidate {
  abs: string;
  mount: VfsMount;
  rel: string;
  mtimeMs: number;
  encoding: "utf8" | "base64";
  lines?: string[];
}
