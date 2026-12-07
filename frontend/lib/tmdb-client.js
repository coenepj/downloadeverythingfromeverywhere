import { loadAnime as fetchAnime, searchAnime } from "./tenrai.js";
import { browsePageLimit } from "../../desktop-server/browse.mjs";
import { isBlocked } from "./blocked.js";

const TMDB = "/desktop/tmdb";
const IMG = "https://image.tmdb.org/t/p";
const TTL_MS = 24 * 60 * 60 * 1000;
const mem = new Map();

function imgUrl(path, size = "w500") {
  return path ? `${IMG}/${size}${path}` : null;
}

function pickBackdrop(detail) {
  const lang = detail?.spoken_languages?.[0]?.iso_639_1 || null;
  const backs = detail?.images?.backdrops || [];
  const hit =
    backs.find((b) => b.iso_639_1 === "en") ||
    (lang && lang !== "en" && backs.find((b) => b.iso_639_1 === lang)) ||
    backs.find((b) => b.iso_639_1 == null) ||
    backs[0];
  if (hit?.file_path) return imgUrl(hit.file_path, "w1280");
  return imgUrl(detail?.backdrop_path, "w1280");
}

function tmdbTags(d, kind) {
  const tags = (d.genres || []).map((g) => g.name).filter(Boolean);
  if (kind === "movie" && d.runtime) tags.push(`${d.runtime} min`);
  if (kind === "tv" && d.number_of_seasons) {
    tags.push(d.number_of_seasons === 1 ? "1 season" : `${d.number_of_seasons} seasons`);
  }
  const lang = d.spoken_languages?.[0]?.english_name;
  if (lang) tags.push(lang);
  return tags;
}

async function cached(key, loader) {
  const now = Date.now();
  const hit = mem.get(key);
  if (hit && hit.exp > now) return hit.data;
  const data = await loader();
  mem.set(key, { exp: now + TTL_MS, data });
  return data;
}

async function apiJson(path, query = {}, signal, timeoutMs = 25_000) {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(query)) {
    if (v != null) url.searchParams.set(k, String(v));
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const r = await fetch(url.href, {
    headers: { Accept: "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!r.ok) {
    const message = await r.text().catch(() => "");
    const error = new Error(message || `Title request failed (${r.status})`);
    error.status = r.status;
    throw error;
  }
  return r.json();
}

function tmdbClient(path, query) {
  return apiJson(TMDB + path, query);
}

export async function searchTitles(q, scope, signal) {
  const raw = String(q || "").trim();
  if (!raw) return { items: [], unavailable: [] };
  if (scope === "anime") {
    return { items: await searchAnime(raw, signal), unavailable: [] };
  }

  let data;
  try {
    data = await apiJson(`${TMDB}/search/multi`, { query: raw }, signal, 5_000);
  } catch {
    signal?.throwIfAborted();
  }
  const items = (data?.results || [])
    .filter((r) => r.media_type === "movie" || r.media_type === "tv")
    .map((r) => ({
      id: r.id,
      media_type: r.media_type,
      name: r.media_type === "movie" ? r.title : r.name,
      year: (r.release_date || r.first_air_date || "").slice(0, 4) || null,
      poster: imgUrl(r.poster_path, "w342"),
    }));
  return items.length ? { items, unavailable: [] } : apiJson("/desktop/catalog/search", { q: raw }, signal, 9_000);
}

export function loadDiscovery(signal) {
  return apiJson("/desktop/catalog/discover", {}, signal, 120_000);
}

export function loadPublicStreams(movie, signal) {
  const year = /^\d{4}$/.test(movie.year || "") ? movie.year : undefined;
  return apiJson("/desktop/catalog/streams", { title: movie.name, year }, signal, 20_000);
}

export async function loadBrowse(kind, options, page, signal) {
  const data = await apiJson(`${TMDB}/discover/${kind}`, { ...options, page }, signal);
  const movie = kind === "movie";
  const items = [];
  for (const result of data.results || []) {
    const name = movie ? result.title : result.name;
    if (!name || !Number.isInteger(result.id) || result.id <= 0 || result.adult || isBlocked(movie ? "m" : "s", result.id)) continue;
    const date = movie ? result.release_date : result.first_air_date;
    items.push({
      id: result.id, media_type: kind, name, year: date?.slice(0, 4) || null,
      poster: imgUrl(result.poster_path, "w342"),
      rating: result.vote_count > 0 && Number.isFinite(result.vote_average) ? result.vote_average : null,
    });
  }
  return { items, nextPage: page < Math.min(data.total_pages, browsePageLimit) ? page + 1 : null };
}

export async function loadAnime(id) {
  return cached(`anime:v2:${id}`, () => fetchAnime(id));
}

export async function loadMovie(id) {
  return cached(`movie:${id}`, async () => {
    if (/^(?:wiki|blender)-[1-9]\d{0,9}$/.test(id)) return apiJson(`/desktop/catalog/movie/${id}`);
    const movie = await tmdbClient(`/movie/${id}`, { append_to_response: "external_ids,images" });
    return {
      id: movie.id,
      name: movie.title,
      year: (movie.release_date || "").slice(0, 4) || null,
      imdb_id: movie.external_ids?.imdb_id || null,
      original_language: movie.original_language || null,
      origin_country: movie.origin_country || movie.production_countries?.map((c) => c.iso_3166_1).filter(Boolean) || [],
      backdrop: pickBackdrop(movie),
      tagline: movie.tagline || "",
      overview: movie.overview || "",
      tags: tmdbTags(movie, "movie"),
    };
  });
}

export async function loadTv(id) {
  return cached(`tv:${id}`, async () => {
    if (/^tvmaze-[1-9]\d{0,9}$/.test(id)) return apiJson(`/desktop/catalog/tv/${id}`);
    const show = await tmdbClient(`/tv/${id}`, { append_to_response: "external_ids,images" });
    const seasonMetas = (show.seasons || []).filter((s) => s.season_number > 0);
    const settled = await Promise.allSettled(
      seasonMetas.map(async (s) => {
        const detail = await tmdbClient(`/tv/${id}/season/${s.season_number}`);
        return {
          season_number: s.season_number,
          episodes: (detail.episodes || []).map((e) => ({
            episode_number: e.episode_number,
            name: e.name,
            air_date: e.air_date,
          })),
        };
      }),
    );
    const seasons = settled.map((r, i) =>
      r.status === "fulfilled"
        ? r.value
        : {
            season_number: seasonMetas[i].season_number,
            episodes: [],
          },
    );
    return {
      id: show.id,
      name: show.name,
      year: (show.first_air_date || "").slice(0, 4) || null,
      imdb_id: show.external_ids?.imdb_id || null,
      original_language: show.original_language || null,
      origin_country: show.origin_country || [],
      backdrop: pickBackdrop(show),
      tagline: show.tagline || "",
      overview: show.overview || "",
      tags: tmdbTags(show, "tv"),
      seasons,
    };
  });
}
