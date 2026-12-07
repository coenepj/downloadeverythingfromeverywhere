import catalog from "./discover-data.json" with { type: "json" };

const seed = catalog.map(({ id, title, items }) => ({
  id, title, items: items.map(({ overview, ...card }) => card),
}));
const movieDetails = new Map(catalog.flatMap(({ items }) => items.filter((item) => item.media_type === "movie").map((item) => [item.id, item])));

export function seededMovie(id) {
  return movieDetails.get(id);
}

function identity(item) {
  const name = item.name.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return `${item.media_type}:${name}:${item.year || ""}`;
}

export function discoverSections({ movies = [], streaming = [], tmdb = [] } = {}) {
  const seen = new Set();
  const trending = [...tmdb, ...movies].filter((item) => {
    const key = identity(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 14);
  const art = new Map(trending.filter((item) => item.poster).map((item) => [identity(item), item.poster]));
  const shelves = art.size ? seed.map((shelf) => ({
    ...shelf, items: shelf.items.map((item) => ({ ...item, poster: item.poster || art.get(identity(item)) || null })),
  })) : [...seed];

  if (trending.length >= 4) shelves.splice(2, 0, { id: "trending", title: "Trending now", items: trending });
  if (streaming.length >= 4) shelves.push({ id: "streaming", title: "Streaming today", items: streaming });
  return shelves;
}
