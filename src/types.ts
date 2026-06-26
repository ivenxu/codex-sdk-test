export type Role = "user" | "agent" | "assistant";

export interface Message {
  id: string;
  role: Role;
  /** Text content — may grow incrementally during streaming */
  text: string;
  /** True while the agent is still streaming this message */
  streaming?: boolean;
}

export type ToolStatus = "in_progress" | "completed" | "failed";

export interface ToolEvent {
  id: string;
  /** Human-readable label, e.g. "writing src/foo.ts" */
  label: string;
  status: ToolStatus;
  /** Short summary shown after completion, e.g. "created src/foo.ts" */
  summary?: string;
}

export interface UsageStats {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}
