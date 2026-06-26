# Codex TUI

A terminal UI chat agent powered by [`@openai/codex-sdk`](https://github.com/openai/codex/blob/main/sdk/typescript/README.md), styled similarly to GitHub Copilot CLI.

## Features

- 💬 **Streaming chat** — tokens appear live as the agent responds
- 🛠 **Agentic loop** — the agent can create and edit files in your working directory
- 📂 **Tool call badges** — inline indicators show when files are being written
- 🗃 **Persistent threads** — conversation context is preserved across turns
- 🎯 **Model selection** — switch between available models (press `m`)
- ⌨️ **Keyboard shortcuts** — `Ctrl+C` to exit, `Ctrl+L` to clear history, `m` to select model

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Authenticate (no API key needed — uses device auth via ChatGPT/OpenAI)
# The TUI will prompt you automatically on first run.
# Or run manually beforehand:
#   ./node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex login --device-auth
# Credentials are stored in ~/.codex/auth.json

# 3. Run
npm run dev
# or build and run
npm run build && npm start
```

> **Note:** No `OPENAI_API_KEY` env var is required. The app uses the device auth
> flow (`codex login --device-auth`) which stores credentials in `~/.codex/auth.json`.
> These are automatically used by the underlying `codex exec` process.

## Architecture

```
src/
  index.tsx                   ← entry point
  App.tsx                     ← root component
  types.ts                    ← shared interfaces (Message, ToolEvent, UsageStats)
  models.ts                   ← reads available models from ~/.codex/models_cache.json
  login.ts                    ← device auth flow (codex login --device-auth)
  hooks/
    useCodexThread.ts         ← Codex SDK wrapper; streams events into React state
  components/
    LoginGate.tsx             ← device auth prompt (shown before main app if not logged in)
    MessageList.tsx           ← scrollable chat history with live token streaming
    ToolCallBadge.tsx         ← file write / command run indicators
    InputBar.tsx              ← text input with submit and clear
    StatusBar.tsx             ← model · cwd · token usage
    ModelSelector.tsx         ← modal for switching models (press 'm')
```

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `Enter` | Send message |
| `Ctrl+C` | Exit |
| `Ctrl+L` | Clear chat history |
| `m` | Open model selector |
| `↑/↓` (in model selector) | Navigate models |
| `Esc` (in model selector) | Close without changing |

## SDK Event Mapping

| SDK event         | TUI behaviour                              |
|-------------------|--------------------------------------------|
| `item.updated`    | Streams agent tokens into the message      |
| `item.completed`  | Finalises message; updates tool badge      |
| `item.started`    | Shows `⋯ writing src/foo.ts` badge         |
| `turn.completed`  | Hides spinner, shows token usage           |
| `turn.failed`     | Shows error, re-enables input              |

## Out of scope (POC)

- Commands / slash commands
- Skills / plugins
- Image input
