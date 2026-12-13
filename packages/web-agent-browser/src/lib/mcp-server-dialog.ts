import { originPattern } from "./origin";
import { PERMISSION_DENIED_ERROR } from "./provider-form-rules";
import {
  MCP_URL_INVALID_ERROR,
  buildUserMcpServer,
  headersFromDraftRows,
  testMcpServer,
  validateMcpServerDraft,
} from "./mcp-store";
import type { HeaderPair } from "./types";
import type { McpServerDialogOptions, McpServerDraft, UserMcpServer } from "./mcp-store.types";

export const MCP_SERVER_DIALOG_ID = "mcp-server-dialog";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function showDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

function field(id: string, labelText: string, type: string, value: string): [HTMLLabelElement, HTMLInputElement] {
  const label = el("label", "", labelText);
  label.htmlFor = id;
  const input = el("input");
  input.id = id;
  input.type = type;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.value = value;
  return [label, input];
}

function errorLine(id: string): HTMLParagraphElement {
  const line = el("p", "field-error");
  line.id = id;
  line.setAttribute("role", "alert");
  line.hidden = true;
  return line;
}

function showError(line: HTMLElement, message: string | undefined): void {
  line.textContent = message ?? "";
  line.hidden = !message;
}

function appendHeaderRow(list: HTMLElement, initial: HeaderPair = { name: "", value: "" }): void {
  const row = el("div", "mcp-header-row");
  const name = el("input", "mcp-header-name");
  name.type = "text";
  name.placeholder = "Header name";
  name.value = initial.name;
  name.setAttribute("aria-label", "Header name");
  const value = el("input", "mcp-header-value");
  value.type = "text";
  value.placeholder = "Value";
  value.value = initial.value;
  value.setAttribute("aria-label", "Header value");
  const remove = el("button", "btn mcp-remove-header-btn", "Remove");
  remove.type = "button";
  remove.addEventListener("click", () => row.remove());
  row.append(name, value, remove);
  list.append(row);
}

function readHeaderRows(list: HTMLElement): HeaderPair[] {
  return Array.from(list.querySelectorAll<HTMLElement>(".mcp-header-row")).map((row) => ({
    name: row.querySelector<HTMLInputElement>(".mcp-header-name")?.value ?? "",
    value: row.querySelector<HTMLInputElement>(".mcp-header-value")?.value ?? "",
  }));
}

/** Modal that adds or edits one user MCP server. Resolves the server on Save
 *  (after the host permission is granted) or null on Cancel / Escape. Test
 *  connects and lists the tools without saving. */
export function openMcpServerDialog(opts: McpServerDialogOptions): Promise<UserMcpServer | null> {
  return new Promise((resolve) => {
    const existing = opts.server;
    const requestPerm =
      opts.requestPermission ?? ((o: string) => chrome.permissions.request({ origins: [o] }));

    const dialog = el("dialog", "confirm-dialog mcp-dialog");
    dialog.id = MCP_SERVER_DIALOG_ID;
    dialog.setAttribute("aria-labelledby", `${MCP_SERVER_DIALOG_ID}-title`);
    const title = el("h2", "", existing ? "Edit MCP server" : "Add MCP server");
    title.id = `${MCP_SERVER_DIALOG_ID}-title`;

    const [nameLabel, nameInput] = field("mcp-name", "Name", "text", existing?.name ?? "");
    const [descLabel, descInput] = field("mcp-desc", "Description", "text", existing?.description ?? "");
    const [urlLabel, urlInput] = field("mcp-url", "URL (Streamable HTTP)", "text", existing?.url ?? "");
    const [keyLabel, keyInput] = field(
      "mcp-api-key",
      "API key (sent as Authorization: Bearer)",
      "password",
      existing?.apiKey ?? "",
    );
    const nameErr = errorLine("mcp-name-error");
    const urlErr = errorLine("mcp-url-error");

    const headersLabel = el("label", "", "Extra headers");
    const headersList = el("div", "mcp-headers-list");
    for (const [name, value] of Object.entries(existing?.headers ?? {})) {
      appendHeaderRow(headersList, { name, value });
    }
    const addHeader = el("button", "btn mcp-add-header-btn", "+ Add header");
    addHeader.type = "button";
    addHeader.addEventListener("click", () => appendHeaderRow(headersList));

    const result = el("div", "mcp-result");
    result.setAttribute("role", "status");
    result.hidden = true;

    const actions = el("div", "row dialog-actions");
    const testBtn = el("button", "btn mcp-test-btn", "Test");
    testBtn.type = "button";
    const cancel = el("button", "btn mcp-cancel-btn", "Cancel");
    cancel.type = "button";
    const save = el("button", "btn primary mcp-save-btn", "Save");
    save.type = "button";
    actions.append(testBtn, cancel, save);

    dialog.append(
      title,
      nameLabel, nameInput, nameErr,
      descLabel, descInput,
      urlLabel, urlInput, urlErr,
      keyLabel, keyInput,
      headersLabel, headersList, addHeader,
      result,
      actions,
    );

    let done = false;
    const finish = (value: UserMcpServer | null): void => {
      if (done) return;
      done = true;
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };

    save.addEventListener("click", () => {
      const draft: McpServerDraft = {
        id: existing?.id,
        name: nameInput.value,
        description: descInput.value,
        url: urlInput.value,
        apiKey: keyInput.value,
        headers: readHeaderRows(headersList),
      };
      const errors = validateMcpServerDraft(draft, opts.brandNames, opts.userServers, existing?.id);
      showError(nameErr, errors.name);
      showError(urlErr, errors.url);
      const origin = originPattern(draft.url.trim());
      if (errors.name || errors.url || origin === null) return;
      // Called synchronously inside the click handler before awaiting.
      const permPromise = requestPerm(origin);
      void (async () => {
        const granted = await permPromise;
        if (!granted) {
          showError(urlErr, PERMISSION_DENIED_ERROR);
          return;
        }
        finish(buildUserMcpServer(draft, opts.newId));
      })();
    });

    const showResult = (ok: boolean, text: string): void => {
      result.textContent = text;
      result.className = ok ? "mcp-result ok" : "mcp-result fail";
      testBtn.disabled = false;
    };

    testBtn.addEventListener("click", () => {
      const origin = originPattern(urlInput.value.trim());
      if (origin === null) {
        showError(urlErr, MCP_URL_INVALID_ERROR);
        return;
      }
      showError(urlErr, undefined);
      // Called synchronously inside the click handler before awaiting.
      const permPromise = requestPerm(origin);
      testBtn.disabled = true;
      result.textContent = "Testing…";
      result.className = "mcp-result";
      result.hidden = false;
      void (async () => {
        if (!(await permPromise)) {
          showResult(false, PERMISSION_DENIED_ERROR);
          return;
        }
        const outcome = await testMcpServer(
          {
            name: nameInput.value,
            url: urlInput.value,
            apiKey: keyInput.value,
            headers: headersFromDraftRows(readHeaderRows(headersList)),
          },
          opts.connect,
        );
        showResult(outcome.ok, outcome.text);
      })();
    });

    cancel.addEventListener("click", () => finish(null));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(null);
    });
    dialog.addEventListener("close", () => finish(null));

    document.body.append(dialog);
    showDialog(dialog);
    nameInput.focus();
  });
}
