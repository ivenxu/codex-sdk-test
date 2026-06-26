# CodexAppServer Integration Analysis: LM Provider vs Chat Participant

## Executive Summary

This document evaluates two integration patterns for connecting CodexAppServer to the VS Code chat UI. Both have been verified against VS Code source code.

**Previous verdict was incorrect.** The LM Provider pattern has four unresolvable architectural mismatches for a stateful CLI agent. The Chat Participant pattern is a significantly better fit but still requires substantial bridging work equivalent to reimplementing parts of `agentHostSessionHandler.ts`.

| Pattern | Verdict | Effort |
|---|---|---|
| **LM Provider** | ❌ Fundamentally mismatched — 4 unresolvable gaps | N/A |
| **Chat Participant** | ⚠️ Feasible with significant bridging work | 6–10 weeks |
| **Agent Host (internal)** | ✅ Designed for this use case — used by Codex/Claude/CopilotCLI | Requires MS internal access |

**Source code references used throughout this document:**
- `src/vscode-dts/vscode.proposed.chatProvider.d.ts` — LM Provider interface
- `src/vscode-dts/vscode.d.ts` — Chat Participant public API  
- `src/vs/workbench/contrib/chat/browser/tools/languageModelToolsService.ts` — Tool approval mechanics
- `src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostSessionHandler.ts` — Agent-host reference
- `src/vs/platform/agentHost/node/codex/codexAgent.ts` — Codex session management
- `src/vscode-dts/vscode.proposed.chatParticipantPrivate.d.ts` — Private proposed API

---

## 1. Why Feima's LM Provider Pattern Does NOT Apply to CodexAppServer

The Feima extension is a stateless LLM router: it forwards messages to a REST endpoint and streams text back. That is exactly what `LanguageModelChatProvider` is designed for.

CodexAppServer is fundamentally different: it is a **stateful agentic subprocess** that manages conversation threads, executes shell commands, edits files, and requests human approval mid-execution. The two have opposite design assumptions.

### Feima Pattern (Stateless Router)

```
VS Code Chat UI
    ↓
LanguageModelChatProvider (public API)
    ↓
FeimaLanguageModelProvider
    ↓ stateless: full message history sent every call
Feima REST API (OpenAI-compatible /chat/completions)
```

Feima's model fits `LanguageModelChatProvider` because:
- Each call is independent — no subprocess to manage
- The API returns text/tool-call parts — matches `LanguageModelResponsePart2`
- No approval UI needed — tool execution is handled by the calling participant
- No session state — VS Code owns the conversation history

### CodexAppServer Pattern (Stateful Agent)

```
VS Code Chat UI
    ↓
??? (the question this document answers)
    ↓
CodexAppServer (stateful)
    thread/start → creates persistent thread
    turn/start  → sends one message, server holds history
    approval requests ← server asks user to approve shell exec / file writes
    notifications    ← server pushes live status (running tool X...)
```

CodexAppServer's model conflicts with `LanguageModelChatProvider` because:
- It requires a persistent per-session thread — the LM Provider is stateless per call
- It generates approval requests mid-turn — the LM Provider has no approval mechanism
- It pushes live status notifications — the LM Provider only returns response parts
- It executes tools itself — the LM Provider expects the consumer to execute tools

---

## Part 1 — Language Model Provider Pattern

## 2. What the Interface Actually Provides

Source: `src/vscode-dts/vscode.proposed.chatProvider.d.ts`

The `LanguageModelChatProvider` interface exposes exactly **3 methods and 1 optional event**:

```typescript
// src/vscode-dts/vscode.proposed.chatProvider.d.ts:131
export interface LanguageModelChatProvider<T extends LanguageModelChatInformation> {

    provideLanguageModelChatInformation(
        options: PrepareLanguageModelChatModelOptions,
        token: CancellationToken
    ): ProviderResult<T[]>;

    provideLanguageModelChatResponse(
        model: T,
        messages: readonly LanguageModelChatRequestMessage[],
        options: ProvideLanguageModelChatResponseOptions,  // ← only: requestInitiator, modelConfiguration
        progress: Progress<LanguageModelResponsePart2>,
        token: CancellationToken
    ): Thenable<void>;

    provideTokenCount?(
        model: T,
        text: string | LanguageModelChatRequestMessage,
        token: CancellationToken
    ): Thenable<number>;

    onDidChangeLanguageModelChatInformation?: Event<void>;
}
```

