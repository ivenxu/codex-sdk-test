# Testing Plan

This project is a terminal UI for Codex, so the test strategy should cover both
pure logic and interactive flows. The main risks are not visual polish, but
state transitions, process orchestration, and regressions in the JSON-RPC bridge
to the Codex app-server.

## Goals

1. Catch crashes and broken startup paths before manual smoke testing.
2. Verify that auth, model selection, and message streaming behave correctly.
3. Protect the JSON-RPC bridge between the TUI and the Codex app-server.
4. Keep tests fast enough to run on every PR.

## Current State

- The app now boots in app-server mode by default through `src/index.tsx`,
  which renders `LoginGate` around `src/AppServerApp.tsx`.
- The legacy SDK implementation still exists in `src/App.tsx` and
  `src/legacy/`, but it is no longer the primary execution path.
- The codebase already has the main surfaces this plan targets:
  - UI components in `src/components/`
  - App-server integration in `src/appServer/`
  - Login and model cache helpers in `src/legacy/`
- The project currently has TypeScript build scripts, but no automated test
  runner or test files, and no dedicated `npm test` script yet.
- `src/index.tsx` exits early when stdin is not a TTY, so non-interactive
  startup is already handled at the entrypoint.

## Recommended Test Stack

Start small and add coverage where it has the most value:

1. `Vitest` for unit and integration tests.
2. `@testing-library/react` or `ink-testing-library` for Ink component rendering
   and key handling.
3. `Mocked child_process` / fake app-server fixtures for process-level tests.
4. A small set of manual smoke tests for the real CLI.

If you want the lightest possible setup, begin with Vitest and mocked process
tests first. That gives the highest signal for the lowest maintenance cost.

## Test Layers

### 1. Unit Tests

Focus on pure helpers and local state transitions.

Cover:

- `src/legacy/models.ts`
  - returns models from `~/.codex/models_cache.json`
  - falls back cleanly when the cache is missing or malformed
  - parses the configured model from `~/.codex/config.toml`
- `src/legacy/login.ts`
  - resolves the platform binary path correctly
  - returns false when login status cannot be checked
  - streams device-auth output line by line
- `src/logger.ts`
  - logging helpers do not throw in non-interactive environments

Good unit-test assertions:

- invalid files return safe defaults
- path resolution is platform-correct
- parsing remains tolerant of partial or malformed input

### 2. Component Tests

Cover Ink components as stateful UI units, not snapshot-only output.

Primary targets:

- `src/components/InputBar.tsx`
  - trims input before submit
  - ignores empty submissions
  - clears on `Ctrl+L`
  - switches to loading state correctly
- `src/components/ModelSelector.tsx`
  - loads models asynchronously
  - preselects the current model
  - navigates with arrow keys and `j/k`
  - closes on `Esc`/`q`
  - selects the highlighted model on `Enter`
- `src/components/LoginGate.tsx`
  - shows checking state before auth resolves
  - transitions to the app when already logged in
  - renders device-auth prompts and errors
- `src/components/MessageList.tsx`
  - shows empty-state guidance when there are no messages
  - truncates older messages when the terminal is small
  - marks streaming assistant messages correctly
- `src/components/StatusBar.tsx`
  - renders cwd, model, and usage consistently
- `src/components/ApprovalModal.tsx`
  - displays the right approval action details
  - exposes approve / deny / abort affordances

### 3. Integration Tests

These are the highest-value tests for this project.

Targets:

- `src/appServer/client.ts`
- `src/appServer/thread.ts`
- `src/hooks/useAppServerThread.ts`
- `src/AppServerApp.tsx`

Scenarios to cover:

1. App-server request/response lifecycle.
2. Notification forwarding from low-level client to high-level thread.
3. Agent message streaming from `item/started` and `item/agentMessage/delta`.
4. Turn completion updates usage counters and clears loading state.
5. Turn failure surfaces an error and re-enables input.
6. Approval requests set pending approval and respond correctly.
7. `clearHistory()` resets visible state without destroying the thread.
8. Switching models clears history and updates the active model.

Recommended approach:

- Mock the spawned app-server process in a deterministic test harness.
- Feed JSON-RPC lines into stdout and stderr.
- Assert emitted events, state transitions, and pending request cleanup.

### 4. CLI Smoke Tests

These should validate the real executable end to end, but stay small.

Run manually or in a lightweight scripted job:

- `codex-tui` exits cleanly when no TTY is available.
- Startup shows the login gate when the user is not authenticated.
- Startup enters the app when authentication already exists.
- Pressing `m` opens the model selector.
- `Ctrl+C` exits cleanly.
- `Ctrl+L` clears the conversation.

If automated later, these are good candidates for a pseudo-terminal test
runner, but they should come after the unit and integration layers.

## Priority Order

Implement tests in this order:

1. `legacy/models.ts` and `legacy/login.ts`
2. `appServer/client.ts` and `appServer/thread.ts`
3. `useAppServerThread.ts`
4. `InputBar`, `ModelSelector`, and `LoginGate`
5. `AppServerApp.tsx`
6. CLI smoke tests

This order gives the best risk reduction early, because it covers process
startup, auth, and the JSON-RPC bridge before polishing the UI coverage.

## Core Scenarios

The test suite should explicitly protect these behaviors:

- Login flow succeeds, fails, and is canceled.
- Model selection updates the active model and clears message history.
- A submitted message starts a turn and appends a user message immediately.
- Assistant streaming updates text incrementally instead of waiting for the end.
- Tool / approval events surface in the UI without blocking unrelated input.
- Errors do not leave the input permanently disabled.
- `Ctrl+L` resets visible conversation state.
- Non-TTY execution fails fast with a clear message.

## Mocking Strategy

Use narrow, stable mocks for external dependencies:

- Mock `child_process.spawn` for `login.ts` and the app-server client.
- Mock filesystem reads for `.codex/config.toml` and `.codex/models_cache.json`.
- Mock `process.stdin.isTTY` and terminal dimensions for Ink component tests.
- Keep a small set of fixture JSON-RPC messages for app-server event replay.

Prefer integration-style tests over broad shallow mocks when possible. The
important contract is the event flow, not the exact implementation details.

## CI Gates

Minimum CI checks:

1. `npm run build`
2. Unit and integration test suite
3. Optional smoke test job for the CLI entrypoint

Suggested quality gate:

- New features should add at least one regression test for the affected
  integration point.
- Any fix in `appServer/` should add a message-flow test.
- Any fix in `components/` should add a render or input-behavior test.

## Done Criteria

The testing plan is in good shape when:

- Core helpers and process wrappers are covered by automated tests.
- The app-server bridge is exercised with realistic JSON-RPC fixtures.
- UI interactions have targeted tests for the keybindings and overlays.
- CI catches build breaks and at least the top-priority regressions.

## Suggested First Milestone

If we want a practical starting point, the first pass should add:

1. Vitest configuration.
2. Tests for `legacy/models.ts`.
3. Tests for `legacy/login.ts`.
4. Tests for `appServer/client.ts`.
5. One component test for `InputBar`.

That gives immediate coverage for the most failure-prone paths without turning
the project into a heavy test harness.
