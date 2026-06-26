import React from "react";
import { Box, Text } from "ink";
import { basename } from "path";
import type { UsageStats } from "../types.js";

interface Props {
  usage: UsageStats | null;
  cwd: string;
  model?: string;
}

export function StatusBar({ usage, cwd, model }: Props) {
  return (
    <Box justifyContent="space-between" paddingX={1}>
      <Text dimColor>
        codex-tui · {basename(cwd) || cwd}
        {model && ` · ${model}`}
      </Text>
      {usage && (
        <Text dimColor>
          in:{usage.inputTokens} cached:{usage.cachedInputTokens} out:{usage.outputTokens}
        </Text>
      )}
    </Box>
  );
}
