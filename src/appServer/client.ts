import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import { EventEmitter } from "events";
import readline from "readline";
import { resolveBinaryPath } from "../legacy/login.js";

/**
 * JSON-RPC message types
 */
export type JSONRPCRequest = { method: string; id: number | string; params?: any };
export type JSONRPCResponse = {
  id: string | number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};
export type JSONRPCNotification = { method: string; params?: unknown };

/**
 * Messages from app-server can be:
 * - Response to our request (has "id", has "result" or "error")
 * - Server request for approval (has "id" AND "method")
 * - Notification (has "method", no "id")
 */
export type AppServerMessage =
  | JSONRPCResponse
  | { method: string; id: string | number; params?: any }
  | JSONRPCNotification;

export interface AppServerClientOptions {
  cwd?: string;
  signal?: AbortSignal;
}

/**
 * Low-level JSON-RPC client for codex app-server
 * Handles bidirectional communication over stdin/stdout
 */
export class AppServerClient extends EventEmitter {
  private process: ChildProcessWithoutNullStreams | null = null;
  private requestId = 0;
  private pendingRequests = new Map<
    number | string,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  private lineReader: readline.Interface | null = null;

  constructor(private options: AppServerClientOptions = {}) {
    super();
  }

  /**
   * Start app-server process and initialize connection
   */
  async start(): Promise<void> {
    const binaryPath = await resolveBinaryPath();

    this.process = spawn(binaryPath, ["app-server", "--stdio"], {
      cwd: this.options.cwd || process.cwd(),
      signal: this.options.signal,
      stdio: ["pipe", "pipe", "pipe"],
    });

    if (!this.process.stdin || !this.process.stdout || !this.process.stderr) {
      throw new Error("Failed to create app-server process streams");
    }

    // Set up line-by-line reading of JSON-RPC messages
    this.lineReader = readline.createInterface({
      input: this.process.stdout,
      crlfDelay: Infinity,
    });

    this.lineReader.on("line", (line) => {
      if (!line.trim()) return;
      try {
        const message = JSON.parse(line) as AppServerMessage;
        this.handleMessage(message);
      } catch (err) {
        this.emit("error", new Error(`Failed to parse JSON-RPC message: ${line}`));
      }
    });

    // Forward stderr for debugging
    this.process.stderr.on("data", (data) => {
      const text = data.toString();
      this.emit("stderr", text);
    });

    this.process.on("error", (err) => {
      this.emit("error", err);
    });

    this.process.on("exit", (code, signal) => {
      this.emit("exit", { code, signal });
      this.cleanup();
    });
  }

  /**
   * Send initialize request and wait for response
   */
  async initialize(clientInfo: {
    name: string;
    title: string;
    version: string;
  }): Promise<any> {
    const result = await this.request("initialize", {
      clientInfo,
      capabilities: {
        experimentalApi: true,
      },
    });

    // Send initialized notification (no response expected)
    this.notify("initialized", undefined);

    return result;
  }

  /**
   * Send a JSON-RPC request and wait for response
   */
  async request(method: string, params?: any): Promise<any> {
    if (!this.process || !this.process.stdin) {
      throw new Error("App-server not started");
    }

    const id = ++this.requestId;
    const message: JSONRPCRequest = { method, id, params } as any;

    // Log outgoing requests for debugging
    if (method === "thread/start" || method === "turn/start") {
      const fs = await import("fs");
      const logMsg = `[${new Date().toISOString()}] OUTGOING REQUEST: ${JSON.stringify(message, null, 2)}\n`;
      try {
        fs.appendFileSync("debug.log", logMsg);
      } catch (e) {
        // Ignore
      }
    }

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });

      const json = JSON.stringify(message) + "\n";
      this.process!.stdin!.write(json, (err) => {
        if (err) {
          this.pendingRequests.delete(id);
          reject(err);
        }
      });
    });
  }

  /**
   * Send a JSON-RPC notification (no response expected)
   */
  notify(method: string, params?: any): void {
    if (!this.process || !this.process.stdin) {
      throw new Error("App-server not started");
    }

    const message = { method, params };
    const json = JSON.stringify(message) + "\n";
    this.process.stdin.write(json);
  }

  /**
   * Respond to a server request (e.g., approval)
   */
  respond(id: string | number, result: any): void {
    if (!this.process || !this.process.stdin) {
      throw new Error("App-server not started");
    }

    const message = { id, result };
    const json = JSON.stringify(message) + "\n";
    this.process.stdin.write(json);
  }

  /**
   * Handle incoming message from app-server
   */
  private handleMessage(message: AppServerMessage): void {
    // Check if it's a response to our request
    if ("id" in message && !("method" in message)) {
      const response = message as JSONRPCResponse;
      const pending = this.pendingRequests.get(response.id);
      if (pending) {
        this.pendingRequests.delete(response.id);
        if (response.error) {
          pending.reject(new Error(response.error.message));
        } else {
          pending.resolve(response.result);
        }
      }
      return;
    }

    // Check if it's a server request (has both "id" and "method")
    if ("id" in message && "method" in message) {
      const serverRequest: any = message;
      this.emit("request", serverRequest);
      return;
    }

    // Otherwise it's a notification
    const notification: any = message;
    this.emit("notification", notification);
    this.emit(notification.method, notification.params);
  }

  /**
   * Stop app-server process
   */
  stop(): void {
    if (this.process) {
      this.process.kill();
      this.cleanup();
    }
  }

  private cleanup(): void {
    if (this.lineReader) {
      this.lineReader.close();
      this.lineReader = null;
    }

    // Reject all pending requests
    for (const [id, pending] of this.pendingRequests) {
      pending.reject(new Error("App-server process terminated"));
    }
    this.pendingRequests.clear();

    this.process = null;
  }
}
