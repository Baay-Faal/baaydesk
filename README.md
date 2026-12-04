<p align="center">
  <img src="./assets/logo.svg" width="72" height="72" alt="Baay_Desk logo" />
</p>

<h1 align="center">Baay_Desk</h1>

<p align="center">
  <strong>Top-down 2D pixel art virtual office for Google Antigravity &amp; Antigravity IDE.</strong><br/>
  Watch Gemini agents and subagents code, run terminals, research docs, grab coffee, and read the newspaper in real time — with zero impact on your projects or IDE permissions.
</p>

<p align="center">
  <a href="./README.fr.md">🇫🇷 Version française</a> ·
  <a href="#installation-on-another-machine">Installation</a> ·
  <a href="#why-baay_desk-is-useful-for-antigravity-devs">Features</a> ·
  <a href="#architecture">Architecture</a>
</p>

<p align="center">
  <img src="./assets/baay-desk-demo.gif" alt="Baay_Desk top-down pixel art virtual office demo" width="760" />
</p>

---

## Why Baay_Desk is useful for Antigravity devs

When running multiple conversations, background tasks, or subagents in **Antigravity** / **Antigravity IDE**, it is easy to lose track of which agent is editing files, running tests, researching, or waiting for your next prompt.

**Baay_Desk** turns Antigravity lifecycle hooks into a lightweight, zero-friction visual monitor:

- **At-a-glance multi-agent activity:** Every active session and spawned subagent (`invoke_subagent`) gets a character in a classic top-down pixel office with live status badges (`[CODE]`, `[>_]`, `[DOC]`, `[TEAM]`, `[CAFE]`, `[NEWS]`).
- **Zero project pollution:** Everything installs globally under `~/.gemini/config/plugins/baay-desk/` and writes state only to Antigravity's `${PLUGIN_DATA}/state.json`. Nothing is ever added to your repositories.
- **Permission-safe & non-blocking:** Uses strictly passive hooks (`SessionStart`, `PreInvocation`, `PostToolUse`, `Stop` — **never `PreToolUse`**), fails open silently on any error, and never alters IDE approval prompts.
- **Privacy-first:** Only records a short session ID, model name, workspace folder name, tool name, and timestamp. **Never** stores file contents, prompts, secrets, or raw shell commands.
- **Integrated `ON` / `OFF` switch:** Pause or resume live tracking in one click directly inside the Baay_Desk toolbar (`set_desk_enabled` / `/api/toggle`).
- **Works in both Antigravity & Antigravity IDE:**
  - Embedded **MCP App** (`aux_pane` side panel, `global` sidebar view, or inline via `open_baay_desk`).
  - **Local Web Preview** (`http://127.0.0.1:4242`) via `start_web_preview` for Antigravity IDE's **Simple Browser** or any browser.

---

## How the virtual office behaves

| Agent state | Antigravity trigger | What happens in Baay_Desk |
| :--- | :--- | :--- |
| **Arriving** | `SessionStart` | Character enters the room and walks to an open desk |
| **Thinking** | `PreInvocation` | Sits at desk with `[...]` bubble |
| **Coding** | `PostToolUse` (`edit_file`, `write_file`) | Types at keyboard with glowing blue monitor |
| **Terminal / Tests** | `PostToolUse` (`run_command`, `manage_task`) | Switches monitor to green terminal mode (`[>_]`) |
| **Researching** | `PostToolUse` (`read_file`, `search_web`) | Walks to the bookshelves (`[DOC]`) |
| **Subagent spawned** | `PostToolUse` (`invoke_subagent`) | A dedicated coworker joins another workstation |
| **Break time** | `Stop` or idle > 15s | Walks to the **Coffee Corner** (steaming mug) or sits on the **Lounge Sofa** reading the **newspaper** |

---

## Installation on another machine

### Prerequisites
- **Node.js `>= 20`** installed and available on `PATH` (`node -v`).
- **Google Antigravity** and/or **Antigravity IDE**.
- *(No `npm install` required for end users — the compiled single-file UI bundle `dist/index.html` is pre-built in this repository.)*

### Option 1: Install via Antigravity CLI
```bash
agy plugin install https://github.com/Baay-Faal/baaydesk
```

### Option 2: Install on any OS (Windows / macOS / Linux)
Works even if the `agy` CLI is not on your `PATH`:

```bash
git clone https://github.com/Baay-Faal/baaydesk.git
cd baaydesk
node scripts/install.mjs
```

This copies the plugin cleanly into `~/.gemini/config/plugins/baay-desk/`.
Restart Antigravity / Antigravity IDE (or refresh MCP servers) to activate it.

### Verify installation
```bash
npm test
```

### Uninstall
```bash
node scripts/install.mjs --uninstall
```
*(Or remove `~/.gemini/config/plugins/baay-desk/` and disable/uninstall from Antigravity's Plugins page.)*

---

## Usage

- **In Antigravity:** Ask in chat *"Open Baay_Desk"* (or open **Baay_Desk** from the side-pane `+` menu / sidebar).
- **In Antigravity IDE:** Ask in chat *"Start Baay_Desk web preview"* to get `http://127.0.0.1:4242` and open it in **Simple Browser** right next to your code.
- **Toolbar controls:**
  - **`ON` / `OFF`**: Enable or pause live hook tracking immediately.
  - **`Démo`**: Preview animated characters coding, grabbing coffee, and reading the newspaper even when no session is active.
  - **`Journal`**: Toggle the collapsible live event feed (capped at 50 sanitized entries).

---

## Architecture

```text
baaydesk/
├── plugin.json               # Plugin manifest (name: "baay-desk", displayName: "Baay_Desk")
├── hooks.json                # Passive lifecycle hooks (SessionStart, PreInvocation, PostToolUse, Stop)
├── mcp_config.json           # MCP server config (${PLUGIN_ROOT}/src/mcp-server.mjs)
├── assets/logo.svg           # Plugin icon
├── skills/baay-desk/SKILL.md # Skill instructions for opening & controlling Baay_Desk
├── scripts/
│   ├── state.mjs             # Atomic state store, TTL pruning, sanitization, tool-to-activity mapping
│   ├── hook.mjs              # Fast fail-open hook runner
│   └── install.mjs           # Cross-platform installer & uninstaller
├── src/
│   └── mcp-server.mjs        # Zero-dependency stdio MCP App server + local HTTP preview server
├── ui/                       # TypeScript + HTML5 Canvas source (@modelcontextprotocol/ext-apps + Vite)
├── dist/index.html           # Pre-built self-contained single-file UI bundle
└── tests/                    # Node test suite (state, hooks, MCP protocol, installer)
```

### Building the UI from source (for contributors)
```bash
npm run build:ui
npm test
```

---

## Roadmap

- **Cursor support:** Bridge Cursor lifecycle hooks into `scripts/state.mjs` so Cursor sessions animate in the same office.
- **VS Code support:** Add a lightweight VS Code Webview / agent-hook adapter alongside the Antigravity plugin.
- **Office customization:** Selectable themes (night mode, studio loft), custom character avatars, and optional sound chimes.

## License

MIT — see [LICENSE](./LICENSE).
