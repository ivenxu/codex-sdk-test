import React, { useEffect, useState } from "react";
import { Box, Text, useInput } from "ink";
import type { Model } from "../legacy/models.js";
import { getAvailableModels } from "../legacy/models.js";

interface Props {
  currentModel: string;
  onSelectModel: (slug: string) => void;
  onClose: () => void;
}

/**
 * Modal overlay that shows available models and allows selection.
 * Triggered by pressing 'm' in the main app.
 */
export function ModelSelector({ currentModel, onSelectModel, onClose }: Props) {
  const [models, setModels] = useState<Model[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const available = await getAvailableModels();
      if (cancelled) return;

      setModels(available);
      // Pre-select the current model if it's in the list
      const currentIdx = available.findIndex((m) => m.slug === currentModel);
      if (currentIdx !== -1) {
        setSelectedIndex(currentIdx);
      }
      setLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [currentModel]);

  useInput(
    (input, key) => {
      if (key.escape || input === "q") {
        onClose();
      } else if (key.upArrow || input === "k") {
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (key.downArrow || input === "j") {
        setSelectedIndex((i) => Math.min(models.length - 1, i + 1));
      } else if (key.return) {
        if (models[selectedIndex]) {
          onSelectModel(models[selectedIndex]!.slug);
        }
        onClose();
      }
    },
    { isActive: process.stdin.isTTY === true }
  );

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="cyan"
      padding={1}
      gap={1}
    >
      <Box>
        <Text bold color="cyan">
          Select Model
        </Text>
        <Text dimColor> (↑/↓ to navigate, Enter to select, Esc to close)</Text>
      </Box>

      {loading && <Text dimColor>Loading models…</Text>}

      {!loading && models.length === 0 && (
        <Text color="red">
          No models found. Ensure you're logged in and ~/.codex/models_cache.json exists.
        </Text>
      )}

      {!loading && models.length > 0 && (
        <Box flexDirection="column" gap={1}>
          {models.map((model, idx) => {
            const isSelected = idx === selectedIndex;
            const isCurrent = model.slug === currentModel;

            return (
              <Box key={model.slug}>
                <Text
                  color={isSelected ? "cyan" : undefined}
                  bold={isSelected}
                  dimColor={!isSelected}
                >
                  {isSelected ? "❯ " : "  "}
                  {model.display_name}
                  {isCurrent && " (current)"}
                </Text>
              </Box>
            );
          })}
        </Box>
      )}

      {!loading && models.length > 0 && (
        <Box marginTop={1}>
          <Text dimColor>
            {models[selectedIndex]?.description || ""}
          </Text>
        </Box>
      )}
    </Box>
  );
}
