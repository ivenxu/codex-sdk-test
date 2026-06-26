import { spawn } from "child_process";
import { createRequire } from "module";
import path from "path";

const moduleRequire = createRequire(import.meta.url);

const PLATFORM_PACKAGE: Record<string, string> = {
  "linux-x64": "@openai/codex-linux-x64",
  "linux-arm64": "@openai/codex-linux-arm64",
  "darwin-x64": "@openai/codex-darwin-x64",
  "darwin-arm64": "@openai/codex-darwin-arm64",
  "win32-x64": "@openai/codex-win32-x64",
  "win32-arm64": "@openai/codex-win32-arm64",
};

const VENDOR_TRIPLE: Record<string, string> = {
  "linux-x64": "x86_64-unknown-linux-musl",
  "linux-arm64": "aarch64-unknown-linux-musl",
  "darwin-x64": "x86_64-apple-darwin",
  "darwin-arm64": "aarch64-apple-darwin",
  "win32-x64": "x86_64-pc-windows-msvc",
  "win32-arm64": "aarch64-pc-windows-msvc",
};

/**
 * Find and resolve the platform-specific codex binary path.
 */
export function findCodexBinary(): string {
  const key = `${process.platform}-${process.arch}`;
  const pkg = PLATFORM_PACKAGE[key];
  const triple = VENDOR_TRIPLE[key];

  if (!pkg || !triple) {
    throw new Error(`Unsupported platform: ${process.platform} (${process.arch})`);
  }

  try {
    const pkgJsonPath = moduleRequire.resolve(`${pkg}/package.json`);
    const binName = process.platform === "win32" ? "codex.exe" : "codex";
    const binPath = path.join(path.dirname(pkgJsonPath), "vendor", triple, "bin", binName);
    return binPath;
  } catch {
    throw new Error(
      `Cannot find Codex CLI binary. Make sure ${pkg} is installed.`
    );
  }
}

let _binaryPath: string | null = null;

function getCodexBinary(): string {
  if (!_binaryPath) {
    _binaryPath = findCodexBinary();
  }
  return _binaryPath;
}

/**
 * Resolve the platform-specific codex binary path.
 * Exported for use by app-server client.
 */
export async function resolveBinaryPath(): Promise<string> {
  return getCodexBinary();
}

/** Returns true if the user is currently logged in (auth stored in ~/.codex/auth.json). */
export async function checkLoginStatus(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const bin = getCodexBinary();
      const child = spawn(bin, ["login", "status"], { stdio: "pipe" });
      child.once("exit", (code) => resolve(code === 0));
      child.once("error", () => resolve(false));
    } catch {
      resolve(false);
    }
  });
}

/**
 * Runs `codex login --device-auth` and yields each line of combined stdout/stderr.
 * The last line typically contains a success/failure indicator.
 *
 * @example
 * for await (const line of runDeviceAuth()) {
 *   console.log(line);
 * }
 */
export async function* runDeviceAuth(): AsyncGenerator<string> {
  const bin = getCodexBinary();
  const child = spawn(bin, ["login", "--device-auth"], { stdio: "pipe" });

  const lines: string[] = [];
  let buffer = "";

  function processChunk(chunk: Buffer) {
    buffer += chunk.toString("utf8");
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) {
      lines.push(line);
    }
  }

  child.stdout?.on("data", processChunk);
  child.stderr?.on("data", processChunk);

  // Poll for new lines
  let lastSeen = 0;
  const interval = setInterval(() => {}, 50); // keep event loop alive

  const exitPromise = new Promise<number>((resolve) => {
    child.once("exit", (code) => resolve(code ?? 1));
    child.once("error", () => resolve(1));
  });

  // Yield lines as they arrive
  while (true) {
    while (lastSeen < lines.length) {
      yield lines[lastSeen++]!;
    }

    // Check if process ended
    const raceResult = await Promise.race([
      exitPromise,
      new Promise<"pending">((res) => setTimeout(() => res("pending"), 100)),
    ]);

    if (raceResult !== "pending") {
      // Flush remaining lines
      if (buffer) lines.push(buffer);
      while (lastSeen < lines.length) {
        yield lines[lastSeen++]!;
      }
      clearInterval(interval);
      break;
    }
  }
}
