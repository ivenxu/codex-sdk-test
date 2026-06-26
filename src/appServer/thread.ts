import { EventEmitter } from "events";
import { AppServerClient } from "./client.js";

export interface ThreadOptions {
  model?: string;
  cwd?: string;
  approvalPolicy?: "never" | "on-request" | "on-failure" | "untrusted";
  sandbox?: "read-only" | "workspace-write" | "danger-full-access";
  personality?: "friendly" | "pragmatic" | "none";
}

export interface Thread {
  id: string;
  createdAt?: number;
  modelProvider?: string;
}

export interface Turn {
  id: string;
  threadId: string;
  status?: string;
}

/**
 * High-level thread management for app-server
 * Wraps client with thread/turn lifecycle methods
 */
export class AppServerThread extends EventEmitter {
  private client: AppServerClient;
  private currentThread: Thread | null = null;
  private initialized = false;

  constructor(private options: ThreadOptions = {}) {
    super();
    this.client = new AppServerClient({
      cwd: options.cwd,
    });

    // Forward events from client
    this.client.on("notification", (notification) => {
      this.emit("notification", notification);
      // Emit specific event types
      if ("method" in notification) {
        this.emit(notification.method, notification.params);
      }
    });

    this.client.on("request", (request) => {
      this.emit("request", request);
    });

    this.client.on("error", (error) => {
      this.emit("error", error);
    });

    this.client.on("stderr", (text) => {
      this.emit("stderr", text);
    });
  }

  /**
   * Start app-server and initialize
   */
  async connect(): Promise<void> {
    await this.client.start();

    await this.client.initialize({
      name: "codex_tui_poc",
      title: "Codex TUI POC",
      version: "0.1.0",
    });

    this.initialized = true;
  }

  /**
   * Start a new thread
   */
  async startThread(): Promise<Thread> {
    if (!this.initialized) {
      throw new Error("Client not initialized. Call connect() first.");
    }

    const params: any = {
      model: this.options.model,
      cwd: this.options.cwd,
      approvalPolicy: this.options.approvalPolicy,
      sandbox: this.options.sandbox,
      personality: this.options.personality,
    };

    const result: any = await this.client.request("thread/start", params);
    this.currentThread = result.thread;
    return this.currentThread!;
  }

  /**
   * Resume an existing thread
   */
  async resumeThread(threadId: string): Promise<Thread> {
    if (!this.initialized) {
      throw new Error("Client not initialized. Call connect() first.");
    }

    const params: any = {
      threadId,
      excludeTurns: true, // Don't load full history
    };

    const result: any = await this.client.request("thread/resume", params);
    this.currentThread = result.thread;
    return this.currentThread!;
  }

  /**
   * Start a new turn (send user message)
   */
  async startTurn(userInput: string): Promise<Turn> {
    if (!this.currentThread) {
      throw new Error("No active thread. Call startThread() first.");
    }

    const params: any = {
      threadId: this.currentThread.id,
      input: [  // Changed from userInput to input
        {
          type: "text",
          text: userInput,
        },
      ],
    };

    const result: any = await this.client.request("turn/start", params);
    return result.turn;
  }

  /**
   * Respond to an approval request
   */
  respondToApproval(requestId: string | number, decision: "approved" | "denied" | "abort"): void {
    this.client.respond(requestId, { decision });
  }

  /**
   * Get current thread
   */
  getCurrentThread(): Thread | null {
    return this.currentThread;
  }

  /**
   * Disconnect from app-server
   */
  disconnect(): void {
    this.client.stop();
    this.currentThread = null;
    this.initialized = false;
  }
}
