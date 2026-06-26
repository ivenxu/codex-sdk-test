import React from "react";
import { Box, Text, useStdout } from "ink";
import type { Message } from "../types.js";

interface Props {
  messages: Message[];
}

// Approximate number of lines one message bubble occupies on average.
// Used to estimate how many messages fit in the terminal.
const AVG_LINES_PER_MSG = 4;

export function MessageList({ messages }: Props) {
  const { stdout } = useStdout();
  const terminalHeight = stdout?.rows ?? 24;
  // Reserve rows for: header(2), input(3), status(1), tool-badges(variable, budget 4)
  const availableRows = Math.max(4, terminalHeight - 10);
  const maxVisible = Math.max(2, Math.floor(availableRows / AVG_LINES_PER_MSG));

  if (messages.length === 0) {
    return (
      <Box flexDirection="column" paddingBottom={1}>
        <Text dimColor>
          Chat with the Codex agent. The agent can read, create, and edit files.
        </Text>
        <Text dimColor>Press Ctrl+C to exit · Ctrl+L to clear history.</Text>
      </Box>
    );
  }

  // Show only the most recent messages so the latest is always visible
  const visible = messages.slice(-maxVisible);
  const hidden = messages.length - visible.length;

  return (
    <Box flexDirection="column" gap={1}>
      {hidden > 0 && (
        <Text dimColor>↑ {hidden} earlier message{hidden !== 1 ? "s" : ""} hidden (Ctrl+L to clear)</Text>
      )}
      {visible.map((msg) => (
        <MessageBubble key={msg.id} message={msg} />
      ))}
    </Box>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === "user";

  return (
    <Box flexDirection="column">
      <Box>
        <Text bold color={isUser ? "cyan" : "green"}>
          {isUser ? "you" : "codex"}
        </Text>
        {message.streaming && (
          <Text color="yellow"> ●</Text>
        )}
      </Box>
      <Box paddingLeft={2}>
        <Text wrap="wrap">
          {message.text || (message.streaming ? "…" : "")}
        </Text>
      </Box>
    </Box>
  );
}
