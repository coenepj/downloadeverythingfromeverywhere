import { cache } from "react";
import { loadAnime as fetchAnime } from "./tenrai.js";
import { catalogId, loadCatalogMovie, loadCatalogTv } from "../../desktop-server/catalog.mjs";
import { readTmdbToken } from "../../desktop-server/preferences.mjs";
import { requestTmdb } from "../../desktop-server/tmdb-request.mjs";

const TMDB = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";

async function token() {
  const { value: t } = await readTmdbToken();
  if (!t) throw new Error("TMDB_TOKEN missing");
  return t;
}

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

async function tmdb(path, query = {}) {
  const url = new URL(TMDB + path);
  for (const [k, v] of Object.entries(query)) {
    if (v != null) url.searchParams.set(k, String(v));
  }
  const r = await requestTmdb(path, await token(), url.searchParams, AbortSignal.timeout(25_000));
  if (!r.ok) throw new Error(`tmdb ${r.status}`);
  return r.json();
}

async function publicDetail(kind, id, load) {
  const origin = process.env.DEFE_CATALOG_ORIGIN;
  if (!origin) return load(id);
  const response = await fetch(new URL(`/desktop/catalog/${kind}/${id}`, origin), {
    headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000), cache: "no-store",
  });
  if (!response.ok) throw new Error(`Catalog details failed (${response.status})`);
  return response.json();
}

export const loadMovie = cache(async function loadMovie(id) {
  if (catalogId(id, "wiki") || catalogId(id, "blender")) return publicDetail("movie", id, loadCatalogMovie);
  if (!/^[1-9]\d{0,9}$/.test(id)) throw new Error("404: movie not found");
  const movie = await tmdb(`/movie/${id}`, { append_to_response: "external_ids,images" });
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

export const loadTv = cache(async function loadTv(id) {
  if (catalogId(id, "tvmaze")) return publicDetail("tv", id, loadCatalogTv);
  if (!/^[1-9]\d{0,9}$/.test(id)) throw new Error("404: TV show not found");
  const show = await tmdb(`/tv/${id}`, { append_to_response: "external_ids,images" });
  const seasonMetas = (show.seasons || []).filter((s) => s.season_number > 0);
  const settled = await Promise.allSettled(
    seasonMetas.map(async (s) => {
      const detail = await tmdb(`/tv/${id}/season/${s.season_number}`);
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

export const loadAnime = cache(fetchAnime);

/** Top trending movies + TV (SSR into the home page HTML). */
export const loadTrending = cache(async function loadTrending(limit = 50) {
  const out = [];
  let page = 1;
  while (out.length < limit && page <= 3) {
    const data = await tmdb("/trending/all/day", { page });
    for (const r of data.results || []) {
      if (r.media_type !== "movie" && r.media_type !== "tv") continue;
      out.push({
        id: r.id,
        media_type: r.media_type,
        name: r.media_type === "movie" ? r.title : r.name,
        year: (r.release_date || r.first_air_date || "").slice(0, 4) || null,
        poster: imgUrl(r.poster_path, "w342"),
      });
      if (out.length >= limit) break;
    }
    if (!(data.results || []).length) break;
    page += 1;
  }
  return out;
});