The `ProvideLanguageModelChatResponseOptions` contains only:
- `requestInitiator: string` — which extension is calling
- `modelConfiguration?: { [key: string]: any }` — per-model user settings

**Critically absent**: no session ID, no session resource URI, no working directory, no tool invocation token, no approval callback.

The `progress` callback accepts only `LanguageModelResponsePart2`:

```typescript
// src/vscode-dts/vscode.proposed.chatProvider.d.ts:107
export type LanguageModelResponsePart2 =
    | LanguageModelTextPart       // plain text chunk
    | LanguageModelDataPart       // token usage metadata
    | LanguageModelThinkingPart;  // reasoning/thinking content

// NOTE: LanguageModelToolCallPart is the *base* LanguageModelResponsePart
// but even tool calls only declare intent — the consumer executes them
```

There is **no** `ChatResponseProgressPart`, no `ChatResponseAnchorPart`, no `ChatResponseCommandButtonPart` — those belong exclusively to `ChatResponseStream` which is the participant API.

---

## 3. Gap Analysis: LM Provider vs CodexAppServer Requirements

### ❌ Gap 1 — No Session Identity (Unresolvable)

**Problem:** `provideLanguageModelChatResponse()` receives `messages[]` and `options` — neither contains a stable session identifier. The function is called fresh on every request with no context linking it to a previous call.

CodexAppServer requires a persistent `thread/start` per conversation and subsequent `turn/start` calls referencing `threadId`. You cannot map "messages array → threadId" without a stable key.

**What the original document proposed:**
```typescript
// ❌ This does not work
const conversationId = generateId();  // ← generates NEW id on every call
this.threadsByConversationId.set(conversationId, thread);
```

A new `conversationId` is generated on every `provideLanguageModelChatResponse()` call. There is no way to detect that call #2 is a continuation of call #1's conversation using only the stable public API.

**Why it cannot be resolved:** The `messages[]` parameter does contain history (all previous messages), so one could in theory hash the first user message as a session key. But this is fragile: two independent conversations with the same opening message would collide, and VS Code can re-call `provideLanguageModelChatResponse` with modified history for retries and edits.

The `sessionResource` URI that would solve this is deliberately absent from the LM Provider interface. It is only available via the private proposed API (`chatParticipantPrivate`) which requires Microsoft internal allowlisting.

---

### ❌ Gap 2 — No Approval UI (Unresolvable)

**Problem:** CodexAppServer requests mid-turn approval for shell commands and file writes. These require a confirmation card in the chat UI. The LM Provider has no mechanism for this.

The original document proposed `approvalPolicy: "never"` as a resolution. This is not a resolution — it silently bypasses all tool approval, meaning CodexAppServer will execute shell commands and write files without any user confirmation in the VS Code UI. This is a security regression, not a feature.

**What happens in practice with `approvalPolicy: "never"`:**
- Codex executes `rm -rf` without asking
- Codex writes arbitrary file changes without showing a diff
- The VS Code user sees no approval card — only the final result

**Why it cannot be resolved via LM Provider:** The approval card is rendered by `ChatToolInvocationPart`, which is driven by a `ChatToolInvocation` object appended to the chat model via `this._chatService.appendProgress(request, toolInvocation)`. The LM Provider cannot call `appendProgress` — it only has `progress.report()` which emits `LanguageModelResponsePart2` (text/data/thinking). There is no `LanguageModelApprovalRequestPart`.

---

### ❌ Gap 3 — No Live Notification Mechanism (Unresolvable)

**Problem:** CodexAppServer streams rich in-progress notifications during a turn: "Running bash command...", "Writing file X...", "Searching the web...". These need to appear as live progress indicators in the chat response stream.

**LM Provider's `progress.report()` can only emit:**
- `LanguageModelTextPart` — plain text appended to the response
- `LanguageModelDataPart` — token usage (not displayed)
- `LanguageModelThinkingPart` — reasoning text in a collapsible block

There is no `LanguageModelProgressPart`, no spinner, no `LanguageModelToolRunningPart`. Emitting Codex's "Running shell..." as a `LanguageModelTextPart` would permanently inject it into the conversation as response text, not as a transient progress indicator.

**Source:** `ChatResponseStream` (participant API) has `stream.progress("...")` which shows a spinner that disappears when done. LM Provider has no equivalent.

