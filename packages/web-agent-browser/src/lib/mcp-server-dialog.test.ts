// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MCP_SERVER_DIALOG_ID, openMcpServerDialog } from "./mcp-server-dialog";
import { PERMISSION_DENIED_ERROR } from "./provider-form-rules";
import type { McpServerDialogOptions } from "./mcp-store.types";

const dialog = () => document.getElementById(MCP_SERVER_DIALOG_ID) as HTMLDialogElement | null;
const q = <T extends Element = HTMLInputElement>(selector: string) => dialog()!.querySelector<T & HTMLElement>(selector)!;
const click = (selector: string) => q<HTMLButtonElement>(selector).click();
const rows = () => dialog()!.querySelectorAll(".mcp-header-row");

const granted = () => vi.fn(() => Promise.resolve(true));
function open(over: Partial<McpServerDialogOptions> = {}) {
  return openMcpServerDialog({ brandNames: ["orders"], userServers: [], newId: () => "new-id", ...over });
}
function fill(name: string, url: string): void {
  q("#mcp-name").value = name;
  q("#mcp-url").value = url;
}

beforeEach(() => {
  document.body.textContent = "";
});

describe("mcp-server-dialog", () => {
  it("opens empty in Add mode and prefilled in Edit mode", () => {
    void open();
    expect(q<HTMLHeadingElement>("h2").textContent).toBe("Add MCP server");
    expect([...dialog()!.querySelectorAll("input")].map((i) => i.value)).toEqual(["", "", "", ""]);
    document.body.textContent = "";

    void open({
      server: { id: "1", name: "n", description: "d", url: "http://a", apiKey: "k", headers: { "X-A": "1" } },
    });
    expect(q<HTMLHeadingElement>("h2").textContent).toBe("Edit MCP server");
    expect([...dialog()!.querySelectorAll("input")].map((i) => i.value)).toEqual(["n", "d", "http://a", "k", "X-A", "1"]);
  });

  it("adds and removes header rows, and drops a blank name on Save", async () => {
    const result = open({ requestPermission: granted() });
    click(".mcp-add-header-btn");
    click(".mcp-add-header-btn");
    expect(rows()).toHaveLength(2);
    rows()[0].querySelector<HTMLInputElement>(".mcp-header-value")!.value = "lost";
    rows()[1].querySelector<HTMLInputElement>(".mcp-header-name")!.value = "X-B";
    click(".mcp-add-header-btn");
    rows()[2].querySelector<HTMLButtonElement>(".mcp-remove-header-btn")!.click();
    expect(rows()).toHaveLength(2);
    fill("notes", "http://localhost:1/mcp");
    click(".mcp-save-btn");
    expect((await result)!.headers).toEqual({ "X-B": "" });
  });

  it("shows field errors and asks for no permission", () => {
    const requestPermission = granted();
    void open({ requestPermission });
    fill("orders", "ftp://bad");
    click(".mcp-save-btn");
    expect(q<HTMLElement>("#mcp-name-error").hidden).toBe(false);
    expect(q<HTMLElement>("#mcp-url-error").hidden).toBe(false);
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("asks for the origin inside the click, then resolves the server", async () => {
    const requestPermission = granted();
    const result = open({ requestPermission });
    fill("notes", "http://localhost:1/mcp");
    click(".mcp-save-btn");
    expect(requestPermission).toHaveBeenCalledWith("http://localhost/*");
    expect(await result).toMatchObject({ id: "new-id", name: "notes" });
    expect(dialog()).toBeNull();
  });

  it("keeps the dialog open when Save is denied", async () => {
    void open({ requestPermission: () => Promise.resolve(false) });
    fill("notes", "http://localhost:1/mcp");
    click(".mcp-save-btn");
    await vi.waitFor(() => expect(q<HTMLElement>("#mcp-url-error").textContent).toBe(PERMISSION_DENIED_ERROR));
    expect(dialog()).not.toBeNull();
  });

  it("Test shows progress, then the success or failure text, and stays open", async () => {
    const requestPermission = granted();
    const connect = vi
      .fn()
      .mockResolvedValueOnce({ tools: [{ name: "notes_read" }], close: () => Promise.resolve() })
      .mockRejectedValueOnce(new Error("HTTP 401"));
    void open({ requestPermission, connect });
    fill("notes", "http://localhost:1/mcp");

    click(".mcp-test-btn");
    expect(requestPermission).toHaveBeenCalledWith("http://localhost/*");
    expect(q<HTMLElement>(".mcp-result").textContent).toBe("Testing…");
    await vi.waitFor(() => expect(q<HTMLElement>(".mcp-result.ok").textContent).toBe("Connected: 1 tools (read)"));

    click(".mcp-test-btn");
    await vi.waitFor(() =>
      expect(q<HTMLElement>(".mcp-result.fail").textContent).toBe(
        "Could not connect: HTTP 401. Check the URL and the key.",
      ),
    );
    expect(dialog()).not.toBeNull();
  });

  it("Test does not connect when the permission is denied", async () => {
    const connect = vi.fn();
    void open({ requestPermission: () => Promise.resolve(false), connect });
    fill("notes", "http://localhost:1/mcp");
    click(".mcp-test-btn");
    await vi.waitFor(() => expect(q<HTMLElement>(".mcp-result.fail").textContent).toBe(PERMISSION_DENIED_ERROR));
    expect(connect).not.toHaveBeenCalled();
  });
});
