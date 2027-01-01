export type WhisperDtype = "fp32" | "fp16" | "q8" | "int8" | "uint8" | "q4" | "q4f16";
export type ModelRuntime = "transformers" | "tinyasr" | "kokoro" | "kitten" | "pocket";

export interface ModelFileRef {
  path: string;
  sha256: string;
}

export interface ModelListEntry {
  id: string;
  runtime: ModelRuntime;
  dir: string;
  languages: string[];
  files: Record<string, ModelFileRef>;
  options?: Record<string, unknown>;
}

export interface RuntimeEngineEntry {
  engine: string;
  sha256: string;
}

/** Shape of `<modelUrl>models.json` written by `web-agent-whisper copy-assets`. */
export interface ModelsManifest {
  version: 1;
  whisper: { dir: string; dtype: WhisperDtype; multilingual: boolean };
  vad: { file: string };
  stt?: ModelListEntry[];
  tts?: ModelListEntry[];
  runtimes?: Record<string, RuntimeEngineEntry>;
}
