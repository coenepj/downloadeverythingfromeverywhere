import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";

function file(settingsDirectory) {
  return join(settingsDirectory, "suggestions.jsonl");
}

export function saveSuggestion(settingsDirectory, suggestion) {
  return appendFile(file(settingsDirectory), `${JSON.stringify(suggestion)}\n`, "utf8");
}

export async function recentSuggestions(settingsDirectory) {
  try {
    const saved = await readFile(file(settingsDirectory), "utf8");
    return saved.trim().split("\n").slice(-10).reverse().flatMap((line) => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}
