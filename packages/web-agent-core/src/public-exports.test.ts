import { describe, expect, it } from "vitest";
import * as core from "./index.js";

// Internal helpers removed from the package root by task 008. Each module keeps
// its function; core imports it from the module path.
const REMOVED = [
  "runBareTurn", "buildGenerateSettings", "normaliseInput", "buildUserContent",
  "downscaleImage", "buildFlushRecord", "reconstructState", "getFieldDetailsSchema",
  "sampleFieldValuesSchema", "getTimeTool", "getTimeInputSchema", "runGetTime",
  "unknownTimezoneMessage", "SourceRegistry", "summarizeSource", "DEFAULT_SKILLS",
  "mergeSkills", "isRetryableError", "hasUnansweredToolUse", "SUMMARY_INSTRUCTION",
  "buildCommandList",
];

// Values that other packages and apps import, and values kept for hosts.
const KEPT = [
  "runTurn", "mediaTypeOf", "hasImagePayload", "resolveModelLabel", "SAVED_OUTPUT_TAG",
  "parseSavedOutput", "attachmentChipsMeta", "readAttachmentChips", "resolveRelativeUrl",
  "sanitizeName", "createDataSourceProvider", "assertNoTopLevelSortOrSelect",
  "DataQuerySchema", "validateDataQuery", "buildSystemPromptParts", "buttonToMessage",
  "isInteractive", "parseSlashInput",
  "ECHO_SCRIPT", "ATTACHMENT_CHIPS_KEY", "validateUIBlock", "validateRenderableBlock",
  "HIDDEN_PROMPT_TEXT_KEY", "readHiddenPromptText", "mergePromptMeta", "stripHiddenPromptText",
  "FORM_FIELD_DEFS", "FormFieldSchema", "FormBlockSchema", "ButtonsBlockSchema",
  "UIBlockSchema", "RenderableBlockSchema", "CompactionError",
];

describe("core public exports", () => {
  it.each(REMOVED)("does not export the internal helper %s", (name) => {
    expect(Object.keys(core)).not.toContain(name);
  });

  it.each(KEPT)("exports %s", (name) => {
    expect(Object.keys(core)).toContain(name);
  });
});
