import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const fields = {
  theme: ["dark", "light", "system"],
  density: ["comfortable", "compact"],
  artwork: ["show", "hide"],
  searchScope: ["screen", "anime"],
};
const defaults = Object.freeze({ theme: "dark", density: "comfortable", artwork: "show", searchScope: "screen" });
const tokenFile = "tmdb-token.txt";
const tokenPattern = /^[A-Za-z0-9._~-]{20,4096}$/;

async function readOptional(directory, name) {
  if (!directory) return "";
  try {
    return await readFile(join(directory, name), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

async function replaceFile(directory, name, value) {
  await mkdir(directory, { recursive: true });
  const temp = join(directory, `${name}-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, value, { flag: "wx", mode: 0o600 });
    await rename(temp, join(directory, name));
  } finally {
    await rm(temp, { force: true });
  }
}

export async function readPreferences(directory = process.env.DEFE_SETTINGS_DIR) {
  const text = await readOptional(directory, "preferences.json");
  if (!text) return defaults;
  let raw;
  try { raw = JSON.parse(text); } catch { return defaults; }
  return Object.fromEntries(Object.entries(fields).map(([key, options]) => [key, options.includes(raw?.[key]) ? raw[key] : defaults[key]]));
}

export async function savePreferences(directory, form) {
  const values = Object.fromEntries(Object.keys(fields).map((name) => [name, form.get(name)]));
  if (!Object.entries(fields).every(([key, options]) => options.includes(values[key]))) return false;
  await replaceFile(directory, "preferences.json", `${JSON.stringify(values, null, 2)}\n`);
  return true;
}

export async function readTmdbToken(directory = process.env.DEFE_SETTINGS_DIR) {
  const saved = (await readOptional(directory, tokenFile)).trim();
  const environment = (process.env.TMDB_TOKEN || process.env.NEXT_PUBLIC_TMDB_TOKEN || "").trim();
  if (tokenPattern.test(saved)) return { value: saved, stored: true };
  return { value: tokenPattern.test(environment) ? environment : "", stored: false };
}

export async function saveTmdbToken(directory, input) {
  const token = (input || "").trim();
  if (!tokenPattern.test(token)) return false;
  await replaceFile(directory, tokenFile, `${token}\n`);
  return true;
}

export function removeTmdbToken(directory) {
  return rm(join(directory, tokenFile), { force: true });
}
