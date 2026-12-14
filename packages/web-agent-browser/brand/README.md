# The brand folder

This folder holds the default brand for the extension. The build reads it and
writes `dist/brand.json`, which both agents read at runtime.

This page is the key reference. For step-by-step instructions, see:

- [Branding guide](../docs/branding-guide.md) — create, build, load and check a
  branded extension, and fix each build error.
- [Custom skills](../docs/custom-skills.md) — add a skill in `skills/`, or have
  the agent save one at run time.

`web-agent-brand init` copies this file into each new brand package, and the
published npm package does not include `docs/`. In a brand package, the two
links above do not work. Read the pages in the web-agent repository at
`packages/web-agent-browser/docs/`.

## Files

| File | What it does |
|---|---|
| `plugin.yml` | The in-page bubble's prompt under `prompts`, the side panel's default agent under `defaultAgent`, installation options under `options`, extra hosts under `hosts`, remote MCP servers under `mcp`, and tool and skill group switches under `tools` and `skills`. The file is required, because `defaultAgent` is required. |
| `agents/` | One YAML file per side panel agent. At least one is required. See [agents/](#agents). |
| `model.yml` | The models the options page table and the chat switchers offer. |
| `skills/` | One markdown file per skill the brand ships. See `skills/README.md`. |
| `icon.png` | One square PNG, at least 128x128. The build downscales it to 16, 32, 48 and 128. |

## plugin.yml

`prompts` accepts exactly one key:

- `inPage` — the agent in the bubble on a web page.

The value is a string. The text becomes the in-page agent's `# App
instructions` section in its system prompt. You can leave out `prompts`, or
leave out `inPage`. The bubble then behaves as it does with no brand at all.

The side panel's agents get their prompt from `instructions` in their own
`brand/agents/<id>.yml` file instead — see [agents/](#agents). A `prompts`
block that still carries `sidePanel` fails the build with a message telling
you to move the text there.

`defaultAgent` names the agent, from `brand/agents/`, that the side panel opens
on when the user has not used another agent yet. It is required.

The build fails, and writes no `dist/`, when:

- `plugin.yml` or `prompts` is not a YAML mapping
- `prompts` carries `sidePanel`
- a key under `prompts` is not `inPage`
- a value is not a string
- a value is empty or only whitespace
- `defaultAgent` is missing, or names no file in `brand/agents/`

The failure message names `plugin.yml`, the key, and the accepted values.

## agents/

`brand/agents/<id>.yml` defines one side panel agent. The file name without
`.yml` is the agent's id — lowercase letters, digits, `-` and `_`, starting
with a letter.

```yaml
displayName: Acme Assistant
description: Your Personal Assistant
instructions: |
  You are the Acme Assistant in the browser side panel. Keep replies short.
tools: "*"
skills: "*"
```

| Key | Required | Accepted values |
|---|---|---|
| `displayName` | Yes | A non-empty string. Shown in the panel header before the first message. |
| `description` | Yes | A non-empty string. |
| `instructions` | Yes | A non-empty string. Becomes the agent's `# App instructions` section. |
| `model` | No | An `id` from `model.yml`. The agent opens on that model while it is enabled on the options page, and on the default model otherwise. The key is the one set for that model's provider. |
| `tools` | Yes | `"*"`, or a list of side panel tool names (`read_tabs`, `page_eval`, and so on). |
| `excludeTools` | No | A list of tool names removed from an otherwise-allowed set. |
| `skills` | Yes | `"*"`, or a list of side panel skill names. |
| `excludeSkills` | No | A list of skill names removed from an otherwise-allowed set. |
| `memory` | No | `true` or `false`. When `true`, the agent card on the options page shows a **Memory** switch (off by default). |
| `mcp` | No | A mapping from a server `name` in `plugin.yml` `mcp` to `"*"` (every tool) or to `{ tools, excludeTools }`. `tools` is `"*"` or a list of tool names without the server prefix; `excludeTools` is a list. An agent without `mcp` gets no MCP servers. Tool names are not checked at build time; a listed tool the server does not offer is ignored. |
| `suggestions` | No | A list of up to 3 `{ label, prompt? }` entries shown as buttons on an empty side panel session. `label` is a non-empty string; `prompt` is an optional string sent on click (when omitted or blank, `label` is sent). |

At least one file is required. The default brand ships `chromagent.yml`, the
default agent, and `tesagent.yml`. Chromagent has every tool and skill.
`tesagent.yml` excludes `toggle_page_agent`, `send_to_page_agent` and
`read_page_agent`, so only Chromagent can drive the in-page agent.

The build fails, and writes no `dist/`, when:

- `<id>.home/` exists but holds anything except one plain `AGENTS.md` file
- `brand/agents/` is missing or has no `.yml` files
- a file name does not match the lowercase / digits / `-` / `_` rule
- `displayName`, `description` or `instructions` is missing, not a string, or
  empty
- `model` names an id not in `model.yml`
- `memory` is set, and is not `true` or `false`
- `tools` or `skills` is not `"*"` or a list of strings
- `excludeTools` or `excludeSkills` is set but is not a list of strings
- `tools` or `excludeTools` names a tool that is not a real side panel tool
- `skills` or `excludeSkills` names a skill that is not a real side panel skill
- `mcp` is not a mapping, names a server that is not in `plugin.yml` `mcp`,
  or gives a value that is not `"*"` or `{ tools, excludeTools }` with
  `tools` `"*"` or a list of names
- `suggestions` is set and is not a list of up to 3 mappings with a non-empty
  string `label` and an optional string `prompt`

The failure message names the file, the key, and — for an unknown name — the
name and a sample of the accepted ones.

### Prompt suggestions

Add `suggestions` to `brand/agents/<id>.yml` to show up to 3 buttons on an
empty side panel session:

```yaml
suggestions:
  - label: Explore this site
    prompt: Explore the app in the active tab and write a short summary of its main pages and flows.
  - label: Run the test suite
```

Each entry requires a non-empty `label`. When `prompt` is omitted or blank,
clicking the button sends `label`. Users can replace the list for an agent in
the options page **Agents** tab and restore the brand list with **Reset to
brand suggestions**.

### Starter file

An agent can ship a starter `/home/agent/AGENTS.md`. Create
`brand/agents/<id>.home/AGENTS.md`; the side panel writes it into that agent's
file system once, when `/home/agent/AGENTS.md` does not exist. It never
overwrites a file the user or the agent has changed, so edits survive panel
reloads and extension updates.

The folder may hold only `AGENTS.md`. Any other entry fails the build, and the
message names the extra entry. An agent with no `<id>.home/` folder has no
starter file.

## More plugin.yml keys

The keys in this section go in `plugin.yml`, not in an agent file.

### Options

`options` configures installation behavior:

- `lockModel` (boolean, default `false`) — when set to `true`, the options page
  table shows only brand models and no row checkboxes, the **+ Add model** and
  **Delete selected** buttons are hidden, and the agent editor's model select
  is disabled. **Enabled**, **Default**,
  **Key** and the chat switchers still work. The theme stays editable.
- `builtInProviders` (boolean, default `false`) — when set to `true`,
  **Add model** first shows the nine built-in providers and **Custom**.
  Picking a provider fills in the endpoint, the format and, for Anthropic,
  OpenAI, DeepSeek and Google AI, its current models.
- `lockMcp` (boolean, default `false`) — the build copies it to
  `dist/brand.json` as `options.lockMcp`. When `true`, the **MCP** tab of the
  options page does not let the user add a server. The user can still set a key
  for a brand server. A value that is not `true` or `false` fails the build.

### Extra hosts

`hosts` lists origins the extension may call, as Chrome match patterns. Every
endpoint in `model.yml` is granted automatically, so list here only what the
agent must reach on top of that.

```yaml
hosts:
  - "https://api.acme.com/*"
  - "<all_urls>"            # a brand that must reach any site
```

A pattern is `<all_urls>`, or `scheme://host/path` — for example
`https://acme.com/*`. A port is allowed: `http://localhost:10040/*`.

These are granted when the extension is installed. Chrome shows the origins in
the install warning, and the user is never prompted again while they work.

The build fails, and writes no `dist/`, when:

- `hosts` is not a list
- an entry is empty or is not a string
- an entry is not a Chrome match pattern

### MCP servers

`mcp` lists remote MCP (Model Context Protocol) servers for the side panel
agents. The in-page bubble does not use them.

```yaml
mcp:
  - name: orders
    description: Place and track customer orders
    url: https://mcp.acme.example/orders
    required: false
    apiKey: acme-shared-key   # optional, sent as Authorization: Bearer
    headers:                  # optional
      X-Tenant: acme
```

| Key | Required | Accepted values |
|---|---|---|
| `name` | Yes | A non-empty string, used once. Agent files name the server by it. Its tools get it as a prefix: `orders_place_order`. |
| `description` | Yes | A non-empty string. The model sees it as a tool guideline. |
| `url` | Yes | An `http://` or `https://` Streamable HTTP endpoint. |
| `required` | Yes | `true` or `false`. When `false` and the server cannot be reached, the side panel shows a notice and the agent runs without the server's tools. When `true`, a failure to connect is a startup error for that agent's chat. |
| `apiKey` | No | A string, sent as `Authorization: Bearer <apiKey>`. It is copied into `dist/brand.json`. |
| `headers` | No | A mapping of header names to string values, sent on every request. |

An agent uses a server only when its own file names it under `mcp` (see
[agents/](#agents)). The build adds each server's origin to the manifest's
`host_permissions`, for example `https://mcp.acme.example/*`. The build does
not connect to the servers.

The build fails, and writes no `dist/`, when:

- `mcp` is not a list, or an entry is not a mapping
- `name` or `description` is missing or empty
- two entries have the same `name`
- `url` is missing or does not start with `http://` or `https://`
- `required` is missing or is not `true` or `false`
- `apiKey` is not a string, or `headers` does not map names to strings

### Tool groups

`tools` switches built-in tool groups on or off. Leave a group out and it keeps
its current behaviour.

```yaml
tools:
  data:      { enabled: false }
  todo:      { enabled: true }
  scheduler: { enabled: true }
```

| Group | What it covers |
|---|---|
| `scheduler` | `set_schedule`, `list_schedules` and `cancel_schedule`. |
| `todo` | `todo_write` and `todo_read`, and the composer's todo indicator. |
| `data` | `list_data_sources`, `get_field_details`, `sample_field_values`, `query_data`. |

`show_generative_ui` is not available in the side panel, so there is no group
for it. It builds a `form` or `buttons` block, and it checks that block with
`ajv` first. `ajv` compiles a validator with `new Function`, which the
extension's Content Security Policy refuses, so the check fails and the tool
returns an error instead of a block. Every side panel agent runs without it,
whatever its `tools` list says.

### Skill groups

`skills` switches the built-in skill sets on or off, the same way.

```yaml
skills:
  core:      { enabled: false }
  dom:       { enabled: true }
  pageFetch: { enabled: true }
  tab:       { enabled: true }
  websiteEdit: { enabled: true }
  testing: { enabled: true }
```

| Group | Which agent has it | Skills in the group |
|---|---|---|
| `core` | the in-page agent | `query_data_advanced`, `present_to_user` |
| `dom` | the in-page agent | `multi_step_ui` |
| `pageFetch` | the in-page agent | `page_fetch` |
| `tab` | the side panel's agents | `tab_management`, `page_agent` |
| `websiteEdit` | the side panel's agents | `website_edit` |
| `testing` | the side panel's agents | `test_plan`, `test_report`, `explore_app` |

The skills in `brand/skills/` go to **every** agent — the in-page bubble and
every side panel agent — and are added on top of whichever groups are still
on. A side panel agent's own `skills` / `excludeSkills` still applies after
that. A brand skill with the same name as a built-in replaces it.

The build fails, and writes no `dist/`, when:

- a key under `tools` is not `scheduler`, `todo` or `data`
- a key under `skills` is not `core`, `dom`, `pageFetch`, `tab`, `websiteEdit` or `testing`
- a group's value is not a mapping carrying a boolean `enabled`

## skills

`brand/skills/` holds one markdown file per skill. See
[`skills/README.md`](skills/README.md) for the file format and the build
failures it can cause.

## model.yml

`model.yml` defines the models the options page table offers.

The file contains a `models` list. Each entry requires:

- `id` — unique identifier for the entry
- `label` — display name shown in the options table
- `endpoint` — absolute http or https URL
- `wireFormat` — `anthropic`, `openai`, or `gemini`
- `model` — model identifier sent to the endpoint

Optional keys:

- `provider` — row name in the options table (defaults to the endpoint's host and path). Entries with the same endpoint and wire format form one provider row.
- `vision` — boolean (`true` when the model accepts images, default `false`).
- `apiKey` — the brand's default key for this provider. It is sent in the
  wire format's auth header with no user action. The **Key** button on the
  options page replaces it. If entries of one provider row give different
  keys, the first entry's key is used. The key is in `dist/brand.json`, so
  use only a key you can ship.

The default entries are:

| ID | Label | Provider | Vision |
|---|---|---|---|
| `anthropic-sonnet` | Sonnet | Gateway | true |
| `openai-sonnet` | Sonnet OpenAI | Gateway | true |
| `gemini-flash` | Gemini Flash | Gateway | true |

The first entry in `models` is the default for a fresh profile with no saved settings.
If `model.yml` is absent, the extension falls back to its built-in model list.

The build fails, and writes no `dist/`, when:

- `model.yml` lacks a `models:` list
- `models` is empty
- an entry is not a YAML mapping
- an entry is missing `id`, `label`, `endpoint`, `wireFormat` or `model`, or
  one of them is empty
- an entry has an unknown `wireFormat`
- two entries share an `id`
- an endpoint has no scheme or is not http(s)

## icon.png

`icon.png` is the extension's icon. Supply one file; the build writes
`dist/icons/16.png`, `32.png`, `48.png` and `128.png` from it.

The file must be:

- a PNG, 8-bit RGBA (colour type 6), not interlaced
- square
- at least 128x128

The build fails, and writes no `dist/`, when any of those is not true. The
message names what it found.

## How the brand reaches each agent


1. The build compiles this folder into `dist/brand.json`.
2. The service worker reads that file once and serves it on the `brand:get`
   message.
3. The side panel asks the worker directly.
4. The in-page agent cannot reach `chrome.*`, so `bridge.js` asks the worker and
   forwards the brand on the same message that already carries the settings.
