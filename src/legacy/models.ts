import { readFile } from "fs/promises";
import { homedir } from "os";

export interface Model {
  slug: string;
  display_name: string;
  description: string;
  default_reasoning_level?: string;
  supported_reasoning_levels?: Array<{
    effort: string;
    description: string;
  }>;
}

interface ModelsCache {
  fetched_at: string;
  etag: string;
  client_version: string;
  models: Model[];
}

/**
 * Reads available models from ~/.codex/models_cache.json.
 * Returns an empty array if the cache doesn't exist or can't be read.
 */
export async function getAvailableModels(): Promise<Model[]> {
  try {
    const cachePath = `${homedir()}/.codex/models_cache.json`;
    const raw = await readFile(cachePath, "utf8");
    const cache = JSON.parse(raw) as ModelsCache;
    return cache.models.filter(m => m.slug && m.display_name);
  } catch {
    // Cache doesn't exist or is unreadable — return empty
    return [];
  }
}

/**
 * Reads the current default model from ~/.codex/config.toml.
 * Falls back to "gpt-5.4-mini" if not set or can't be read.
 */
export async function getCurrentModel(): Promise<string> {
  try {
    const configPath = `${homedir()}/.codex/config.toml`;
    const raw = await readFile(configPath, "utf8");
    
    // Simple TOML parsing for the model field
    // Example: model = "gpt-5.5"
    const match = raw.match(/^\s*model\s*=\s*"([^"]+)"/m);
    if (match?.[1]) {
      return match[1];
    }
  } catch {
    // Config doesn't exist or can't be read
  }
  
  // Default fallback
  return "gpt-5.4-mini";
}

/**
 * Returns a human-readable label for a model slug.
 * If models aren't loaded yet, returns the slug as-is.
 */
export function getModelLabel(slug: string, models: Model[]): string {
  const model = models.find(m => m.slug === slug);
  return model ? model.display_name : slug;
}
