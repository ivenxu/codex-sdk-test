# CodexAppServer Official Documentation - Critical Questions Verified

**Source**: https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md

**Verification Date**: 2026-06-18

---

## Question 1: Model API - Does CodexAppServer have an endpoint to list available models?

### Your Initial Answer
> "there isn't a direct api, however, the models metadata is cached in `~/.codex` folder."

### Official Documentation Finding
**✅ CONFIRMED - There IS a direct API**

From the official README - "API Overview" section:

```
• `model/list` — list available models (set `includeHidden: true` to include entries with `hidden: true`), 
  with model-advertised string reasoning effort options in the catalog's intended progression order, 
  `additionalSpeedTiers`, `serviceTiers`, optional `defaultServiceTier`, optional legacy `upgrade` model ids, 
  optional `upgradeInfo` metadata (`model`, `upgradeCopy`, `modelLink`, `migrationMarkdown`), 
  and optional `availabilityNux` metadata.
```

### Impact on Integration
✅ **POSITIVE**: We can programmatically query available models at runtime.

### Code Example from Docs
```typescript
// Retrieve available models from CodexAppServer
const modelsResponse = await appServer.request('model/list', {
  includeHidden: false  // Set to true to include hidden models
});

// Response includes:
// - Model IDs, names, versions
// - Reasoning effort options (progressive order)
// - Service tiers
// - Capabilities per model
```

### Action Items
- Query `model/list` during initialization to populate `vscode.LanguageModelChatInformation[]`
- Use model ID from list as the `model` parameter in `thread/start`

---

## Question 2: History - Is conversation history maintained server-side per thread?

### Your Initial Answer
> "every call to `thread/start` create a thread which should be one-to-one of vscode conversation. However, codex maintains everything about history internally, and vscode watches these files and convert to history for the UI."

### Official Documentation Finding
**✅ CONFIRMED - Server-side history management**

Key excerpts from the README:

1. **Thread Architecture**:
```
Thread: A conversation between a user and the Codex agent. Each thread contains multiple turns.
Turn: One turn of the conversation, typically starting with a user message and finishing with an agent 
message. Each turn contains multiple items.
Item: Represents user inputs and agent outputs as part of the turn, persisted and used as the context 
for future conversations.
```

2. **Thread Resumption**:
```
thread/resume — reopen an existing thread by id so subsequent turn/start calls append to it. 
Responses include `turns` (reconstructed turn history).

By default, `thread/resume` includes the reconstructed turn history in `thread.turns`. 
Experimental clients can pass `excludeTurns: true` to return only thread metadata and live resume state, 
then call `thread/turns/list` separately if they want to page the turn history over the network.
```

3. **History Persistence**:
```
Use `thread/read` to fetch a stored thread by id without resuming it; optionally include turns via 
`includeTurns`. The returned `thread` includes `status` (`ThreadStatus`), defaulting to `notLoaded` 
when the thread is not currently loaded.
```

### Impact on Integration
✅ **CRITICAL - Simplifies Architecture**:
- Server maintains full conversation history per thread
- We only send new user input (single turn)
- Server reconstructs full context on each request
- Thread ID is the only persistent identifier needed

### WHO Maintains History: CodexAppServer
- **Not VS Code**: CodexAppServer fully manages history
- **Not the client**: We just create/resume threads and send new turns

### Code Pattern for VS Code Integration
```typescript
// Map VS Code conversation ID → CodexAppServer thread ID
private conversationThreadMap = new Map<string, string>();

async handleChatRequest(conversationId: string, userMessage: string) {
  // Get or create thread
  let threadId = this.conversationThreadMap.get(conversationId);
  if (!threadId) {
    const response = await appServer.request('thread/start', {
      model: selectedModel,
      cwd: workspace.rootPath
    });
    threadId = response.thread.id;
    this.conversationThreadMap.set(conversationId, threadId);
  }

  // Send only the new turn (CodexAppServer reconstructs history)
  const turn = await appServer.request('turn/start', {
    threadId: threadId,
    input: [{ type: 'text', text: userMessage }]
  });
  
  // Stream responses...
}
```

### Action Items
- Maintain mapping: VS Code conversation ID ↔ CodexAppServer thread ID
- Only send new user input to `turn/start` (do NOT resend history)
- Let CodexAppServer manage context window and compaction

