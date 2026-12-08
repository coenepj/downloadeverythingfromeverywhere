import screenShelves from "../../desktop-server/discover-data.json";
import animeShelves from "../../frontend/lib/anime-discover-data.json";
import { browseDefaults, browseGenres, browseOptions, browseSorts, tmdbBrowseParams } from "../../desktop-server/browse.mjs";
import { requestTmdb } from "../../desktop-server/tmdb-request.mjs";
import { isBlocked } from "../../frontend/lib/blocked.js";

const appKey = "defe-browser-settings";
const defaults = { theme: "Dark", density: "Comfortable", artwork: "show", volume: "1", token: "" };
const kinds = { movie: "Movie", tv: "TV show", anime: "Anime" };

const openFilms = [
  ["Big Buck Bunny", "2008", "3/37/Big_Buck_Bunny_with_VTT_acid_test.webm", "Big_Buck_Bunny_with_VTT_acid_test.webm"],
  ["Sintel", "2010", "transcoded/f/f1/Sintel_movie_4K.webm/Sintel_movie_4K.webm.480p.vp9.webm", "Sintel_movie_4K.webm"],
  ["Tears of Steel", "2012", "transcoded/1/10/Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm/Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm.480p.vp9.webm", "Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm"],
].map(([name, year, path, file]) => ({
  id: file, name, year, media_type: "movie", overview: "An open film from the Blender Foundation.",
  videoUrl: `https://upload.wikimedia.org/wikipedia/commons/${path}`,
  source: `https://commons.wikimedia.org/wiki/File:${file}`,
}));

const get = (id) => document.getElementById(id);
const catalog = get("catalog");
const search = get("query");
const settings = get("settings");
const preferences = get("preferences");
const details = get("details");
const player = get("player");
const video = get("video");
const tabButtons = [...get("views").querySelectorAll("button")];
const starterTitles = {
  movie: [...screenShelves.flatMap(({ items }) => items.filter((item) => item.media_type === "movie")), ...openFilms],
  tv: screenShelves.flatMap(({ items }) => items.filter((item) => item.media_type === "tv")),
  anime: animeShelves.flatMap(({ items }) => items),
};

let prefs = readSettings();
let mode = "all";
let term = "";
let options = { ...browseDefaults };
let pending;
let localVideo;

function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(appKey));
    return {
      theme: ["Dark", "Light", "System"].includes(saved?.theme) ? saved.theme : defaults.theme,
      density: ["Comfortable", "Compact"].includes(saved?.density) ? saved.density : defaults.density,
      artwork: saved?.artwork === "hide" ? "hide" : defaults.artwork,
      volume: ["1", ".75", ".5", ".25", "0"].includes(saved?.volume) ? saved.volume : defaults.volume,
      token: credentialFormat(saved?.token) ? saved.token : "",
    };
  } catch { return { ...defaults }; }
}

function credentialFormat(value) {
  return typeof value === "string" && /^[A-Za-z0-9._~-]{20,4096}$/.test(value);
}

function applySettings() {
  document.documentElement.dataset.theme = prefs.theme.toLowerCase();
  document.documentElement.dataset.density = prefs.density.toLowerCase();
  get("tmdb-setup").hidden = Boolean(prefs.token);
}

function saveSettings() {
  applySettings();
  try { localStorage.setItem(appKey, JSON.stringify(prefs)); return true; }
  catch { return false; }
}