---

### ❌ Gap 4 — Semantic Inversion of Tool Execution (Unresolvable)

**Problem:** The LM Provider tool model assumes the **consumer** (e.g., Copilot Chat) calls `lm.invokeTool()` to execute tools after the provider emits a `LanguageModelToolCallPart`. With CodexAppServer, the **server** executes tools internally — the `function_call` response item represents a tool that has already been dispatched to the CodexAppServer's internal executor.

If you emit a `LanguageModelToolCallPart` for a Codex `function_call`, Copilot Chat will try to execute it via `lm.invokeTool()` (running it in VS Code), while CodexAppServer has already independently executed it. The same tool executes twice.

The original document's "Option A: Wrap Unsupported Tools" compounds this: registering `codex_shell_execute` as a VS Code tool and emitting `LanguageModelToolCallPart` pointing to it means VS Code will call that tool and send back a result that Codex also already computed independently.

**Source:** `languageModelToolsService.ts:invokeTool()` — this executes the tool's `impl.invoke()` on the VS Code side. It is not an advisory callback; it runs the tool.

---

### ⚠️ Gap 5 — Thread Lifecycle Has No VS Code Hook (Partially Mitigable)

**Problem:** A CodexAppServer thread must be cleaned up when a VS Code chat session ends. The LM Provider interface has no session lifecycle events — no `onSessionCreated`, no `onSessionDisposed`. You cannot know when a conversation ends and the thread should be terminated.

**Partial mitigation:** The `CancellationToken` passed to `provideLanguageModelChatResponse` fires when the specific request is cancelled, not when the session ends. You could add a fallback timer to kill idle threads, but leaked threads accumulate until extension reload.

---

## 4. LM Provider Gap Summary

| Gap | CodexAppServer Requirement | LM Provider Capability | Resolvable? |
|---|---|---|---|
| Session identity | Stable `threadId` per conversation | None — no session ID in `options` | ❌ No |
| Approval UI | Confirmation card before shell exec | No approval mechanism | ❌ No |
| Live notifications | Progress spinner while tool runs | Text-only `progress.report()` | ❌ No |
| Tool execution model | Server executes tools itself | Consumer is expected to execute tools | ❌ No |
| Session lifecycle | Thread cleanup on session end | No session lifecycle events | ⚠️ Partial |
| Model picker | ✅ Models appear in dropdown | ✅ Works natively | ✅ Yes |
| Text/thinking streaming | ✅ Text responses | ✅ `LanguageModelTextPart` | ✅ Yes |

**Verdict: 4 of the 7 requirements are unresolvable. The LM Provider pattern is not suitable for CodexAppServer.**

---

## Part 2 — Chat Participant Pattern

## 5. What the Chat Participant API Provides

Source: `src/vscode-dts/vscode.d.ts:19779`

```typescript
// A participant handler receives the full request context
export type ChatRequestHandler = (
    request: ChatRequest,
    context: ChatContext,
    response: ChatResponseStream,   // ← full UI control
    token: CancellationToken
) => ProviderResult<ChatResult | void>;
```

### 5.1 Full UI Control via `ChatResponseStream`

Source: `src/vscode-dts/vscode.d.ts:19907`

```typescript
export interface ChatResponseStream {
    markdown(value: string | MarkdownString): this;        // formatted text
    progress(value: string | MarkdownString): this;        // spinner (transient)
    anchor(value: Uri | Location, title?: string): this;   // clickable file link
    button(command: Command): this;                        // action button
    filetree(value: ChatResponseFileTree[], baseUri: Uri): this;  // file diff view
    reference(value: Uri | Location, iconPath?: ...): this;       // file reference
    push(part: ChatResponsePart): this;                    // generic push
}
```

`stream.progress("Running bash command...")` renders a transient spinner in the chat that disappears when done — directly equivalent to what CodexAppServer's "running tool" notifications need.

### 5.2 Tool Approval via `lm.registerTool` + `lm.invokeTool`

Source: `vscode.d.ts:20774`, `languageModelToolsService.ts:485–668`

The public API provides a complete approval card mechanism via registered tools. The key insight for CodexAppServer is that `invoke()` does NOT have to actually execute anything — it only needs to return a `ToolResult` after the user approves. The actual execution stays in CodexAppServer.

