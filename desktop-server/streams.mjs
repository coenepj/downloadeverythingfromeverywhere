const commons = "https://commons.wikimedia.org";
const archive = "https://archive.org";
const wikimediaFiles = "https://upload.wikimedia.org/wikipedia/commons/";
const cache = new Map();
const videoExtension = /\.(mp4|m4v|webm)$/i;
const excerpt = /\b(?:trailer|teaser|clip|extract|excerpt|keyframes?|comparison|seconds?|montage|opening|closing|sample|preview|pov|zoom in)\b/i;
const knownOpen = new Map([
  ["big buck bunny:2008", ["3/37/Big_Buck_Bunny_with_VTT_acid_test.webm", 360, 635]],
  ["elephants dream:2006", ["2/28/Elephants_Dream_(2006)_1080p24.webm", 1080, 658]],
  ["sintel:2010", ["transcoded/f/f1/Sintel_movie_4K.webm/Sintel_movie_4K.webm.480p.vp9.webm", 480, 888]],
  ["tears of steel:2012", ["transcoded/1/10/Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm/Tears_of_Steel_in_4k_-_Official_Blender_Foundation_release.webm.480p.vp9.webm", 480, 734]],
]);

function normalized(value) {
  return value.normalize("NFKD").toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function licensed(value) {
  return /^https?:\/\/(?:www\.)?creativecommons\.org\/(?:licenses\/by(?:-sa|-nc|-nc-sa|-nd|-nc-nd)?|publicdomain\/(?:mark|zero))\/\d+\.\d+(?:\/|$)/i.test(value || "");
}

function quote(value) {
  return `"${value.replace(/(["\\])/g, "\\$1")}"`;
}

async function json(origin, path, params, signal) {
  const url = new URL(path, origin);
  for (const [name, value] of Object.entries(params)) for (const part of [value].flat()) url.searchParams.append(name, part);
  const timeout = AbortSignal.timeout(7000);
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "DownloadEverythingFromEverywhere/1.5 (desktop public video lookup)" },
    signal: AbortSignal.any([signal, timeout]), redirect: "error" });
  if (!response.ok) { await response.body?.cancel(); throw Error(`Catalog returned ${response.status}`); }
  const data = await response.json();
  if (data.error) throw Error("Catalog lookup failed");
  return data;
}

function matches(name, query) {
  const label = normalized(name.replace(/^File:/i, "").replace(videoExtension, ""));
  if (label !== query.name && !label.startsWith(`${query.name} `)) return false;
  const tail = label.slice(query.name.length);
  if (excerpt.test(tail)) return false;
  if (query.episode) return new RegExp(`\\bs0*${query.season}\\s*e0*${query.episode}\\b`).test(tail);
  return tail.trim().split(/\s+/).every((word) => !word || /^(?:(?:18|19|20)\d{2}|\d{3,4}p|\d+k|\d+fps|uhd|hd|sd|full|movie|film|official|release|blender|foundation|alt|medium|small|remastered|stereo|webm|mp4)$/i.test(word));
}

