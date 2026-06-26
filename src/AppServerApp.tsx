import React, { useEffect, useState } from "react";
import { Box, Text, useStdout, useInput } from "ink";
import { useAppServerThread } from "./hooks/useAppServerThread.js";
import { MessageList } from "./components/MessageList.js";
import { InputBar } from "./components/InputBar.js";
import { StatusBar } from "./components/StatusBar.js";
import { ApprovalModal } from "./components/ApprovalModal.js";
import { ModelSelector } from "./components/ModelSelector.js";
import { getCurrentModel } from "./legacy/models.js";

export function AppServerApp() {
  const { stdout } = useStdout();
  const cwd = process.cwd();

  const [currentModel, setCurrentModel] = useState<string>("gpt-5.4-mini");
  const [showModelSelector, setShowModelSelector] = useState(false);

  // Load persisted model on mount
  useEffect(() => {
    getCurrentModel().then((model) => setCurrentModel(model));
  }, []);

  const { messages, isLoading, error, usage, pendingApproval, sendMessage, respondToApproval, clearHistory } =
    useAppServerThread({
      model: currentModel,
      cwd,
      approvalPolicy: "untrusted", // Prompt for all potentially risky operations
      sandbox: "workspace-write", // Use kebab-case
    });

  // Handle global keybindings
  useInput((input, key) => {
    if (!pendingApproval && !showModelSelector) {
      if (key.ctrl && input === "l") {
        clearHistory();
      } else if (input === "m") {
        setShowModelSelector(true);
      }
    }

    // Handle approval keybindings
    if (pendingApproval) {
      if (input.toLowerCase() === "a") {
        respondToApproval("approved");
      } else if (input.toLowerCase() === "d") {
        respondToApproval("denied");
      } else if (input.toLowerCase() === "x") {
        respondToApproval("abort");
      }
    }
  });

  const handleModelSelect = (slug: string) => {
    setCurrentModel(slug);
    setShowModelSelector(false);
    clearHistory(); // Clear history when switching models
  };

  if (!stdout) {
    return <Text>Error: Not running in a terminal</Text>;
  }

  const terminalHeight = stdout.rows || 24;

  return (
    <Box flexDirection="column" height={terminalHeight}>
      {/* Header */}
      <Box borderStyle="single" borderColor="blue" paddingX={1}>
        <Text bold color="cyan">
          Codex TUI (App-Server Mode)
        </Text>
        <Text dimColor> - Interactive Approvals Enabled</Text>
      </Box>

      {/* Messages */}
      <Box flexGrow={1} flexDirection="column">
        <MessageList messages={messages} />
      </Box>

      {/* Error display */}
      {error && (
        <Box borderStyle="single" borderColor="red" paddingX={1}>
          <Text color="red">Error: {error}</Text>
        </Box>
      )}

      {/* Approval modal (overlay) */}
      {pendingApproval && (
        <Box position="absolute" width="100%">
          <ApprovalModal
            approval={pendingApproval}
            onApprove={() => respondToApproval("approved")}
            onDeny={() => respondToApproval("denied")}
            onAbort={() => respondToApproval("abort")}
          />
        </Box>
      )}

      {/* Model selector (overlay) */}
      {showModelSelector && (
        <Box position="absolute" width="100%">
          <ModelSelector
            currentModel={currentModel}
            onSelectModel={handleModelSelect}
            onClose={() => setShowModelSelector(false)}
          />
        </Box>
      )}

      {/* Input bar */}
      <InputBar onSubmit={sendMessage} isLoading={isLoading || !!pendingApproval} onClear={clearHistory} />

      {/* Status bar */}
      <StatusBar model={currentModel} cwd={cwd} usage={usage} />
    </Box>
  );
}