```typescript
// 1. Register a dummy approval tool at extension activation
vscode.lm.registerTool('codex_bash', {
    prepareInvocation(options) {
        // This populates the confirmation card content
        return {
            invocationMessage: `Running: ${options.input.command}`,
            confirmationMessages: {
                title: 'Allow shell command?',
                message: new vscode.MarkdownString(
                    `\`\`\`shell\n${options.input.command}\n\`\`\``
                ),
            },
        };
    },
    invoke(options, token) {
        // Called AFTER user clicks Continue.
        // Real execution is in CodexAppServer — we return a placeholder.
        return { content: [new vscode.LanguageModelTextPart('approved')] };
    },
});
```

In the participant handler, when CodexAppServer sends an approval request:

```typescript
// codexProcess emits: { type: 'approval_request', command: 'ls -la', callId: 'c1' }
try {
    // BLOCKS here — card is shown, stream stays open for other events
    await vscode.lm.invokeTool('codex_bash', {
        input: { command: event.command },
        toolInvocationToken: request.toolInvocationToken,  // ← routes card to correct session
    }, token);
    codexProcess.respond({ callId: event.callId, decision: 'approved' });
} catch {
    // CancellationError = user clicked Cancel
    codexProcess.respond({ callId: event.callId, decision: 'denied' });
}
// CodexAppServer receives respond() and executes the tool itself
```

`languageModelToolsService.ts:485` confirms the flow: `invokeTool()` with `dto.context.sessionResource` set → appends `ChatToolInvocation` to the correct chat request → shows card → `await`s confirmation → calls `invoke()` → resolves promise. The participant is suspended during the entire await; stream events from CodexAppServer continue to arrive and are pushed to the stream via the event listener.

### 5.3 Stream Stays Open During Awaits

Source: `extHostChatAgents2.ts:92–112`

The `ChatResponseStream` uses a microtask-batched send queue. The handler's `async` function can push to the stream at any point — including from event listeners on the CodexAppServer subprocess — while `await`-ing tool approval:

```typescript
async handler(request, context, stream, token) {
    codexProcess.on('status', msg => stream.progress(msg));  // always fires
    await vscode.lm.invokeTool('bash', {
        toolInvocationToken: request.toolInvocationToken,
        input: { command: 'ls -la' }
    });
    // codex status events continue streaming to UI ↑ even during this await
}
```

---

## 6. Bridging CodexAppServer to Chat Participant

The participant handler becomes the bridge between VS Code's chat model and CodexAppServer's approval protocol. The work mirrors what `agentHostSessionHandler.ts` implements internally.

### 6.1 Required Bridge Components

```
Chat Participant Handler
    ↓
CodexBridge (new)
├── CodexProcessManager  — spawn/reuse CodexAppServer subprocess per session
├── TurnOrchestrator     — forward user message, iterate response stream
├── ApprovalBridge       — intercept approval requests, show VS Code card, reply to Codex
└── NotificationRelay    — relay CodexAppServer status events → stream.progress()
```

### 6.2 Approval Bridge Design

The approval bridge uses `lm.registerTool()` with a "dummy" `invoke()` — the tool's sole purpose is to surface the VS Code confirmation card and block until the user decides. CodexAppServer executes the actual tool; VS Code only gatekeeps it.

Register one tool per CodexAppServer tool type at activation:

```typescript
// extension.ts — at activation time, register once
const pendingApprovals = new Map<string, (decision: 'approved' | 'denied') => void>();

