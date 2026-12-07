import { discoverSections, seededMovie } from "./discover.mjs";
import { addArtwork } from "./artwork.mjs";
import { requestTmdb } from "./tmdb-request.mjs";

const wikipedia = "https://en.wikipedia.org";
const tvmaze = "https://api.tvmaze.com";
const wikidata = "https://www.wikidata.org";
const userAgent = "DownloadEverythingFromEverywhere/1.2 (Windows desktop title search)";
const filmDescription = /\b(?:film|movie)\b/i;
const filmCollection = /\b(?:film (?:series|franchise|festival|company|industry|director|producer)|series of (?:\w+ )*films)\b/i;
const yearPattern = /\b(?:18|19|20)\d{2}\b/;
const recentData = new Map();
const wikiSelections = new Map();
const retryAfter = new Map();
const blenderMovies = [
  { id: "blender-1", name: "Big Buck Bunny", year: "2008", sourceUrl: "https://peach.blender.org/download/" },
  { id: "blender-2", name: "Sintel", year: "2010", sourceUrl: "https://studio.blender.org/films/sintel/" },
  { id: "blender-3", name: "Tears of Steel", year: "2012", sourceUrl: "https://studio.blender.org/films/tears-of-steel/" },
];

function keep(map, key, value, limit) {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value);
}

export function catalogId(id, prefix) {
  const [provider, value, extra] = String(id).split("-");
  return provider === prefix && extra === undefined && /^[1-9]\d{0,9}$/.test(value) ? value : null;
}

async function getJson(base, path, params = {}, signal, timeoutMs = 7_000) {
  const url = new URL(path, base);
  url.search = new URLSearchParams(params);
  const key = url.href;
  signal?.throwIfAborted();
  const cached = recentData.get(key);
  if (cached && cached.expires > Date.now()) return cached.data;
  if ((retryAfter.get(url.origin) || 0) > Date.now()) throw new Error("Catalog is busy (429)");
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": userAgent },
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    if (response.status === 429) {
      const header = response.headers.get("retry-after");
      const wait = /^\d+$/.test(header || "") ? Number(header) * 1000 : Date.parse(header || "") - Date.now();
      retryAfter.set(url.origin, Date.now() + Math.max(2_000, wait || 0));
    }
    await response.body?.cancel();
    throw new Error(`Catalog request failed (${response.status})`);
  }
  const data = await response.json();
  keep(recentData, key, { data, expires: Date.now() + 15 * 60_000 }, 256);
  return data;
}

function movieRecord(title, description) {
  const qualifier = title.match(/\s*\(((?:[^()]*)\bfilm)\)$/i);
  return {
    name: qualifier ? title.slice(0, qualifier.index) : title,
    year: qualifier?.[1].match(yearPattern)?.[0] || description?.match(yearPattern)?.[0] || null,
  };
}

function isFilm(title, description) {
  return /\([^()]*\bfilm\)$/i.test(title) || (
    filmDescription.test(description) && !filmCollection.test(description) &&
    !filmCollection.test(title) && !/^List of\b/i.test(title)
  );
}

function wikiImage(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value, wikipedia);
    const validHost = url.hostname === "upload.wikimedia.org" || url.hostname === "thumb.wikimedia.org";
    return url.protocol === "https:" && validHost && url.pathname.startsWith("/wikipedia/") ? url.href : null;
  } catch {
    return null;
  }
}

function wikiMovieItem(page) {
  const item = {
    ...movieRecord(page.title, page.description),
    id: `wiki-${page.id ?? page.pageid}`, media_type: "movie",
    matchedTitle: page.matched_title, poster: wikiImage(page.thumbnail?.url || page.thumbnail?.source),
  };
  keep(wikiSelections, item.id, { ...item, overview: page.description || "" }, 160);
  return item;
}