function create(tag, text = "", className = "") {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

function unique(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = `${item.media_type}:${item.name.toLowerCase()}:${item.year || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function title(item) {
  return item.name + (item.year && !item.name.endsWith(`(${item.year})`) ? ` (${item.year})` : "");
}

function cards(items, style) {
  const list = create("ul", "", `results ${style}-results`);
  for (const item of unique(items)) {
    const card = create("button", "", "result-card");
    card.type = "button";
    const poster = prefs.artwork === "show" && https(item.poster);
    if (poster) {
      const img = create("img");
      img.alt = "";
      img.loading = "lazy";
      img.src = poster;
      img.addEventListener("error", () => { img.hidden = true; });
      card.append(img);
    }
    const text = create("span", "", "result-info");
    text.append(create("span", title(item), "name"), create("span", kinds[item.media_type], "meta"));
    card.append(text);
    card.addEventListener("click", () => showDetails(item));
    const li = create("li");
    li.append(card);
    list.append(li);
  }
  return list;
}

function shelf({ title: name, items }) {
  const section = create("section", "", "discover-shelf");
  const header = create("div", "", "shelf-heading");
  const arrows = create("div", "", "shelf-controls");
  const list = cards(items, "shelf");
  for (const [direction, symbol, label] of [[-1, "‹", "Previous"], [1, "›", "Next"]]) {
    const button = create("button", symbol);
    button.type = "button";
    button.setAttribute("aria-label", `${label} titles in ${name}`);
    button.addEventListener("click", () => list.scrollBy({ left: direction * list.clientWidth * .9 }));
    arrows.append(button);
  }
  header.append(create("h2", name), arrows);
  section.append(header, list);
  return section;
}

function providerPage(item) {
  if (item.source) return https(item.source);
  const id = String(item.id);
  if (id.startsWith("wiki-")) return `https://en.wikipedia.org/?curid=${encodeURIComponent(id.slice(5))}`;
  if (id.startsWith("tvmaze-")) return `https://www.tvmaze.com/shows/${encodeURIComponent(id.slice(7))}`;
  if (item.media_type === "anime") return `https://myanimelist.net/anime/${encodeURIComponent(id)}`;
  return `https://www.themoviedb.org/${item.media_type}/${encodeURIComponent(id)}`;
}

function showDetails(item) {
  get("detail-title").textContent = title(item);
  const content = get("detail-content");
  content.replaceChildren();
  if (item.overview) content.append(create("p", item.overview));
  const actions = create("div", "", "detail-actions");
  const film = item.videoUrl ? item : openFilms.find((entry) => entry.name.toLowerCase() === item.name.toLowerCase() && entry.year === item.year);
  if (film) {
    const play = create("button", "Play in browser", "settings-save");
    play.type = "button";
    play.addEventListener("click", () => {
      details.close();
      player.showModal();
      playVideo(film.videoUrl, title(film));
    });
    actions.append(play);
    const attribution = create("a", "Video source and license");
    attribution.href = film.source;
    attribution.target = "_blank";
    attribution.rel = "noreferrer";
    actions.append(attribution);
  }
  if (!item.videoUrl) {
    const link = create("a", "View title information");
    link.href = providerPage(item);
    link.target = "_blank";
    link.rel = "noreferrer";
    actions.append(link);
  }
  content.append(actions);
  details.showModal();
}

async function json(response) {
  const remote = await response;
  if (!remote.ok) throw new Error(String(remote.status));
  return remote.json();
}

function publicJson(base, params, signal) {
  const url = new URL(base);
  url.search = new URLSearchParams(params);
  return json(fetch(url, { signal, credentials: "omit" }));
}

function tmdbItem(row, kind) {
  const name = kind === "tv" ? row.name : row.title;
  if (!name || row.adult || !Number.isInteger(row.id) || isBlocked(kind === "tv" ? "s" : "m", row.id)) return [];
  return [{
    id: row.id, name, media_type: kind, year: (row.release_date || row.first_air_date || "").slice(0, 4),
    poster: row.poster_path?.startsWith("/") ? `https://image.tmdb.org/t/p/w342${row.poster_path}` : null,
    overview: row.overview,
  }];
}

async function animeSearch(query, signal) {
  const data = await publicJson("https://api.tenrai.org/v1/anime", { q: query, limit: 20, sfw: "true" }, signal);
  return (data.data || []).filter((row) => row.mal_id && (row.title_english || row.title)).map((row) => ({
    id: row.mal_id, name: row.title_english || row.title, media_type: "anime",
    year: String(row.year || row.aired?.prop?.from?.year || ""), poster: row.images?.jpg?.image_url, overview: row.synopsis,
  }));
}

async function tvSearch(query, signal) {
  const rows = await publicJson("https://api.tvmaze.com/search/shows", { q: query }, signal);
  return rows.filter(({ show }) => show?.name).map(({ show }) => ({
    id: `tvmaze-${show.id}`, name: show.name, media_type: "tv",
    year: show.premiered?.slice(0, 4), poster: show.image?.medium,
    overview: [show.type, ...show.genres].filter(Boolean).join(" · "),
  }));
}

async function movieSearch(query, signal) {
  const data = await publicJson("https://en.wikipedia.org/w/api.php", {
    action: "query", origin: "*", format: "json", formatversion: "2",
    generator: "search", gsrlimit: "16", gsrsearch: `${query} film`, prop: "pageimages|extracts",
    pithumbsize: "300", exintro: "1", explaintext: "1", exchars: "420", exlimit: "max",
  }, signal);
  if (data.error) throw new Error("Wikipedia search failed.");
  return (data.query?.pages || []).filter((page) => /\bfilms?\b/i.test(page.extract || page.title) && !/^list of\b/i.test(page.title))
    .sort((a, b) => a.index - b.index).map((page) => ({
      id: `wiki-${page.pageid}`, name: page.title, media_type: "movie", poster: page.thumbnail?.source, overview: page.extract,
    }));
}

async function searchCatalog(signal) {
  const query = term;
  const kind = mode;
  const selected = kind === "all" ? ["movie", "tv"] : [kind];
  const tokens = query.toLowerCase().split(/\s+/);
  const starter = selected.flatMap((type) => starterTitles[type]).filter((item) => tokens.every((part) => title(item).toLowerCase().includes(part)));
  const status = create("p", "Searching…", "status");
  status.setAttribute("role", "status");
  catalog.append(status, cards(starter, "search"));
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  let results;
  if (prefs.token && kind !== "anime") {
    try {
      const data = await json(requestTmdb("/search/multi", prefs.token, { query, include_adult: "false" }, timeout));
      results = (data.results || []).flatMap((row) => selected.includes(row.media_type) ? tmdbItem(row, row.media_type) : []);
    } catch {}
  }
  if (!results?.length && !signal.aborted) {
    const lookups = { movie: movieSearch, tv: tvSearch, anime: animeSearch };
    const responses = await Promise.allSettled(selected.map((type) => lookups[type](query, timeout)));
    results = responses.flatMap((response) => response.status === "fulfilled" ? response.value : []);
    if (responses.every((response) => response.status === "rejected")) {
      status.textContent = starter.length ? "Showing built-in matches. Live search is unavailable." : "Live search is unavailable. Try again in a moment.";
      return;
    }
  }
  if (signal.aborted) return;
  const items = unique([...starter, ...(results || [])]);
  catalog.replaceChildren(items.length ? cards(items, "search") : create("p", "No matches.", "status"));
}

function filterField(label, field, key) {
  const wrapper = create("label", label);
  field.value = options[key];
  field.addEventListener("change", () => {
    options = browseOptions(mode, { ...options, [key]: field.value });
    render();
    const control = catalog.querySelector(`[name="${key}"]`);
    control?.focus();
  });
  field.name = key;
  wrapper.append(field);
  return wrapper;
}

function choices(values) {
  const select = create("select");
  for (const [value, label] of values) select.add(new Option(label, value));
  return select;
}

function localCatalog(kind) {
  const items = unique(starterTitles[kind]).filter((item) => !options.year || item.year === options.year);
  if (options.sort === "title") items.sort((a, b) => a.name.localeCompare(b.name));
  if (options.sort === "newest") items.sort((a, b) => (b.year || "").localeCompare(a.year || ""));
  if (options.sort === "oldest") items.sort((a, b) => (a.year || "").localeCompare(b.year || ""));
  return items.length ? cards(items, "catalog") : create("p", "No titles match.", "status");
}

function browseCatalog(signal) {
  const kind = mode;
  const controls = create("div", "", "browser-catalog-tools");
  const year = create("input");
  year.type = "number";
  year.placeholder = "Any year";
  year.min = "1870";
  year.max = String(new Date().getFullYear());
  const sorts = prefs.token ? browseSorts : browseSorts.filter(([id]) => id !== "rated");
  controls.append(filterField("Sort by", choices(sorts), "sort"), filterField("Release year", year, "year"));
  if (prefs.token) controls.append(filterField("Genre", choices([["", "All genres"], ...browseGenres[kind]]), "genre"));
  catalog.append(controls);
  if (!prefs.token) {
    catalog.append(localCatalog(kind));
    return;
  }

  const filters = options;
  const results = create("div");
  const status = create("p", "", "status");
  status.setAttribute("role", "status");
  const more = create("button", "Load more");
  more.type = "button";
  more.hidden = true;
  catalog.append(results, status, more);
  let page = 1;
  let entries = [];
  async function next() {
    more.disabled = true;
    status.textContent = page === 1 ? "Loading titles…" : "Loading more titles…";
    try {
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
      const data = await json(requestTmdb(`/discover/${kind}`, prefs.token, tmdbBrowseParams(kind, page, filters), timeout));
      if (signal.aborted) return;
      entries = unique([...entries, ...(data.results || []).flatMap((row) => tmdbItem(row, kind))]);
      results.replaceChildren(cards(entries, "catalog"));
      more.hidden = page >= Math.min(data.total_pages, 500);
      more.textContent = "Load more";
      status.textContent = entries.length ? "" : "No titles match these filters.";
      page++;
    } catch (error) {
      if (signal.aborted) return;
      status.textContent = error.message === "401" ? "Check your TMDB key in Settings." : "TMDB could not be reached.";
      if (!entries.length && !filters.genre) results.replaceChildren(localCatalog(kind));
      more.hidden = false;
      more.textContent = "Retry";
    } finally { more.disabled = false; }
  }
  more.addEventListener("click", next);
  next();
}

function render() {
  pending?.abort();
  pending = new AbortController();
  catalog.replaceChildren();
  get("clear-search").hidden = !term;
  if (term) searchCatalog(pending.signal);
  else if (mode === "movie" || mode === "tv") browseCatalog(pending.signal);
  else {
    const rows = mode === "anime" ? animeShelves : [...screenShelves.slice(0, 2), { title: "Open films", items: openFilms }, ...screenShelves.slice(2)];
    catalog.append(...rows.map(shelf));
  }
}

function showSettings() {
  for (const key of ["theme", "density", "artwork", "volume"]) preferences.elements[key].value = prefs[key];
  get("token").value = "";
  get("credential-state").textContent = prefs.token ? "TMDB key configured. Enter a new credential to replace it." : "Use your own key or read access token. The browser saves it for this file.";
  get("remove-token").hidden = !prefs.token;
  get("settings-status").textContent = "";
  settings.showModal();
}

function stopVideo() {
  video.pause();
  video.removeAttribute("src");
  video.load();
  video.hidden = true;
  if (localVideo) URL.revokeObjectURL(localVideo);
  localVideo = null;
}

function playVideo(url, name, file = false) {
  stopVideo();
  if (file) localVideo = url;
  get("player-title").textContent = name;
  get("player-status").textContent = "";
  video.src = url;
  video.volume = Number(prefs.volume);
  video.hidden = false;
  video.play().catch(() => {});
}

get("search").addEventListener("submit", (event) => {
  event.preventDefault();
  term = search.value.trim();
  render();
});
get("search").addEventListener("reset", () => { term = ""; render(); });
for (const button of tabButtons) button.addEventListener("click", () => {
  mode = button.dataset.view;
  options = { ...browseDefaults };
  for (const tab of tabButtons) tab.setAttribute("aria-pressed", String(tab === button));
  search.placeholder = mode === "anime" ? "Search anime" : mode === "movie" ? "Search movies" : mode === "tv" ? "Search TV shows" : "Search movies and TV shows";
  render();
});
for (const dialog of [settings, details, player]) dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
get("open-settings").addEventListener("click", showSettings);
get("setup-tmdb").addEventListener("click", showSettings);
preferences.addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(preferences));
  const token = values.token.trim();
  const status = get("settings-status");
  const save = preferences.querySelector('button[type="submit"]');
  save.disabled = true;
  try {
    if (token) {
      if (!credentialFormat(token)) { status.textContent = "Enter a valid TMDB API key or read access token."; return; }
      status.textContent = "Checking your key…";
      await json(requestTmdb("/configuration", token));
    }
    prefs = { ...values, token: token || prefs.token };
    const stored = saveSettings();
    settings.close();
    render();
    if (!stored) catalog.prepend(create("p", "Changes apply for this session. Browser storage is unavailable.", "status"));
  } catch (error) {
    status.textContent = ["401", "403"].includes(error.message) ? "TMDB rejected that credential." : "Could not connect to TMDB. Try again in a moment.";
  } finally { save.disabled = false; }
});
get("remove-token").addEventListener("click", () => {
  prefs.token = "";
  saveSettings();
  settings.close();
  render();
});
get("open-player").addEventListener("click", () => player.showModal());
get("video-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const url = https(get("video-url").value);
  if (url) playVideo(url, "Video from URL");
  else get("player-status").textContent = "Enter a direct HTTPS video URL.";
});
get("video-file").addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) playVideo(URL.createObjectURL(file), file.name, true);
});
video.addEventListener("error", () => {
  if (video.hasAttribute("src")) get("player-status").textContent = "This video could not be opened. Try a compatible MP4 or WebM file.";
});
player.addEventListener("close", () => {
  stopVideo();
  get("video-form").reset();
  get("video-file").value = "";
  get("player-title").textContent = "Open video";
  get("player-status").textContent = "";
});
applySettings();
render();