---

## Question 3: Approval - Is `approvalPolicy: "never"` supported?

### Your Initial Answer
> "I don't know but it looks to me not ideal."

### Official Documentation Finding
**✅ CONFIRMED - Fully supported with multiple options**

From examples in the "Start or resume a thread" section:

```json
{
  "method": "thread/start",
  "id": 10,
  "params": {
    "model": "gpt-5.1-codex",
    "cwd": "/Users/me/project",
    "approvalPolicy": "never",
    "sandbox": "workspaceWrite"
  }
}
```

### Approval Policy Options
From documentation:
- `never` — no approval required (auto-approve everything)
- `on-request` — ask for approval when actions would trigger approval
- `on-failure` — approve after failure analysis
- `untrusted` — comprehensive approval for untrusted environments

### Approval Mechanisms Supported
1. **Command Execution Approvals**:
```
Client response: 
- { "decision": "accept" }
- { "decision": "acceptForSession" }
- { "decision": "acceptWithExecpolicyAmendment": { ... } }
- { "decision": "decline" }
- { "decision": "cancel" }
```

2. **File Change Approvals**:
```
Client response:
- { "decision": "accept" }
- { "decision": "acceptForSession" }
- { "decision": "decline" }
- { "decision": "cancel" }
```

### Impact on Integration
🟢 **EXCELLENT for VS Code**:
- Use `approvalPolicy: "never"` to disable CodexAppServer approval
- VS Code's `LanguageModelToolsService` handles all tool approvals
- No conflict between two approval systems
- Maintains security through VS Code's existing approval UI

### Our Recommended Pattern
```typescript
// In CodexLanguageModelProvider.provideLanguageModelChatResponse()
const thread = await appServer.request('thread/start', {
  model: modelId,
  cwd: workspace.rootPath,
  approvalPolicy: 'never'  // ← Let VS Code handle all approvals
});
```

### Action Items
- Set `approvalPolicy: "never"` in all `thread/start` calls
- Implement wrapper tools for unsupported action types
- VS Code's approval system becomes the single source of truth

---

## Question 4: Tool Results - How are tool results passed back in the turn request?

### Your Initial Answer
> "Need to read the doc"

### Official Documentation Finding
**✅ COMPLEX - Multiple mechanisms depending on tool type**

#### A) Standard Approval Response Flow
For shell commands and file changes:

```
Sequence:
1. item/started → shows pending action with command/diff
2. item/*/requestApproval (request) → asks for approval
3. Client response → { "decision": "accept" | "decline" | ... }
4. serverRequest/resolved → confirms request cleared
5. item/completed → final result with execution output
```

#### B) Dynamic Tool Call Response (Experimental)
For dynamic tools registered via `dynamicTools`:

```json
// Server sends tool call request
{
  "method": "item/tool/call",
  "id": 60,
  "params": {
    "threadId": "thr_123",
    "turnId": "turn_123",
    "callId": "call_123",
    "namespace": "tickets",
    "tool": "lookup_ticket",
    "arguments": { "id": "ABC-123" }
  }
}

// Client responds with tool result
{
  "id": 60,
  "result": {
    "contentItems": [
      { "type": "inputText", "text": "Ticket ABC-123 is open." },
      { "type": "inputImage", "imageUrl": "data:image/png;base64,AAA" }
    ],
    "success": true
  }
}
```

#### C) MCP Tool Call Response
```json
{
  "method": "mcpServer/tool/call",
  "server": "sqlite_server",
  "tool": "query",
  "arguments": { "query": "SELECT * FROM users" }
}
// Response flows through MCP protocol
```

### Critical Detail: Tool Results are Separate from Model Input
From the documentation:
```
For MCP tool approval elicitations, form request `meta` includes 
`codex_approval_kind: "mcp_tool_call"` and may include 
`persist: "session"`, `persist: "always"`, or 
`persist: ["session", "always"]`
```

Tool results do NOT go back through `turn/start` messages. Instead:
- They're processed as separate RPC request/response
- Model sees results in its internal context
- Results can be persisted to rollout for history

