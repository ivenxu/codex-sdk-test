import React from "react";
import { Box, Text } from "ink";
import type { ToolEvent } from "../types.js";

interface Props {
  toolEvents: ToolEvent[];
}

const STATUS_ICON: Record<ToolEvent["status"], string> = {
  in_progress: "⋯",
  completed: "✔",
  failed: "✘",
};

const STATUS_COLOR: Record<ToolEvent["status"], string> = {
  in_progress: "yellow",
  completed: "green",
  failed: "red",
};

export function ToolCallBadges({ toolEvents }: Props) {
  if (toolEvents.length === 0) return null;

  return (
    <Box flexDirection="column" paddingLeft={2} paddingBottom={1}>
      {toolEvents.map((event) => (
        <Box key={event.id} gap={1}>
          <Text color={STATUS_COLOR[event.status]}>
            {STATUS_ICON[event.status]}
          </Text>
          <Text dimColor={event.status === "completed"}>
            {event.summary ?? event.label}
          </Text>
        </Box>
      ))}
    </Box>
  );
}
