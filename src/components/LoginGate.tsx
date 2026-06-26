import React, { useEffect, useState } from "react";
import { Box, Text } from "ink";
import { checkLoginStatus, runDeviceAuth } from "../legacy/login.js";

type LoginState =
  | { phase: "checking" }
  | { phase: "logged_in_flash"; label: string }
  | { phase: "logged_in" }
  | { phase: "prompting"; lines: string[] }
  | { phase: "error"; message: string };

interface Props {
  children: React.ReactNode;
}

/**
 * Wraps the main app. Shows a device-auth login flow if the user is not
 * currently logged in via `codex login --device-auth`.
 */
export function LoginGate({ children }: Props) {
  const [state, setState] = useState<LoginState>({ phase: "checking" });

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const loggedIn = await checkLoginStatus();
      if (cancelled) return;

      if (loggedIn) {
        // Read auth mode from ~/.codex/auth.json for the label
        let label = "authenticated";
        try {
          const { readFile } = await import("fs/promises");
          const { homedir } = await import("os");
          const raw = await readFile(`${homedir()}/.codex/auth.json`, "utf8");
          const auth = JSON.parse(raw) as { auth_mode?: string };
          if (auth.auth_mode) label = auth.auth_mode;
        } catch { /* ignore */ }

        setState({ phase: "logged_in_flash", label });
        // Show confirmation briefly, then transition to the app
        await new Promise((r) => setTimeout(r, 800));
        if (!cancelled) setState({ phase: "logged_in" });
        return;
      }

      // Start device auth flow
      setState({ phase: "prompting", lines: [] });

      try {
        for await (const line of runDeviceAuth()) {
          if (cancelled) return;
          setState((prev) =>
            prev.phase === "prompting"
              ? { phase: "prompting", lines: [...prev.lines, line] }
              : prev
          );
        }

        if (cancelled) return;

        // After the process exits, re-check login status
        const success = await checkLoginStatus();
        if (cancelled) return;

        if (success) {
          setState({ phase: "logged_in_flash", label: "authenticated via device" });
          await new Promise((r) => setTimeout(r, 800));
          if (!cancelled) setState({ phase: "logged_in" });
        } else {
          setState({ phase: "error", message: "Login did not complete. Run `codex login --device-auth` manually and restart." });
        }
      } catch (err) {
        if (!cancelled) {
          setState({
            phase: "error",
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    void init();
    return () => { cancelled = true; };
  }, []);

  if (state.phase === "logged_in") {
    return <>{children}</>;
  }

  return (
    <Box flexDirection="column" padding={2} gap={1}>
      <Box>
        <Text bold color="cyan">◆ Codex TUI</Text>
        <Text dimColor> — authentication</Text>
      </Box>

      {state.phase === "checking" && (
        <Text dimColor>Checking login status…</Text>
      )}

      {state.phase === "logged_in_flash" && (
        <Text color="green">✔ Logged in ({state.label})</Text>
      )}

      {state.phase === "prompting" && (
        <Box flexDirection="column" gap={1}>
          <Text>Not logged in. Starting device authentication…</Text>
          <Box flexDirection="column">
            {state.lines.map((line, i) => (
              <Text key={i} color={isUrlLine(line) ? "cyan" : undefined} bold={isUrlLine(line)}>
                {line}
              </Text>
            ))}
          </Box>
          {state.lines.length === 0 && <Text dimColor>Waiting for device auth URL…</Text>}
        </Box>
      )}

      {state.phase === "error" && (
        <Box flexDirection="column" gap={1}>
          <Text color="red">⚠ Authentication failed</Text>
          <Text dimColor>{state.message}</Text>
        </Box>
      )}
    </Box>
  );
}

/** Highlight lines that look like URLs (the device auth login URL). */
function isUrlLine(line: string): boolean {
  return /https?:\/\//.test(line);
}
