import React from "react";
import { Box, Text } from "ink";
import type { ApprovalRequest } from "../hooks/useAppServerThread.js";

interface Props {
  approval: ApprovalRequest;
  onApprove: () => void;
  onDeny: () => void;
  onAbort: () => void;
}

export function ApprovalModal({ approval, onApprove, onDeny, onAbort }: Props) {
  return (
    <Box
      flexDirection="column"
      borderStyle="double"
      borderColor="yellow"
      paddingX={2}
      paddingY={1}
    >
      <Text bold color="yellow">
        ⚠️  Approval Required
      </Text>
      
      <Box marginTop={1}>
        <Text dimColor>Type: {approval.type}</Text>
      </Box>

      {approval.command && (
        <Box marginTop={1}>
          <Text>
            <Text bold>Command:</Text> {approval.command}
          </Text>
        </Box>
      )}

      {approval.cwd && (
        <Box>
          <Text dimColor>Working directory: {approval.cwd}</Text>
        </Box>
      )}

      {approval.reason && (
        <Box marginTop={1}>
          <Text italic>{approval.reason}</Text>
        </Box>
      )}

      <Box marginTop={1} gap={2}>
        <Text>
          <Text color="green" bold>[A]</Text>pprove
        </Text>
        <Text>
          <Text color="red" bold>[D]</Text>eny
        </Text>
        <Text>
          <Text color="gray" bold>[X]</Text> Abort turn
        </Text>
      </Box>
    </Box>
  );
}