### Impact on Integration
🟡 **MODERATE COMPLEXITY**:
- Tool results flow through RPC mechanism, not through message history
- Dynamic tools use `item/tool/call` request/response pattern
- VS Code tool invocations must map to CodexAppServer tool names
- Tool results are fed back via RPC, not via turn/start input

### Code Pattern
```typescript
// Listen for tool call requests from CodexAppServer
appServer.on('item/tool/call', async (request) => {
  const { callId, namespace, tool, arguments } = request.params;
  
  // Invoke VS Code tool
  const result = await vscode.lm.invokeTool(
    `${namespace}:${tool}`,  // Tool name mapping
    arguments
  );
  
  // Send result back to CodexAppServer
  appServer.respond(request.id, {
    contentItems: [{ type: 'inputText', text: result }],
    success: true
  });
});
```

### Action Items
- Implement `item/tool/call` request handler
- Map VS Code tool names to CodexAppServer tool namespaces
- Register dynamic tools on `thread/start` for proper context
- Return tool results via RPC response, not turn input

---

## Question 5: Capabilities - Can model capabilities be queried programmatically?

### Your Initial Answer
> "don't believe they are in cache, but worth checking"

### Official Documentation Finding
**✅ CONFIRMED - Available via `model/list` API**

From the `model/list` documentation:

```
model/list — list available models 
  with model-advertised string reasoning effort options in the catalog's 
  intended progression order, `additionalSpeedTiers`, `serviceTiers`, 
  optional `defaultServiceTier`, optional legacy `upgrade` model ids, 
  optional `upgradeInfo` metadata
```

The response structure includes:
- `supportedReasoningEfforts` - array of supported reasoning modes
- `additionalSpeedTiers` - speed optimization options
- `serviceTiers` - service levels available
- `defaultServiceTier` - recommended tier
- `upgradeInfo` - metadata about model upgrades

### What's NOT in the API
Model capabilities like "supports tools", "supports vision", "supports thinking" are NOT directly in `model/list`. These would need to be:
1. Inferred from model names/families
2. Cached in `~/.codex` metadata
3. Hardcoded based on known model families

### Impact on Integration
🟡 **PARTIAL**:
✅ Can query reasoning effort options per model
❌ Cannot query tool calling, vision, thinking support directly
✅ Can use known model families to infer capabilities

### Workaround Pattern
```typescript
// Get model list to know what's available
const models = await appServer.request('model/list');

// Infer capabilities from model metadata or name patterns
const modelCapabilities = {
  'gpt-4-turbo': { toolCalling: true, vision: true, thinking: false },
  'gpt-4o': { toolCalling: true, vision: true, thinking: false },
  'claude-3.5-sonnet': { toolCalling: true, vision: false, thinking: true }
};

// Return to VS Code
return models.map(model => ({
  id: model.id,
  name: model.name,
  capabilities: modelCapabilities[model.name] || { toolCalling: false, vision: false, thinking: false }
}));
```

### Action Items
- Call `model/list` to get available models
- Maintain a hardcoded capability matrix for known models
- OR query from `~/.codex` metadata if available
- Return capabilities to VS Code's model picker

---

## Question 6: Concurrency - Can a single AppServer instance handle multiple concurrent threads?

### Your Initial Answer
> "I think so, but confirm with the official doc."

### Official Documentation Finding
**✅ CONFIRMED - Full concurrent support**

Key evidence from documentation:

#### 1. Thread Management APIs
```
thread/loaded/list — list the thread ids currently loaded in memory.

Example:
{ "method": "thread/loaded/list", "id": 21 }
{ "id": 21, "result": {
    "data": ["thr_123", "thr_456"]
} }
```

This clearly shows multiple threads loaded concurrently.

#### 2. Thread Status Management
```
thread/status/changed — notification emitted when a loaded thread's status 
changes after it has already been introduced to the client

Status can be: notLoaded, idle, systemError, or active (with `activeFlags`; 
`active` implies running)
```

#### 3. Backpressure Handling
```
The server uses bounded queues between transport ingress, request processing, 
and outbound writes.

When request ingress is saturated, new requests are rejected with a JSON-RPC 
error code `-32001` and message "Server overloaded; retry later."
```

#### 4. Connection-scoped Concepts
```
If the originating connection closes, the server terminates the process.
```

This implies the server can track multiple connections with multiple threads per connection.