vscode.lm.registerTool('codex_bash', {
    prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<{ command: string; callId: string }>) {
        return {
            invocationMessage: new vscode.MarkdownString(`Running: \`${options.input.command}\``),
            confirmationMessages: {
                title: 'Allow Codex to run a shell command?',
                message: new vscode.MarkdownString(
                    `**Command**\n\`\`\`shell\n${options.input.command}\n\`\`\``
                ),
            },
        };
    },
    invoke(options, _token) {
        // User clicked Continue. Signal the waiting bridge.
        pendingApprovals.get(options.input.callId)?.('approved');
        pendingApprovals.delete(options.input.callId);
        return { content: [new vscode.LanguageModelTextPart('approved')] };
    },
});
```

In the participant handler:

```typescript
codexProcess.on('approval_request', async (event) => {
    // Set up a promise that resolves when invoke() is called
    const approvalPromise = new Promise<'approved' | 'denied'>(resolve => {
        pendingApprovals.set(event.callId, resolve);
    });

    try {
        // Suspends handler; shows card in correct session; calls invoke() on Allow
        await vscode.lm.invokeTool('codex_bash', {
            input: { command: event.command, callId: event.callId },
            toolInvocationToken: request.toolInvocationToken,
        }, token);
        codexProcess.respond({ callId: event.callId, decision: 'approved' });
    } catch {
        // CancellationError when user clicks Cancel
        pendingApprovals.delete(event.callId);
        codexProcess.respond({ callId: event.callId, decision: 'denied' });
    }
});
```

**Comparison with agent-host:** `agentHostSessionHandler._awaitToolConfirmation()` (lines 1363–1407) does the same thing but with direct access to `IChatToolInvocation.awaitConfirmation()` — no dummy tool needed. The result is the same: a blocking card, user click, decision sent back to CLI. The public API approach requires more scaffolding but produces functionally equivalent behavior.

**Limitation of the public approach:** The confirmation card shows `title` and `message` (markdown) but NOT the terminal preview or file diff view that agent-host shows. Those require `toolSpecificData: { kind: 'terminal' }` or `{ kind: 'modifiedFilesConfirmation' }` — internal types not in the public API. The card will be simpler but still blocks execution on user approval.

### 6.3 Session Identity — Marrying VS Code History to a CodexAppServer Thread

This is the most important mechanism to understand. The public stable `ChatRequest` has no session ID:

```typescript
// vscode.d.ts — stable public API
interface ChatRequest {
    readonly prompt: string;
    readonly command?: string;
    readonly references: readonly ChatPromptReference[];
    readonly toolInvocationToken: ChatParticipantToolToken;  // opaque
    readonly model: LanguageModelChat;
    // ← NO sessionId, NO sessionResource
}
```

However, VS Code explicitly documents the intended pattern at `vscode.d.ts:20800`:

> *If a chat participant wants to preserve tool results for requests across multiple turns, it can store tool results in the `ChatResult.metadata` returned from the handler and retrieve them on the next turn from `ChatResponseTurn.result`.*

**`ChatResult.metadata` IS the official public API for cross-turn session state.** `ChatResponseTurn.result` (available in every subsequent `context.history`) carries the `metadata` the previous turn returned.

#### How it works concretely

The participant handler's return type is `Promise<ChatResult>`. `ChatResult` has a `metadata` field:

```typescript
// vscode.d.ts:19693
interface ChatResult {
    errorDetails?: ChatErrorDetails;
    readonly metadata?: { readonly [key: string]: any };  // JSON-serializable, survives turns
}
```

Each turn gets `context: ChatContext` with:

```typescript
interface ChatContext {
    readonly history: ReadonlyArray<ChatRequestTurn | ChatResponseTurn>;
}
// ChatResponseTurn.result contains the metadata from the previous handler return
class ChatResponseTurn {
    readonly result: ChatResult;  // ← metadata is here
    readonly response: ReadonlyArray<...>;
    readonly participant: string;
}
```

#### The thread mapping pattern

```typescript
// flowParticipant.ts pattern — each turn is a fresh handleRequest() call
async handleRequest(
    request: vscode.ChatRequest,
    context: vscode.ChatContext,          // ← contains all previous turns
    stream: vscode.ChatResponseStream,
    token: vscode.CancellationToken
): Promise<vscode.ChatResult> {

    // --- Step 1: Find existing CodexAppServer thread from history ---
    let threadId: string | undefined;
    for (let i = context.history.length - 1; i >= 0; i--) {
        const turn = context.history[i];
        if (turn instanceof vscode.ChatResponseTurn
                && turn.result?.metadata?.codexThreadId) {
            threadId = turn.result.metadata.codexThreadId as string;
            break;  // most recent response that stored a threadId
        }
    }

    // --- Step 2: Create new thread if none found ---
    if (!threadId) {
        const thread = await codexClient.startThread({
            cwd: workspaceFolder.uri.fsPath,
            model: request.model.id,
            approvalPolicy: 'on-request',
        });
        threadId = thread.id;
        stream.progress('Starting Codex session...');
    }

    // --- Step 3: Send the user's message to the existing thread ---
    const turn = codexClient.startTurn(threadId, request.prompt);

    // --- Step 4: Relay events from Codex → VS Code stream ---
    for await (const event of turn.events()) {
        if (event.type === 'text') {
            stream.markdown(event.content);
        } else if (event.type === 'tool_running') {
            stream.progress(`Running ${event.toolName}...`);
        } else if (event.type === 'approval_request') {
            // approval bridge (see 6.2)
        }
    }

    // --- Step 5: Return threadId in metadata — survives to next turn ---
    return { metadata: { codexThreadId: threadId } };
}
```

#### Why this works reliably

- VS Code serializes `ChatResult.metadata` to JSON and re-attaches it to `ChatResponseTurn.result` in the next call's `context.history`
- The `threadId` is the CodexAppServer's own ID (e.g., `"thread-abc123"`) — a stable string
- On turn #2, scanning `history` for the last `ChatResponseTurn` with `metadata.codexThreadId` finds the turn from turn #1
- No hashing, no WeakMap, no object identity games — just JSON round-trip through VS Code's history model
- Works even after VS Code is restarted IF the CodexAppServer session is still alive (and the history is restored from disk)

#### Comparison with agent-host

Agent-host takes a different path: `agentHostSessionHandler._resolveSessionUri(sessionResource)` derives `backendSession = AgentSession.uri(provider, rawId)` from the VS Code chat session URI, which stays constant for a given chat session. The `rawId` maps to `ICodexSession.sessionId` in `CodexAgent._sessions`. This bypasses history entirely — the session identity is wired at the VS Code core level.

The `ChatResult.metadata` approach achieves the same end result (stable threadId per conversation) through a different mechanism: the metadata is explicitly carried forward in the public history API rather than inferred from a stable URI.

#### Limitation

If the CodexAppServer process is killed or crashes between turns, `threadId` in history still points to a dead thread. You need to detect this (`thread/resume` response indicates dead thread) and create a new one, then update `metadata` with the new `threadId` in the current turn's return value.

---

## 7. Cross-check Against `flowParticipant.ts`

The `feima-copilot-ai-flow` extension provides a live reference implementation. Checked against the analysis:

| Analysis Claim | `flowParticipant.ts` Evidence |
|---|---|
| `stream.progress()` works as transient spinner | Used 7+ times: `stream.progress('Searching flows...')`, `stream.progress('Loading flow gallery...')`, etc. ✅ |
| `stream.markdown()` for rich text | Used throughout, including multi-line markdown tables ✅ |
| `stream.button()` for action buttons | `stream.button({ command: 'vscode.open', arguments: [dest], title: 'Open Flow File' })` ✅ |
| `request.command` for slash command routing | `switch (request.command) { case 'search': ... case 'install': ... }` ✅ |
| Stream stays open for async work | Handler is fully async with multiple `await` calls while stream writes continue ✅ |
| `ChatResult` can carry metadata | Handler returns `{}` — shows `metadata` is optional; adding `{ metadata: { codexThreadId } }` follows same pattern ✅ |
| `context.history` available | `ChatContext` received, passed to `flowDiscoveryService.findFlowFile(request, context, ...)` ✅ |
| No `request.sessionResource` in stable API | `flowParticipant.ts` never reads it — confirms it is absent from stable `ChatRequest` ✅ |
| `vscode.lm.selectChatModels()` + `model.sendRequest()` for LM calls | `_generateFlowYaml()` and `_enhanceFlowYaml()` use exactly this pattern ✅ |

**What `flowParticipant.ts` does NOT demonstrate** (because it's stateless by design):
- `context.history` scanning for cross-turn state recovery
- `lm.invokeTool()` with `toolInvocationToken` for approval cards
- `lm.registerTool()` for hosting a tool that bridges external process approvals

These are only needed for the stateful CodexAppServer pattern.

---

## 8. Chat Participant Gap Analysis

| Gap | CodexAppServer Requirement | Chat Participant Capability | Resolvable? |
|---|---|---|---|
| Session identity | Stable thread key per conversation | `ChatResult.metadata` → `ChatResponseTurn.result.metadata` (official pattern, `vscode.d.ts:20800`) | ✅ Public API |
| Approval UI — card | Show blocking confirmation card | `lm.registerTool(confirmationMessages)` + `lm.invokeTool(toolInvocationToken)` | ✅ Public API |
| Approval UI — routing | Send approval result back to Codex | Custom: dummy `invoke()` signals bridge → `codexProcess.respond()` | ✅ Public API (with bridge) |
| Live notifications | Progress spinner per tool | `stream.progress()` — direct equivalent | ✅ Yes |
| Approval card — terminal preview | Show shell command before executing | `confirmationMessages.message` as markdown — no live terminal widget | ⚠️ Degraded (markdown only) |
| Approval card — file diff | Show file changes before applying | No `toolSpecificData` diff view in public API | ❌ Not possible publicly |
| Model picker | Appear in model dropdown | ❌ Not available — user must tag `@codex` | ❌ No |
| Text/thinking streaming | Rich markdown output | `stream.markdown()`, `stream.anchor()`, `stream.button()` | ✅ Yes |
| Concurrent stream writes | Push while awaiting approval | Stream stays open during `await lm.invokeTool()` | ✅ Yes |
| Thread lifecycle | Clean up thread on session end | No `onSessionDisposed` — best effort via `token.onCancellationRequested` | ⚠️ Best-effort |

---

## 9. Part 1 vs Part 2 — Comparison

| Dimension | LM Provider | Chat Participant |
|---|---|---|
| **Entry point for user** | Model picker dropdown | Must type `@codex` |
| **Session identity** | ❌ No session ID in options | ✅ `ChatResult.metadata` (official public API) |
| **Approval UI — card** | ❌ No mechanism | ✅ `lm.registerTool` + `lm.invokeTool` (public API) |
| **Approval UI — terminal preview** | ❌ Impossible | ⚠️ Markdown-only fallback (no live terminal widget) |
| **Approval UI — file diff** | ❌ Impossible | ❌ Not available in public API |
| **Live notifications (spinner)** | ❌ Text only, no transient progress | ✅ `stream.progress()` |
| **Tool execution model** | ❌ Consumer executes — semantic inversion | ✅ Participant controls; Codex executes after approval |
| **Approval result feedback to CLI** | ❌ No channel back to Codex | ✅ `codexProcess.respond()` after `invokeTool()` resolves |
| **Thread lifecycle hooks** | ❌ None | ⚠️ Best-effort via cancellation token |
| **Effort to implement** | ❌ N/A — fundamentally broken | ~4–6 weeks |
| **Public API only?** | ✅ But broken for this use case | ✅ Core functionality achievable with public API |

### Summary

**LM Provider** collapses on four non-negotiable architectural mismatches. None of the four gaps are workaroundable without changing the design goal.

**Chat Participant** is feasible using only the public stable API. The session mapping problem is solved by `ChatResult.metadata` (the officially documented mechanism). The approval card is solved by `lm.registerTool` + `lm.invokeTool`. The remaining gap is cosmetic: the approval card cannot show a live terminal preview or file diff widget — only markdown text. This is a UX degradation relative to the built-in Codex/Claude agents, not a functional blocker.

**The designed solution is the Agent Host pattern**, used by the official Codex, Claude, and Copilot CLI integrations. It provides richer approval cards (terminal preview, file diff), session URIs wired at core level, and direct main-thread observable notifications. Access requires being listed in `product.json#agentSdks`.

