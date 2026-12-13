import type { McpKeyDialogOptions } from "./mcp-store.types";

export const MCP_KEY_DIALOG_ID = "mcp-key-dialog";
export const MCP_KEY_FIELD_LABEL = "API key";
export const MCP_KEY_HINT = "Leave empty to use the brand's key.";

function showDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

/** Modal with one password input, prefilled empty. Resolves the entered string
 *  on Save ("" clears the override) or null on Cancel / Escape. */
export function openMcpKeyDialog(opts: McpKeyDialogOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.id = MCP_KEY_DIALOG_ID;
    dialog.className = "confirm-dialog key-dialog";
    dialog.setAttribute("aria-labelledby", `${MCP_KEY_DIALOG_ID}-title`);

    const title = document.createElement("h2");
    title.id = `${MCP_KEY_DIALOG_ID}-title`;
    title.textContent = `Key for ${opts.name}`;

    const urlEl = document.createElement("p");
    urlEl.className = "hint key-endpoint";
    urlEl.textContent = opts.url;

    const label = document.createElement("label");
    label.htmlFor = `${MCP_KEY_DIALOG_ID}-input`;
    label.textContent = MCP_KEY_FIELD_LABEL;

    const input = document.createElement("input");
    input.id = `${MCP_KEY_DIALOG_ID}-input`;
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = "";

    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = MCP_KEY_HINT;

    const row = document.createElement("div");
    row.className = "row dialog-actions";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn dialog-cancel-btn";
    cancel.textContent = "Cancel";

    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn primary dialog-save-btn";
    save.textContent = "Save";

    row.append(cancel, save);
    dialog.append(title, urlEl, label, input, hint, row);

    let done = false;
    const finish = (value: string | null): void => {
      if (done) return;
      done = true;
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };

    cancel.addEventListener("click", () => finish(null));
    save.addEventListener("click", () => finish(input.value));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(null);
    });
    dialog.addEventListener("close", () => finish(null));

    document.body.append(dialog);
    showDialog(dialog);
    input.focus();
  });
}
