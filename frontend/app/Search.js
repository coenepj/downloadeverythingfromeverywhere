"use client";

import { useEffect, useState } from "react";
import { loadDiscovery, searchTitles } from "../lib/tmdb-client.js";
import { loadAiringAnime } from "../lib/tenrai.js";
import animeSections from "../lib/anime-discover-data.json";
import { browseDefaults } from "../../desktop-server/browse.mjs";
import BrowseCatalog from "./BrowseCatalog.js";
import Discover from "./Discover.js";
import ResultList from "./ResultList.js";
import SiteHeader from "./SiteHeader.js";

const modes = [["all", "Discover"], ["movie", "Movies"], ["tv", "TV shows"]];

export default function Search({ initialSections, q, initialScope, defaultScope, artwork, initialBrowseMode, initialBrowseOptions }) {
  const [query, setQuery] = useState(q);
  const [scope, setScope] = useState(initialScope);
  const [result, setResult] = useState({ items: [], unavailable: [] });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(!!q);
  const [discovery, setDiscovery] = useState(null);
  const [airingAnime, setAiringAnime] = useState(null);
  const [browseMode, setBrowseMode] = useState(initialBrowseMode);
  const [browseSettings, setBrowseSettings] = useState(() => ({ [initialBrowseMode]: initialBrowseOptions }));
  const searched = Boolean(query.trim());
  const browsing = scope === "screen" && browseMode !== "all";
  const options = browseSettings[browseMode] || browseDefaults;

  useEffect(() => {
    if (searched || scope !== "screen" || browsing || discovery) return;
    const controller = new AbortController();
    loadDiscovery(controller.signal).then((data) => {
      if (!controller.signal.aborted) setDiscovery(data);
    }).catch(() => {});
    return () => controller.abort();
  }, [searched, scope, browsing, discovery]);

  useEffect(() => {
    if (searched || scope !== "anime" || airingAnime) return;
    const controller = new AbortController();
    loadAiringAnime(controller.signal).then((items) => {
      if (!controller.signal.aborted) setAiringAnime(items);
    }).catch(() => {});
    return () => controller.abort();
  }, [searched, scope, airingAnime]);

  useEffect(() => {
    const term = query.trim();
    const params = new URLSearchParams();
    if (term) params.set("q", term);
    if (scope !== defaultScope) params.set("scope", scope);
    if (browsing) {
      params.set("browse", browseMode);
      for (const [key, value] of Object.entries(options)) {
        if (value !== browseDefaults[key]) params.set(key, value);
      }
    }
    const path = params.size ? `/?${params}` : "/";
    if (location.pathname + location.search !== path) history.replaceState(history.state, "", path);
  }, [query, scope, defaultScope, browsing, browseMode, options]);

  useEffect(() => {
    const term = query.trim();
    setBusy(Boolean(term));
    setErr(null);
    if (!term) return;

    const controller = new AbortController();
    const signal = controller.signal;
    const id = setTimeout(() => {
      searchTitles(term, scope, signal)
        .then((r) => {
          if (!signal.aborted) setResult(r);
        })
        .catch(() => {
          if (!signal.aborted) setErr("Search is temporarily unavailable. Try again in a moment.");
        })
        .finally(() => {
          if (!signal.aborted) setBusy(false);
        });
    }, 300);
    return () => {
      controller.abort();
      clearTimeout(id);
    };
  }, [query, scope]);

  function changeBrowseOptions(next) {
    if (Object.keys(browseDefaults).every((key) => options[key] === next[key])) return;
    setBrowseSettings((current) => ({ ...current, [browseMode]: next }));
  }

  const animeShelves = airingAnime?.length
    ? [animeSections[0], { id: "airing-anime", title: "Airing now", items: airingAnime }, ...animeSections.slice(1)]
    : animeSections;
  const shelves = scope === "anime" ? animeShelves : (discovery?.sections || initialSections);

  return (
    <div id="wrap" className="discover-page">
      <SiteHeader home />

      <form className="search" role="search" action="/" method="get" onSubmit={(e) => e.preventDefault()}>
        <input
          type="text"
          name="q"
          placeholder={scope === "anime" ? "Search anime" : "Search movies and TV shows"}
          aria-label="Search titles"
          autoComplete="off"
          autoFocus
          spellCheck={false}
          maxLength={250}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Search category" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="screen">Movies &amp; TV</option>
          <option value="anime">Anime</option>
        </select>
      </form>

      {!searched && scope === "screen" && <nav className="discover-modes" aria-label="Browse by type">
        {modes.map(([value, label]) => (
          <button type="button" key={value} aria-pressed={browseMode === value} onClick={() => setBrowseMode(value)}>{label}</button>
        ))}
      </nav>}

      {searched ? (
        <>
          {err && <p className="status" role="status">{err}</p>}
          {!err && busy && <p className="status" role="status">Searching…</p>}
          {!err && !busy && result.unavailable.length > 0 && (
            <p className="status" role="status">{result.unavailable.length === 2
              ? "Movie and TV search are temporarily unavailable."
              : `The ${result.unavailable[0]} catalog is temporarily unavailable.`}</p>
          )}
          {!err && !busy && !result.items.length && !result.unavailable.length && <p className="status" role="status">No matches.</p>}
          {!err && !busy && <ResultList items={result.items} artwork={artwork} />}
        </>
      ) : browsing
        ? <BrowseCatalog key={browseMode} kind={browseMode} options={options} onChange={changeBrowseOptions} artwork={artwork} />
        : <Discover sections={shelves} scope={scope} artwork={artwork} />}
    </div>
  );
}
