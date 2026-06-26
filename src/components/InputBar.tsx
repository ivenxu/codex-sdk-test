import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import { TextInput } from "@inkjs/ui";

interface Props {
  isLoading: boolean;
  onSubmit: (value: string) => void;
  onClear: () => void;
}

export function InputBar({ isLoading, onSubmit, onClear }: Props) {
  // `inputKey` is incremented after each submission to force-remount the
  // uncontrolled TextInput, which clears its internal value.
  const [inputKey, setInputKey] = useState(0);

  useInput((_input, key) => {
    if (key.ctrl && _input === "l") {
      onClear();
      setInputKey((k) => k + 1);
    }
  }, { isActive: process.stdin.isTTY === true });

  const handleSubmit = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed || isLoading) return;
    setInputKey((k) => k + 1);
    onSubmit(trimmed);
  };

  if (isLoading) {
    return (
      <Box borderStyle="round" borderColor="yellow" paddingX={1}>
        <Text color="yellow">⋯ thinking…</Text>
      </Box>
    );
  }

  return (
    <Box borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text color="cyan">❯ </Text>
      <TextInput
        key={inputKey}
        placeholder="Ask anything…"
        onSubmit={handleSubmit}
      />
    </Box>
  );
}
