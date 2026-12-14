import type { AgentSuggestionsSectionOptions } from "./agent-editor.types";
import { SUGGESTION_SLOTS, padSuggestions } from "./agent-edit-rules";

export const SUGGESTIONS_TITLE = "Prompt suggestions";
export const SUGGESTIONS_HELP =
  "Shown as buttons on an empty session. The prompt is sent when the user clicks; " +
  "if it is empty, the label is sent. Your list replaces the brand list for this agent. " +
  "An empty row is not shown.";
export const SUGGESTIONS_RESET_LABEL = "Reset to brand suggestions";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Mounts the agent editor's "Prompt suggestions" section. Every edit writes
 *  straight into `opts.draft.suggestions`; Reset refills the draft and inputs
 *  from `opts.brandAgent.suggestions` without writing to storage until Save. */
export function mountAgentSuggestionsSection(opts: AgentSuggestionsSectionOptions): HTMLElement {
  const { id, draft, brandAgent } = opts;
  if (draft.suggestions.length !== SUGGESTION_SLOTS) {
    draft.suggestions = padSuggestions(draft.suggestions);
  }

  const section = el("section", "edit-suggestions");
  section.id = `${id}-suggestions`;

  const head = el("div", "sug-head");
  const heading = el("h3", "", SUGGESTIONS_TITLE);
  const help = el("span", "sug-help", "?");
  help.setAttribute("aria-label", "Prompt suggestions help");
  const tip = el("span", "sug-tip", SUGGESTIONS_HELP);
  tip.setAttribute("role", "tooltip");
  help.append(tip);
  head.append(heading, help);

  const rows: { labelInput: HTMLInputElement; promptInput: HTMLInputElement }[] = [];
  const syncInputs = (): void => {
    for (let i = 0; i < SUGGESTION_SLOTS; i++) {
      rows[i].labelInput.value = draft.suggestions[i]?.label ?? "";
      rows[i].promptInput.value = draft.suggestions[i]?.prompt ?? "";
    }
  };

  if (brandAgent !== undefined) {
    const reset = el("button", "btn link sug-reset", SUGGESTIONS_RESET_LABEL);
    reset.type = "button";
    reset.addEventListener("click", () => {
      draft.suggestions = padSuggestions(brandAgent.suggestions);
      syncInputs();
    });
    head.append(reset);
  }

  const cols = el("div", "sug-cols");
  cols.append(el("span"), el("span", "", "Button label"), el("span", "", "Prompt"));
  section.append(head, cols);

  for (let i = 0; i < SUGGESTION_SLOTS; i++) {
    const row = el("div", "sug-row");
    const num = el("span", "sug-num", String(i + 1));

    const labelInput = el("input", "sug-input");
    labelInput.type = "text";
    labelInput.autocomplete = "off";
    labelInput.id = `${id}-sug-${i + 1}-label`;
    labelInput.placeholder = "Button label";
    labelInput.setAttribute("aria-label", `Suggestion ${i + 1} label`);
    labelInput.value = draft.suggestions[i].label;
    labelInput.addEventListener("input", () => {
      draft.suggestions[i] = { ...draft.suggestions[i], label: labelInput.value };
    });

    const promptInput = el("input", "sug-input");
    promptInput.type = "text";
    promptInput.autocomplete = "off";
    promptInput.id = `${id}-sug-${i + 1}-prompt`;
    promptInput.placeholder = "Prompt";
    promptInput.setAttribute("aria-label", `Suggestion ${i + 1} prompt`);
    promptInput.value = draft.suggestions[i].prompt ?? "";
    promptInput.addEventListener("input", () => {
      draft.suggestions[i] = { ...draft.suggestions[i], prompt: promptInput.value };
    });

    rows.push({ labelInput, promptInput });
    row.append(num, labelInput, promptInput);
    section.append(row);
  }

  return section;
}
