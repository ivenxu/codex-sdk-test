import { useState, useCallback, useRef } from "react";
import { Codex } from "@openai/codex-sdk";
import type { Message, ToolEvent, UsageStats } from "../../types.js";

let codexInstance: Codex | null = null;

function getCodex(): Codex {
  if (!codexInstance) {
    codexInstance = new Codex();
  }
  return codexInstance;
}

interface UseCodexThreadReturn {
  messages: Message[];
  toolEvents: ToolEvent[];
  isLoading: boolean;
  usage: UsageStats | null;
  error: string | null;
  sendMessage: (text: string) => Promise<void>;
  clearHistory: () => void;
}

interface UseCodexThreadOptions {
  model?: string;
}

export function useCodexThread(options: UseCodexThreadOptions = {}): UseCodexThreadReturn {
  const [messages, setMessages] = useState<Message[]>([]);
  const [toolEvents, setToolEvents] = useState<ToolEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [usage, setUsage] = useState<UsageStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const threadRef = useRef<ReturnType<Codex["startThread"]> | null>(null);
  const lastModelRef = useRef<string | undefined>(options.model);

  const clearHistory = useCallback(() => {
    setMessages([]);
    setToolEvents([]);
    setUsage(null);
    setError(null);
    threadRef.current = null;
  }, []);

  const sendMessage = useCallback(async (text: string) => {
    if (isLoading) return;

    const userMsg: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    setToolEvents([]);
    setIsLoading(true);
    setError(null);

    // Lazily create or reuse the thread
    // If the model changed, restart the thread
    if (!threadRef.current || lastModelRef.current !== options.model) {
      const codex = getCodex();
      threadRef.current = codex.startThread({
        model: options.model,
        skipGitRepoCheck: true,
      });
      lastModelRef.current = options.model;
    }

    // Local placeholder ID — used for the first agent message bubble in this turn
    const placeholderMsgId = `agent-placeholder-${Date.now()}`;

    // Insert a placeholder agent message that we'll stream/fill into
    setMessages((prev) => [
      ...prev,
      { id: placeholderMsgId, role: "agent", text: "", streaming: true },
    ]);

    // Whether the placeholder has been claimed (linked to a real SDK item ID)
    let placeholderClaimed = false;

    try {
      const { events } = await threadRef.current.runStreamed(text);

      for await (const event of events) {
        switch (event.type) {
          case "item.started": {
            const item = event.item;

            if (item.type === "agent_message") {
              if (!placeholderClaimed) {
                // Rename the placeholder to use the real SDK item ID
                placeholderClaimed = true;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === placeholderMsgId ? { ...m, id: item.id } : m
                  )
                );
              } else {
                // Additional agent message in the same turn — new bubble
                setMessages((prev) => [
                  ...prev,
                  { id: item.id, role: "agent", text: "", streaming: true },
                ]);
              }
            } else if (item.type === "file_change") {
              const label =
                item.changes.length > 0
                  ? item.changes.map((c) => `${c.kind} ${c.path}`).join(", ")
                  : "applying file changes";
              setToolEvents((prev) => [
                ...prev,
                { id: item.id, label, status: "in_progress" },
              ]);
            } else if (item.type === "command_execution") {
              setToolEvents((prev) => [
                ...prev,
                {
                  id: item.id,
                  label: `$ ${item.command.slice(0, 60)}`,
                  status: "in_progress",
                },
              ]);
            }
            break;
          }

          case "item.updated": {
            const item = event.item;
            if (item.type === "agent_message") {
              // item.started may have renamed the placeholder to item.id already;
              // fall back to the placeholder ID if it hasn't fired yet.
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === item.id || (!placeholderClaimed && m.id === placeholderMsgId)
                    ? { ...m, id: item.id, text: item.text, streaming: true }
                    : m
                )
              );
            }
            break;
          }

          case "item.completed": {
            const item = event.item;
            if (item.type === "agent_message") {
              // The CLI may skip item.started/item.updated and go straight to
              // item.completed (confirmed behaviour). If so, the placeholder
              // still has its original ID — match either the real ID or the placeholder.
              placeholderClaimed = true;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === item.id || m.id === placeholderMsgId
                    ? { ...m, id: item.id, text: item.text, streaming: false }
                    : m
                )
              );
            } else if (item.type === "file_change") {
              const summary =
                item.changes.length > 0
                  ? item.changes.map((c) => `${c.kind}: ${c.path}`).join(", ")
                  : "file changes applied";
              setToolEvents((prev) =>
                prev.map((t) =>
                  t.id === item.id
                    ? {
                        ...t,
                        status: item.status === "completed" ? "completed" : "failed",
                        summary,
                      }
                    : t
                )
              );
            } else if (item.type === "command_execution") {
              setToolEvents((prev) =>
                prev.map((t) =>
                  t.id === item.id
                    ? {
                        ...t,
                        status: item.status === "completed" ? "completed" : "failed",
                        summary: `exit ${item.exit_code ?? "?"}`,
                      }
                    : t
                )
              );
            } else if (item.type === "error") {
              setError(item.message);
            }
            break;
          }

          case "turn.completed": {
            // Ensure any still-streaming placeholder is finalised
            if (!placeholderClaimed) {
              setMessages((prev) =>
                prev.filter((m) => m.id !== placeholderMsgId)
              );
            }
            setUsage({
              inputTokens: event.usage.input_tokens,
              cachedInputTokens: event.usage.cached_input_tokens,
              outputTokens: event.usage.output_tokens,
            });
            break;
          }

          case "turn.failed": {
            setError(event.error.message);
            // Remove empty placeholder if no content arrived
            setMessages((prev) =>
              prev
                .filter((m) => !(m.id === placeholderMsgId && !m.text))
                .map((m) =>
                  m.streaming ? { ...m, streaming: false } : m
                )
            );
            break;
          }

          case "error": {
            setError(event.message);
            break;
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setMessages((prev) =>
        prev
          .filter((m) => !(m.id === placeholderMsgId && !m.text))
          .map((m) => (m.streaming ? { ...m, streaming: false } : m))
      );
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, options.model]);

  return { messages, toolEvents, isLoading, usage, error, sendMessage, clearHistory };
}
