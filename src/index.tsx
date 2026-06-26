#!/usr/bin/env node
import React from "react";
import { render } from "ink";
// Import new app-server implementation
import { AppServerApp } from "./AppServerApp.js";
// Legacy SDK-based implementation available as:
// import { App } from "./App.js";
import { LoginGate } from "./components/LoginGate.js";

if (!process.stdin.isTTY) {
  console.error("codex-tui requires an interactive terminal (TTY).");
  process.exit(1);
}

render(
  <LoginGate>
    <AppServerApp />
  </LoginGate>
);