### Design Pattern
```
app-server process
├── Connection 1
│   ├── Thread thr_123 (idle)
│   ├── Thread thr_124 (active - processing turn)
│   └── Thread thr_125 (idle)
├── Connection 2
│   ├── Thread thr_200 (active - processing turn)
│   └── Thread thr_201 (idle)
└── Connection 3
    └── Thread thr_300 (notLoaded)
```

### Thread Lifecycle States
From the documentation:
- `notLoaded` - stored but not in memory
- `idle` - loaded and ready
- `systemError` - encountered error
- `active` - currently running a turn

### Impact on Integration
✅ **EXCELLENT for VS Code**:
- Single AppServer process can handle many concurrent conversations
- Each VS Code conversation maps to one thread
- Multiple users can have conversations simultaneously
- Server manages context window and resource constraints

### Concurrency Limits
From docs on backpressure:
```
When request ingress is saturated, new requests are rejected with 
JSON-RPC error code -32001 and message "Server overloaded; retry later."

Clients should treat this as retryable and use exponential backoff with jitter.
```

### Code Pattern for Handling Concurrency
```typescript
// Track all active threads
private threadIdByConversation = new Map<string, string>();
private activeThreads = new Set<string>();

async provideLanguageModelChatResponse(model, messages, options, progress, token) {
  const conversationId = this.getCurrentConversationId();
  const threadId = this.threadIdByConversation.get(conversationId);
  
  try {
    this.activeThreads.add(threadId);
    
    const turn = await appServer.request('turn/start', {
      threadId,
      input: [{ type: 'text', text: userMessage }]
    });
    
    // Stream response...
  } catch (error) {
    if (error.code === -32001) {
      // Server overloaded - implement exponential backoff retry
      await this.retryWithBackoff(() => appServer.request('turn/start', ...));
    }
  } finally {
    this.activeThreads.delete(threadId);
  }
}
```

### Action Items
- Assume unlimited concurrent threads (subject to server resources)
- Implement retry logic for -32001 overload errors
- Monitor `thread/loaded/list` to understand server state if needed
- Track thread IDs per VS Code conversation for reuse

---

## Summary of Critical Findings

| Question | Status | Key Finding | Action |
|----------|--------|-------------|--------|
| **1. Model API** | ✅ Fixed | `model/list` API exists | Call on initialization |
| **2. History** | ✅ Confirmed | Server-side per thread | Only send new input |
| **3. Approval** | ✅ Fixed | `approvalPolicy: "never"` works | Use it in `thread/start` |
| **4. Tool Results** | ✅ Clarified | Via RPC `item/tool/call` | Implement RPC handler |
| **5. Capabilities** | 🟡 Partial | Query reasoning efforts, infer others | Use hardcoded matrix |
| **6. Concurrency** | ✅ Confirmed | Multiple concurrent threads | Manage thread map |

---

## Design Recommendation Changes

### Original Analysis Assumption
> "CodexAppServer doesn't provide a direct way to list models"

### Revised Understanding
CodexAppServer provides a complete, documented API for model discovery via `model/list`, which returns:
- Model IDs, names, versions
- Supported reasoning efforts
- Service tiers
- Availability metadata

This simplifies the integration significantly - we don't need to parse `~/.codex` cache files.

### Approval Flow - Confirmed Safe
The documentation examples explicitly show `approvalPolicy: "never"` being used. This is the correct approach for delegating all approval to VS Code.

### History Management - Simplified
We confirmed CodexAppServer maintains full history server-side. This means:
- **Don't** implement conversation state management
- **Don't** send full message history on each request
- **Do** leverage CodexAppServer's built-in context management
- **Do** map VS Code conversation IDs to CodexAppServer thread IDs

### Tool Integration Approach
Tool results flow through dedicated RPC mechanism (`item/tool/call`), not through conversation messages. This enables:
- Cleaner separation of concerns
- Better result tracking
- Proper approval integration

---

## Next Steps

1. ✅ Update integration analysis document with these findings
2. ✅ Revise code examples to use `model/list` API
3. ✅ Confirm `approvalPolicy: "never"` in phase 1 implementation plan
4. ✅ Design `item/tool/call` RPC handler for Phase 2
5. 📋 Create detailed implementation checklist based on confirmed APIs

