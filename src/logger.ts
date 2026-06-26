import fs from "fs";
import path from "path";

const LOG_FILE = path.join(process.cwd(), "debug.log");

// Clear log file on start
try {
  fs.writeFileSync(LOG_FILE, `=== TUI Debug Log Started at ${new Date().toISOString()} ===\n\n`);
} catch (err) {
  // Ignore errors
}

export function log(...args: any[]) {
  const timestamp = new Date().toISOString();
  const message = args.map(arg => 
    typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)
  ).join(' ');
  
  const line = `[${timestamp}] ${message}\n`;
  
  try {
    fs.appendFileSync(LOG_FILE, line);
  } catch (err) {
    // Ignore errors
  }
}

export function logError(...args: any[]) {
  log('ERROR:', ...args);
}

console.log(`Debug logs will be written to: ${LOG_FILE}`);
