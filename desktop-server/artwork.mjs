import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { requestTmdb } from "./tmdb-request.mjs";

const normalize = (name) => name.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const identity = (item) => `${item.media_type}:${normalize(item.name)}:${item.year || ""}`;
const poster = (path) => typeof path === "string" && /^\/[\w.-]+$/.test(path) ? `https://image.tmdb.org/t/p/w342${path}` : null;

export async function addArtwork(sections, credential, directory, lookup = true) {
  if (!credential) return sections;
  const file = directory && join(directory, "tmdb-artwork.json");
  let cache = {};
  if (file) {
    try { cache = JSON.parse(await readFile(file, "utf8")) || {}; } catch {}
  }
  const pending = lookup ? [...new Map(sections.flatMap(({ items }) => items)
    .filter((item) => !item.poster && !cache[identity(item)]).map((item) => [identity(item), item])).values()] : [];
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(pending.length, 6) }, async () => {
    while (cursor < pending.length) {
      const item = pending[cursor++];
      try {
        const params = { query: item.name, include_adult: "false" };
        if (item.year) params[item.media_type === "movie" ? "year" : "first_air_date_year"] = item.year;
        const response = await requestTmdb(`/search/${item.media_type}`, credential, params);
        if (!response.ok) { await response.body?.cancel(); continue; }
        const data = await response.json();
        const match = data.results?.find((row) => {
          const name = row.title || row.name;
          const year = (row.release_date || row.first_air_date || "").slice(0, 4);
          return poster(row.poster_path) && name && normalize(name) === normalize(item.name) && (!item.year || year === item.year);
        });
        if (match) cache[identity(item)] = poster(match.poster_path);
      } catch {}
    }
  }));
  if (file && pending.length) {
    const temp = `${file}.tmp`;
    try { await writeFile(temp, JSON.stringify(cache), { mode: 0o600 }); await rename(temp, file); } catch {}
  }
  return sections.map((section) => ({ ...section, items: section.items.map((item) => {
    const cached = cache[identity(item)];
    return item.poster || typeof cached !== "string" || !cached.startsWith("https://image.tmdb.org/t/p/w342/") ? item : { ...item, poster: cached };
  }) }));
}
