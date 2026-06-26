import { useState, useCallback, useEffect, useRef } from "react";
import { AppServerThread } from "../appServer/thread.js";
import type { Message, ToolEvent, UsageStats } from "../types.js";
import { log, logError } from "../logger.js";

export interface ApprovalRequest {
  id: string | number;
  type: "command" | "file";
  command?: string;
  cwd?: string;
  reason?: string | null;
}

interface UseAppServerThreadOptions {
  model?: string;
  cwd?: string;
  approvalPolicy?: "never" | "on-request" | "on-failure" | "untrusted";
  sandbox?: "read-only" | "workspace-write" | "danger-full-access";
}

export function useAppServerThread(options: UseAppServerThreadOptions = {}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageStats>({ inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 });
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);

  const threadRef = useRef<AppServerThread | null>(null);
  const currentMsgRef = useRef<Message | null>(null);

  // Initialize thread on mount
  useEffect(() => {
    const thread = new AppServerThread({
      model: options.model || "gpt-5.4-mini",
      cwd: options.cwd || process.cwd(),
      approvalPolicy: options.approvalPolicy || "on-request",
      sandbox: options.sandbox || "workspace-write",
      personality: "friendly",
    });

    threadRef.current = thread;

    // Handle notifications
    thread.on("item/started", (params: any) => {
      log("item/started", params);
      if (params.item?.type === "agentMessage") {
        currentMsgRef.current = {
          id: params.item.id,
          role: "assistant",
          text: "",
        };
        setMessages((prev) => [...prev, currentMsgRef.current!]);
      }
    });

    thread.on("item/agentMessage/delta", (params: any) => {
      log("item/agentMessage/delta", params);
      if (currentMsgRef.current && params.delta) {
        currentMsgRef.current.text += params.delta;
        setMessages((prev) => [...prev]);
      }
    });

    thread.on("item/completed", (params: any) => {
      log("item/completed", params);
      if (params.item?.type === "agentMessage") {
        currentMsgRef.current = null;
      }
    });

    thread.on("turn/completed", (params: any) => {
      log("turn/completed", params);
      setIsLoading(false);
      if (params.usage) {
        setUsage({
          inputTokens: params.usage.inputTokens || 0,
          cachedInputTokens: params.usage.cachedInputTokens || 0,
          outputTokens: params.usage.outputTokens || 0,
        });
      }
    });

    thread.on("turn/failed", (params: any) => {
      log("turn/failed", params);
      setIsLoading(false);
      setError(params.error?.message || "Turn failed");
    });

    // Log ALL notifications for debugging
    thread.on("notification", (notification: any) => {
      log("NOTIFICATION:", notification.method, notification.params);
    });

    // Handle approval requests
    thread.on("request", (request: any) => {
      log("SERVER REQUEST:", request);
      if (request.method === "item/commandExecution/requestApproval") {
        setPendingApproval({
          id: request.id,
          type: "command",
          command: request.params.command,
          cwd: request.params.cwd,
          reason: request.params.reason,
        });
      } else if (request.method === "item/fileChange/requestApproval") {
        setPendingApproval({
          id: request.id,
          type: "file",
          reason: request.params.reason,
        });
      }
    });

    // Handle Guardian auto-approval notifications
    thread.on("item/autoApprovalReview/started", (params: any) => {
      log("Guardian reviewing:", params);
    });

    thread.on("item/autoApprovalReview/completed", (params: any) => {
      log("Guardian decision:", params.status);
    });

    thread.on("error", (err: Error) => {
      logError("Thread error:", err);
      setError(err.message);
      setIsLoading(false);
    });

    thread.on("stderr", (text: string) => {
      logError("app-server stderr:", text);
    });

    // Connect and start thread
    (async () => {
      try {
        await thread.connect();
        await thread.startThread();
      } catch (err: any) {
        setError(err.message);
      }
    })();

    return () => {
      thread.disconnect();
    };
  }, [options.model, options.cwd, options.approvalPolicy, options.sandbox]);

  const sendMessage = useCallback(async (content: string) => {
    const thread = threadRef.current;
    if (!thread) return;

    // Add user message
    const userMsg: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      text: content,
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);
    setError(null);

    try {
      await thread.startTurn(content);
    } catch (err: any) {
      setError(err.message);
      setIsLoading(false);
    }
  }, []);

  const respondToApproval = useCallback(
    (decision: "approved" | "denied" | "abort") => {
      const thread = threadRef.current;
      if (!thread || !pendingApproval) return;

      thread.respondToApproval(pendingApproval.id, decision);
      setPendingApproval(null);
    },
    [pendingApproval]
  );

  const clearHistory = useCallback(() => {
    setMessages([]);
    setUsage({ inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 });
    setError(null);
  }, []);

  return {
    messages,
    isLoading,
    error,
    usage,
    pendingApproval,
    sendMessage,
    respondToApproval,
    clearHistory,
  };
}
