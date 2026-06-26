import React, { useEffect, useState } from "react";
import { Box, Text, useStdout, useInput } from "ink";
import { useCodexThread } from "./legacy/hooks/useCodexThread.js";
import { MessageList } from "./components/MessageList.js";
import { ToolCallBadges } from "./components/ToolCallBadge.js";
import { InputBar } from "./components/InputBar.js";
import { StatusBar } from "./components/StatusBar.js";
import { ModelSelector } from "./components/ModelSelector.js";
import { getCurrentModel } from "./legacy/models.js";

export function App() {
  const { stdout } = useStdout();
  const cwd = process.cwd();

  const [currentModel, setCurrentModel] = useState<string>("gpt-5.4-mini");
  const [showModelSelector, setShowModelSelector] = useState(false);

  // Load the current model on mount
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const model = await getCurrentModel();
      if (!cancelled) setCurrentModel(model);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const {
    messages,
    toolEvents,
    isLoading,
    usage,
    error,
    sendMessage,
    clearHistory,
  } = useCodexThread({ model: currentModel });

  const handleSubmit = (text: string) => {
    void sendMessage(text);
  };

  const handleSelectModel = (slug: string) => {
    setCurrentModel(slug);
    // Clear history when switching models to start fresh
    clearHistory();
  };

  // Global keybindings
  useInput(
    (input) => {
      if (input === "m" && !isLoading && !showModelSelector) {
        setShowModelSelector(true);
      }
    },
    { isActive: process.stdin.isTTY === true }
  );

  const terminalHeight = stdout?.rows ?? 24;

  if (showModelSelector) {
    return (
      <Box
        flexDirection="column"
        height={terminalHeight}
        paddingX={1}
        paddingY={1}
      >
        <ModelSelector
          currentModel={currentModel}
          onSelectModel={handleSelectModel}
          onClose={() => setShowModelSelector(false)}
        />
      </Box>
    );
  }

  return (
    <Box
      flexDirection="column"
      height={terminalHeight}
      paddingX={1}
      paddingY={1}
    >
      {/* Header */}
      <Box marginBottom={1}>
        <Text bold color="cyan">
          ◆ Codex TUI
        </Text>
        <Text dimColor> — agentic chat (Ctrl+C to exit, m for models)</Text>
      </Box>

      {/* Message area — MessageList handles its own truncation */}
      <Box flexDirection="column" flexGrow={1} overflow="hidden">
        <MessageList messages={messages} />
      </Box>

      {/* Tool call badges */}
      <ToolCallBadges toolEvents={toolEvents} />

      {/* Error line */}
      {error && (
        <Box marginBottom={1}>
          <Text color="red">⚠ {error}</Text>
        </Box>
      )}

      {/* Input */}
      <InputBar
        isLoading={isLoading}
        onSubmit={handleSubmit}
        onClear={clearHistory}
      />

      {/* Status bar */}
      <StatusBar usage={usage} cwd={cwd} model={currentModel} />
    </Box>
  );
}
