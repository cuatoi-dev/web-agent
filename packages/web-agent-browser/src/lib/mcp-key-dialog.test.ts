// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { MCP_KEY_DIALOG_ID, MCP_KEY_HINT, openMcpKeyDialog } from "./mcp-key-dialog";

const opts = { name: "orders", url: "http://localhost:1/mcp" };
const dialog = () => document.getElementById(MCP_KEY_DIALOG_ID) as HTMLDialogElement | null;
const input = () => dialog()!.querySelector("input")!;
const click = (selector: string) => dialog()!.querySelector<HTMLButtonElement>(selector)!.click();

beforeEach(() => {
  document.body.textContent = "";
});

describe("mcp-key-dialog", () => {
  it("opens with an empty password field and the hint", () => {
    void openMcpKeyDialog(opts);
    expect(dialog()!.querySelector("h2")!.textContent).toBe("Key for orders");
    expect(dialog()!.querySelector(".key-endpoint")!.textContent).toBe(opts.url);
    expect(dialog()!.querySelectorAll("input")).toHaveLength(1);
    expect(input().type).toBe("password");
    expect(input().value).toBe("");
    expect(dialog()!.textContent).toContain(MCP_KEY_HINT);
    expect([...dialog()!.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Cancel", "Save"]);
  });

  it("Save resolves the entered string and removes the dialog", async () => {
    const result = openMcpKeyDialog(opts);
    input().value = "k-new";
    click(".dialog-save-btn");
    expect(await result).toBe("k-new");
    expect(dialog()).toBeNull();
  });

  it("Save with no input resolves an empty string", async () => {
    const result = openMcpKeyDialog(opts);
    click(".dialog-save-btn");
    expect(await result).toBe("");
  });

  it("Cancel and Escape resolve null", async () => {
    const cancelled = openMcpKeyDialog(opts);
    click(".dialog-cancel-btn");
    expect(await cancelled).toBeNull();
    const escaped = openMcpKeyDialog(opts);
    dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(await escaped).toBeNull();
    expect(dialog()).toBeNull();
  });
});