function duration(value) {
  if (typeof value === "number") return value;
  if (!/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(value || "")) return 0;
  return value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

async function findCommons(query, signal) {
  const result = await json(commons, "/w/api.php", {
    action: "query", generator: "search", gsrsearch: `intitle:${quote(query.title)} filetype:video`, gsrnamespace: 6, gsrlimit: 16,
    prop: "imageinfo", iiprop: "url|mime|size|extmetadata", iiextmetadatafilter: "LicenseShortName|LicenseUrl|DateTimeOriginal",
    format: "json", formatversion: 2,
  }, signal);
  return (result.query?.pages || []).flatMap((page) => {
    const file = page.imageinfo?.[0];
    if (!file?.url?.startsWith(wikimediaFiles) || !videoExtension.test(file.url) || !matches(page.title, query) ||
      file.duration < query.minimum || !file.duration || !licensed(file.extmetadata?.LicenseUrl?.value)) return [];
    const year = /(?:18|19|20)\d{2}/.exec(file.extmetadata?.DateTimeOriginal?.value || "")?.[0];
    if (!query.episode && query.year && year && year !== query.year) return [];
    return [{ provider: "Wikimedia Commons", title: page.title.replace(/^File:/, "").replace(videoExtension, ""),
      url: file.url, seconds: file.duration, height: file.height, license: file.extmetadata.LicenseShortName?.value || "Creative Commons" }];
  });
}

async function findArchive(query, signal) {
  const edition = query.episode ? ` AND title:${quote(`S${String(query.season).padStart(2, "0")}E${String(query.episode).padStart(2, "0")}`)}` : "";
  const result = await json(archive, "/advancedsearch.php", {
    q: `mediatype:movies AND title:${quote(query.title)}${edition}`,
    "fl[]": ["identifier", "title", "year", "licenseurl", "collection", "creator"], rows: 28, output: "json",
  }, signal);
  const candidates = (result.response?.docs || []).filter((row) => {
    const collections = [row.collection || []].flat();
    const curated = collections.some((id) => ["prelinger", "usgovernmentfilms", "nasa"].includes(id));
    const known = knownOpen.has(`${query.name}:${query.year}`) && /\bblender (?:foundation|institute)\b/i.test([row.creator || []].flat().join(" "));
    return (curated || known) && /^[a-z\d_.-]+$/i.test(row.identifier || "") && typeof row.title === "string" && matches(row.title, query) &&
      (!query.year || !row.year || String(row.year) === query.year || query.episode) &&
      [row.licenseurl].flat().some((value) => licensed(value) && (!known || /\/licenses\/by\//i.test(value)));
  }).slice(0, 4);
  const results = await Promise.allSettled(candidates.map(async ({ identifier, title }) => {
    const item = await json(archive, `/metadata/${identifier}`, {}, signal);
    if (item.is_dark || item.metadata?.accessrestricteditem === "true") return [];
    const files = (item.files || []).filter((file) => typeof file.name === "string" && !file.private && !file.name.includes("/") &&
      videoExtension.test(file.name) && !excerpt.test(file.name) && duration(file.length) >= query.minimum)
      .sort((a, b) => Number(a.size) - Number(b.size)).slice(0, 1);
    return files.map((file) => ({ provider: "Internet Archive", title, url: `${archive}/download/${identifier}/${encodeURIComponent(file.name)}`,
      seconds: duration(file.length), height: Number(file.height) || null, license: "Creative Commons" }));
  }));
  if (results.length && results.every((entry) => entry.status === "rejected")) throw Error("Archive metadata unavailable");
  return results.flatMap((entry) => entry.status === "fulfilled" ? entry.value : []);
}

export async function findStreams({ title, year, season, episode }, signal) {
  const name = normalized(title);
  if (!name) return { sources: [], unavailable: [] };
  const key = JSON.stringify([name, year, season, episode]);
  const previous = cache.get(key);
  if (previous?.expires > Date.now()) return previous.data;
  const fallback = !episode && knownOpen.get(`${name}:${year}`);
  const query = { title, name, year, season, episode, minimum: fallback ? fallback[2] * 0.8 : 120 };
  const lookups = await Promise.allSettled([findCommons(query, signal), findArchive(query, signal)]);
  signal.throwIfAborted();
  const [publicVideos, archiveVideos] = lookups.map((entry) => entry.status === "fulfilled" ? entry.value : []);
  if (fallback && !publicVideos.some((item) => item.url === wikimediaFiles + fallback[0])) {
    publicVideos.unshift({ provider: "Wikimedia Commons", title, url: wikimediaFiles + fallback[0], height: fallback[1], seconds: fallback[2], license: "Blender Foundation · CC BY" });
  }
  const data = {
    sources: [...new Map([...publicVideos, ...archiveVideos].map((item) => [item.url, item])).values()]
      .sort((a, b) => Math.abs((a.height || 720) - 480) - Math.abs((b.height || 720) - 480)).slice(0, 12),
    unavailable: lookups.flatMap((entry, index) => entry.status === "rejected" ? [index === 0 ? "Wikimedia Commons" : "Internet Archive"] : []),
  };
  if (cache.size >= 100) cache.delete(cache.keys().next().value);
  cache.set(key, { data, expires: Date.now() + (data.unavailable.length ? 30_000 : 10 * 60_000) });
  return data;
}