function normalize(value) {
  return (value || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function score(title, query) {
  if (!title) return 0;
  if (title === query) return 3;
  if (query.length <= 2) return 0;
  if (title.startsWith(query)) return 2;
  return ` ${title}`.includes(` ${query}`) ? 1 : 0;
}

async function findMovies(query, signal) {
  const data = await getJson(wikipedia, "/w/rest.php/v1/search/title", { q: query, limit: 24 }, signal);
  return (data.pages || []).filter((page) => isFilm(page.title, page.description || ""))
    .map(wikiMovieItem);
}

function tvPoster(show) {
  const image = show.image?.medium;
  return image?.startsWith("https://static.tvmaze.com/") ? image : null;
}

function tvItem(show) {
  return {
    id: `tvmaze-${show.id}`, media_type: "tv", name: show.name,
    year: show.premiered?.slice(0, 4) || null, poster: tvPoster(show),
  };
}

async function findShows(query, signal) {
  const data = await getJson(tvmaze, "/search/shows", { q: query }, signal);
  return data.map(({ show }) => tvItem(show));
}

export async function searchCatalog(query, signal) {
  const dated = query.match(/^(.+?)\s+((?:18|19|20)\d{2})$/);
  const term = dated?.[1] || query;
  const normalized = normalize(term);
  const fullTitle = normalize(query);
  if (!normalized) return { items: [], unavailable: [] };
  const feeds = await Promise.allSettled([findMovies(term, signal), findShows(term, signal)]);
  const unavailable = feeds.flatMap((feed, index) => feed.status === "rejected" ? [index === 0 ? "movie" : "TV"] : []);
  const results = feeds.flatMap((feed) => feed.status === "fulfilled" ? feed.value : []);
  for (const movie of blenderMovies) {
    if (!results.some((row) => row.media_type === "movie" && normalize(row.name) === normalize(movie.name) && row.year === movie.year)) {
      results.push({ id: movie.id, name: movie.name, year: movie.year, media_type: "movie", poster: null });
    }
  }
  const items = results
    .map(({ matchedTitle, ...item }) => {
      const name = normalize(item.name);
      const alias = normalize(matchedTitle);
      const exact = name === fullTitle || alias === fullTitle;
      const rank = exact ? 4 : Math.max(score(name, normalized), score(alias, normalized));
      return { item, name, rank: !dated || exact || item.year === dated[2] ? rank : 0 };
    })
    .filter(({ rank }) => rank)
    .sort((a, b) => b.rank - a.rank || a.name.length - b.name.length)
    .slice(0, 24)
    .map(({ item }) => item);
  return { items, unavailable };
}

export async function loadCatalogMovie(id, signal) {
  const local = blenderMovies.find((movie) => movie.id === id);
  if (local) return { ...local, tmdb_id: null, sourceName: "Blender Foundation", tags: ["Creative Commons"] };
  const pageId = catalogId(id, "wiki");
  if (!pageId) throw new Error("404: movie not found");
  const selected = wikiSelections.get(id) || seededMovie(id);
  const data = await getJson(wikipedia, "/w/api.php", {
    action: "query", prop: "description|pageprops|pageimages|extracts", ppprop: "wikibase_item",
    piprop: "thumbnail", pithumbsize: 320, exintro: 1, explaintext: 1, exsentences: 2,
    pageids: pageId, format: "json", formatversion: 2,
  }, signal).catch((error) => {
    if (!selected || signal?.aborted) throw error;
    return null;
  });
  const page = data?.query?.pages?.[0];
  if (data && (!page?.title || !isFilm(page.title, page.description || ""))) throw new Error("404: movie not found");
  const movie = page ? movieRecord(page.title, page.description) : { name: selected.name, year: selected.year };
  const entity = page?.pageprops?.wikibase_item;
  const facts = /^Q[1-9]\d*$/.test(entity || "") ? await getJson(wikidata, "/w/api.php", {
    action: "wbgetentities", ids: entity, props: "claims", format: "json",
  }, signal, 4_000).catch(() => null) : null;
  const claims = facts?.entities?.[entity]?.claims;
  const imdbId = claimValue(claims?.P345, /^tt\d+$/);
  const tmdbId = claimValue(claims?.P4947, /^\d+$/);
  return {
    ...movie, id, tmdb_id: tmdbId ? Number(tmdbId) : null, imdb_id: imdbId || null, backdrop: null,
    poster: wikiImage(page?.thumbnail?.source) || selected?.poster || null,
    overview: page?.extract?.trim() || page?.description || selected?.overview || "", tags: [],
    sourceName: "Wikipedia", sourceUrl: `${wikipedia}/?curid=${pageId}`,
  };
}

function claimValue(claims, pattern) {
  return (claims || []).filter((entry) => entry.rank !== "deprecated")
    .map((entry) => entry.mainsnak?.datavalue?.value).find((value) => pattern.test(value || "")) || null;
}

async function claim(entity, property, pattern, signal) {
  const facts = await getJson(wikidata, "/w/api.php", {
    action: "wbgetclaims", entity, property, format: "json",
  }, signal, 3_500).catch(() => null);
  return claimValue(facts?.claims?.[property], pattern);
}

async function tvTmdbId(imdbId, signal) {
  if (!/^tt\d+$/.test(imdbId || "")) return null;
  const lookup = await getJson(wikidata, "/w/api.php", {
    action: "query", list: "search", srsearch: `haswbstatement:P345=${imdbId}`,
    srnamespace: 0, srlimit: 2, format: "json",
  }, signal, 2_200).catch(() => null);
  const matches = lookup?.query?.search || [];
  if (matches.length !== 1 || !/^Q[1-9]\d*$/.test(matches[0].title || "")) return null;
  const externalId = await claim(matches[0].title, "P4983", /^\d+$/, signal);
  return externalId ? Number(externalId) : null;
}

export async function loadCatalogTv(id, signal) {
  const showId = catalogId(id, "tvmaze");
  if (!showId) throw new Error("404: TV show not found");
  const show = await getJson(tvmaze, `/shows/${showId}`, { embed: "episodes" }, signal);
  const seasons = new Map();
  for (const episode of show._embedded?.episodes || []) {
    if (!(episode.season > 0 && episode.number > 0)) continue;
    const rows = seasons.get(episode.season) || [];
    rows.push({ episode_number: episode.number, name: episode.name, air_date: episode.airdate || null });
    seasons.set(episode.season, rows);
  }
  const sourceUrl = show.url?.startsWith("https://www.tvmaze.com/shows/") ? show.url : "https://www.tvmaze.com/";
  const imdbId = show.externals?.imdb || null;
  return {
    id, name: show.name, year: show.premiered?.slice(0, 4) || null,
    tmdb_id: await tvTmdbId(imdbId, signal), imdb_id: imdbId, backdrop: null, poster: tvPoster(show), tags: show.genres || [],
    overview: show.summary?.replace(/<[^>]*>/g, "").trim() || "",
    seasons: Array.from(seasons, ([season_number, episodes]) => ({ season_number, episodes })),
    sourceName: "TVmaze", sourceUrl,
  };
}

async function popularMovies() {
  const date = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "/");
  const top = await getJson("https://wikimedia.org", `/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${date}`);
  const titles = (top.items?.[0]?.articles || []).map(({ article }) => article).filter((title) =>
    title !== "Main_Page" && !/^(?:Special|Wikipedia|Help|Portal|File|Category|Template|Talk):/i.test(title) && !title.includes("|")
  ).slice(0, 48);
  if (!titles.length) return [];
  const result = await getJson(wikipedia, "/w/api.php", {
    action: "query", prop: "description|pageimages", piprop: "thumbnail", pithumbsize: 240, pilimit: titles.length,
    titles: titles.join("|"), format: "json", formatversion: 2,
  });
  const pages = new Map((result.query?.pages || []).map((page) => [page.title, page]));
  return titles.map((title) => pages.get(title.replaceAll("_", " ")))
    .filter((page) => page && isFilm(page.title, page.description || ""))
    .slice(0, 12).map(wikiMovieItem);
}

async function onStreamingToday() {
  const date = new Date().toISOString().slice(0, 10);
  const locale = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale);
  const language = new Intl.DisplayNames("en", { type: "language" }).of(locale.language);
  const episodes = await getJson(tvmaze, "/schedule/web", { date });
  const shows = new Map();
  for (const episode of episodes) {
    const show = episode._embedded?.show;
    if (show?.name && show.type === "Scripted" && show.language === language && !shows.has(show.id)) {
      shows.set(show.id, show);
    }
  }
  return [...shows.values()].sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, 12).map(tvItem);
}

async function tmdbTrending(token) {
  if (!token) return [];
  const response = await requestTmdb("/trending/all/week", token);
  if (!response.ok) {
    await response.body?.cancel();
    return [];
  }
  const data = await response.json();
  return (data.results || []).filter((item) => !item.adult && (item.title || item.name) && (item.media_type === "movie" || item.media_type === "tv"))
    .map((item) => ({
      id: item.id, media_type: item.media_type, name: item.title || item.name,
      year: (item.release_date || item.first_air_date || "").slice(0, 4) || null,
      poster: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : null,
    }));
}

let discover;
export async function discoverCatalog(token = "", directory) {
  if (!discover || discover.token !== token || Date.now() >= discover.expires) {
    const result = Promise.allSettled([popularMovies(), onStreamingToday(), tmdbTrending(token)]).then(async ([movies, streaming, tmdb]) => ({
      sections: await addArtwork(discoverSections({
        movies: movies.status === "fulfilled" ? movies.value : [],
        streaming: streaming.status === "fulfilled" ? streaming.value : [],
        tmdb: tmdb.status === "fulfilled" ? tmdb.value : [],
      }), token, directory),
    }));
    discover = { result, token, expires: Date.now() + 15 * 60_000 };
  }
  return discover.result;
}