---

## 10. Implementation Paths Forward

### Path A — Chat Participant, Public API (Recommended starting point)
- Thread mapping: `ChatResult.metadata.codexThreadId` → scan `context.history` each turn
- Approval: `lm.registerTool('codex_bash', { prepareInvocation, invoke })` + `lm.invokeTool(toolInvocationToken)`
- Notifications: `stream.progress()` for live status, `stream.markdown()` for output
- Approval card: markdown text description only (no terminal widget)
- **Trade-off:** User must type `@codex`; approval card is basic; no file diff view
- **Effort:** 4–5 weeks

### Path B — Chat Participant, Private Proposed API (Optional upgrade)
- Same as Path A, additionally:
- Use `request.sessionResource` (from `chatParticipantPrivate`) instead of `ChatResult.metadata` for thread mapping — more robust on crash recovery
- Requires allowlisting in `product.json#extensionEnabledApiProposals`
- **Trade-off:** Requires Microsoft approval
- **Effort:** +1 week over Path A

### Path C — Agent Host Registration
- Full infrastructure: session URIs at core level, terminal preview cards, file diff confirmation, direct main-thread observables
- Requires being listed in `product.json#agentSdks`
- **Trade-off:** Requires Microsoft partnership
- **Effort:** 3–4 weeks (most infrastructure already exists in VS Code core)
