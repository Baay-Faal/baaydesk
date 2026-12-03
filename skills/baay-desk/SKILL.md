---
name: baay-desk
description: >-
  Open or inspect Baay_Desk, the top-down pixel art virtual office showing active
  Antigravity and Gemini agents working, drinking coffee, and reading the newspaper.
  Use when the user asks to open Baay_Desk, view the virtual office, or get the
  local browser preview URL for Antigravity IDE.
---

# Baay_Desk

**Baay_Desk** renders a lightweight top-down pixel art office driven passively by Antigravity lifecycle hooks (`SessionStart`, `PreInvocation`, `PostToolUse`, `Stop`), without modifying project files or interfering with IDE permissions.

## How to Open Baay_Desk

1. **Inside Antigravity (MCP App side pane / inline):**
   Call the `open_baay_desk` tool on the `baay-desk_office` MCP server.
2. **Inside Antigravity IDE (Simple Browser) or a web browser:**
   Call `start_web_preview` (or `open_baay_desk` with `previewUrl: true`) to get the local `http://127.0.0.1:<port>` URL, then share the link with the user so they can open it alongside their code in Simple Browser or their browser.

## Notes

- All state is sanitized (no file contents, prompts, or raw commands) and stored in the plugin's persistent data folder.
- If no session has fired a hook yet, click **Démo** in the Baay_Desk toolbar to preview characters coding, grabbing coffee, and reading the newspaper.
