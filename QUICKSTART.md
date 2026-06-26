# Codex TUI - Quick Start Guide

## Installation

```bash
# Already installed! Just build:
npm run build
```

## Running

```bash
npm start
```

## First Time Setup

1. **Login (if not already logged in):**
   - The TUI will automatically prompt for device authentication
   - Follow the URL shown to authorize the device
   - No API key needed - uses same auth as VS Code extension

2. **Start chatting:**
   - Type your message and press Enter
   - The agent will respond with streaming text

## Features

### 💬 Chat
- Type messages and get responses
- Streaming text (token-by-token)
- Error handling and status display

### ✅ Interactive Approvals
When the agent wants to run a command or edit a file, you'll see:

```
╔═══════════════════════════════════════════╗
║ ⚠️  Approval Required                     ║
║ Type: command                             ║
║ Command: npm install                      ║
║                                           ║
║ [A]pprove  [D]eny  [X] Abort turn        ║
╚═══════════════════════════════════════════╝
```

**Press:**
- `a` - Approve this operation
- `d` - Deny this operation
- `x` - Abort the entire turn

### 🤖 Guardian AI
For safe operations, Guardian AI can auto-approve without asking:
- Safe file reads
- Benign commands
- Low-risk operations

You'll see notifications when Guardian reviews and auto-approves.

### 🎨 Model Selection
Press `m` to open the model selector:
- Navigate with arrow keys
- Press Enter to select
- Press Esc to close

Available models are loaded from `~/.codex/models_cache.json`

### ⌨️ Keyboard Shortcuts
- **Enter** - Send message
- **Ctrl+L** - Clear chat history
- **m** - Open model selector
- **a** - Approve (when approval prompt shown)
- **d** - Deny (when approval prompt shown)  
- **x** - Abort turn (when approval prompt shown)

## Examples

### Example 1: File Creation
```
You: create a file called test.txt with "hello world"

Agent: I'll create that file for you.

╔═══════════════════════════════════════════╗
║ ⚠️  Approval Required                     ║
║ Type: file                                ║
║ Reason: Writing new file                  ║
╚═══════════════════════════════════════════╝

[Press 'a' to approve]

Agent: File created successfully!
```

### Example 2: Running Commands
```
You: run npm install

Agent: I'll install the npm packages.

╔═══════════════════════════════════════════╗
║ ⚠️  Approval Required                     ║
║ Type: command                             ║
║ Command: npm install                      ║
║ Working directory: /home/user/project     ║
╚═══════════════════════════════════════════╝

[Press 'a' to approve]

Agent: [command output...]
```

### Example 3: Guardian Auto-Approval
```
You: list files in the current directory

Agent: [Guardian auto-approves 'ls' command]
[Output shown immediately without approval prompt]
```

## Configuration

Default settings (in `src/hooks/useAppServerThread.ts`):

```typescript
{
  model: "gpt-5.4-mini",
  approvalPolicy: "on-request",    // Ask for approvals
  sandbox: "workspace-write",       // Restrict to workspace
  personality: "friendly"
}
```

**Approval Policies:**
- `never` - Never ask (dangerous!)
- `on-request` - Ask for risky operations (recommended)
- `on-failure` - Ask only if command fails
- `untrusted` - Ask for everything

**Sandbox Modes:**
- `read-only` - No file writes allowed
- `workspace-write` - Can write to current directory (recommended)
- `danger-full-access` - Full filesystem access (dangerous!)

## Troubleshooting

### "Not logged in" error
```bash
# Login manually:
codex login --device-auth

# Or just restart the TUI - it will prompt automatically
```

### "Auth token expired" (401 errors)
```bash
# Logout and login again:
codex logout
npm start  # Will prompt for login
```

### Port already in use / Process errors
```bash
# Kill any stuck processes:
pkill -f "codex app-server"

# Then restart:
npm start
```

### Model not found
```bash
# Refresh model cache:
codex login status  # This refreshes models

# Check available models:
cat ~/.codex/models_cache.json
```

## Architecture

This TUI uses the **app-server** implementation:

```
AppServerApp (UI)
  ↓
useAppServerThread (React Hook)
  ↓
AppServerThread (Management)
  ↓
AppServerClient (JSON-RPC)
  ↓
codex app-server --stdio (subprocess)
```

**Not using the SDK wrapper** - this is a direct JSON-RPC client like VS Code!

## Session Persistence

All conversations are automatically saved to:
```
~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl
```

**Note:** Session resumption not yet implemented in the TUI, but files are there!

## Legacy SDK Implementation

The original SDK-based implementation is preserved in `src/legacy/` and `src/App.tsx`.

To switch back to legacy mode:
```typescript
// In src/index.tsx:
import { App } from "./App.js";  // Legacy
// import { AppServerApp } from "./AppServerApp.js";  // App-server

render(<LoginGate><App /></LoginGate>);
```

## More Information

- Full implementation: `src/appServer/README.md`
- Protocol docs: `~/.copilot/session-state/.../files/`
- Official docs: https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md
