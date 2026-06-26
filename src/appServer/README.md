# App-Server Implementation

This is the new **production-ready** implementation using `codex app-server` with full bidirectional JSON-RPC communication.

## Architecture

```
AppServerApp (React UI)
    ↓
useAppServerThread (React Hook)
    ↓
AppServerThread (Thread Management)
    ↓
AppServerClient (JSON-RPC Client)
    ↓
codex app-server --stdio (subprocess)
```

## Key Features

✅ **Interactive Approvals** - Full support for command/file approvals via JSON-RPC requests
✅ **Guardian AI** - Auto-approval notifications for safe operations
✅ **Bidirectional Communication** - stdin/stdout kept open for requests/responses
✅ **Model Selection** - Switch models on the fly (press 'm')
✅ **Session Persistence** - Automatic session storage to `~/.codex/sessions/`
✅ **Device Auth** - No API key needed, uses same login as VS Code extension

## Files

### Core Implementation
- `src/appServer/client.ts` - Low-level JSON-RPC client for app-server
- `src/appServer/thread.ts` - Thread/turn lifecycle management
- `src/hooks/useAppServerThread.ts` - React integration hook
- `src/components/ApprovalModal.tsx` - UI for approval prompts
- `src/AppServerApp.tsx` - Main app using app-server implementation

### Generated Types (Reference Only)
- `src/appServer/types/**` - Protocol types generated from Codex source
  - Not actively used (we use `any` for simplicity)
  - Available for reference and future type-safe implementation

### Legacy (SDK-based)
- `src/legacy/**` - Original SDK implementation preserved for reference
- `src/App.tsx` - Legacy app component (not used)

## How It Works

### 1. Connection Flow

```typescript
// Start app-server subprocess
const client = new AppServerClient();
await client.start(); // spawns: codex app-server --stdio

// Initialize handshake
await client.initialize({
  name: "codex_tui_poc",
  title: "Codex TUI POC",
  version: "0.1.0",
});

// Now ready for threads
```

### 2. Thread/Turn Flow

```typescript
// Start thread
await thread.startThread();
// → sends: { "method": "thread/start", "id": 1, "params": {...} }
// ← receives: { "id": 1, "result": { "thread": { "id": "thr_123" } } }

// Start turn (send message)
await thread.startTurn("Create a file");
// → sends: { "method": "turn/start", "id": 2, "params": {...} }
// ← receives stream of notifications:
//    { "method": "turn/started", ... }
//    { "method": "item/started", ... }
//    { "method": "item/agentMessage/delta", "params": { "delta": "Hello" } }
//    { "method": "turn/completed", ... }
```

### 3. Approval Flow

```typescript
// Server sends approval request:
{ 
  "method": "item/commandExecution/requestApproval",
  "id": "req-123",
  "params": {
    "command": "rm file.txt",
    "cwd": "/workspace",
    ...
  }
}

// TUI shows ApprovalModal, user presses 'a' for approve

// Client responds:
{
  "id": "req-123",
  "result": { "decision": "approved" }
}

// Execution continues...
```

### 4. Guardian Auto-Approval

```typescript
// Guardian reviews command:
{ "method": "item/autoApprovalReview/started", ... }

// Guardian auto-approves (or asks user):
{ "method": "item/autoApprovalReview/completed", 
  "params": { "status": "approved" } }

// No user prompt needed!
```

## Usage

```bash
# Build
npm run build

# Run (uses app-server implementation)
npm start
```

### Keyboard Shortcuts

- **Enter** - Send message
- **Ctrl+L** - Clear history
- **m** - Open model selector
- **a** - Approve (when approval prompt shown)
- **d** - Deny (when approval prompt shown)
- **x** - Abort turn (when approval prompt shown)

## Configuration

Edit `src/hooks/useAppServerThread.ts` to change defaults:

```typescript
const thread = new AppServerThread({
  model: "gpt-5.4-mini",              // Model to use
  cwd: process.cwd(),                  // Working directory
  approvalPolicy: "on-request",        // never | on-request | on-failure | untrusted
  sandbox: "workspace-write",          // read-only | workspace-write | danger-full-access
  personality: "friendly",             // friendly | pragmatic | none
});
```

## Comparison: SDK vs App-Server

| Feature | SDK (Legacy) | App-Server (New) |
|---------|--------------|------------------|
| Protocol | JSONL streaming | JSON-RPC 2.0 |
| Communication | One-way | Bidirectional |
| Approvals | ❌ Auto-approved | ✅ Interactive |
| Guardian AI | ❌ No visibility | ✅ Notifications |
| Session resume | Via SDK API | Via thread/resume |
| Complexity | Low | Medium |
| VS Code parity | Partial | **Full** |

## Debugging

Enable debug output:

```bash
# Show app-server stderr (logs, warnings)
LOG_FORMAT=json npm start

# Show all stderr from app-server process
# (modify useAppServerThread.ts to log stderr events)
```

## Next Steps

- [ ] Implement session resumption (save thread_id, call thread/resume on restart)
- [ ] Add tool call badges for file/command operations
- [ ] Display Guardian reasoning in approval UI
- [ ] Add exec policy amendments (approve for session)
- [ ] Implement collaborative mode selection
- [ ] Add MCP server integration

## References

- [App-Server Official Docs](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md)
- [Protocol Types](./src/appServer/types/) - Generated from Codex source
- [Implementation Notes](~/.copilot/session-state/.../files/app-server-implementation-notes.md)
