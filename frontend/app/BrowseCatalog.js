"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  browseDefaults, browseFirstYear, browseGenres, browseLanguages, browseOptions, browseSorts,
} from "../../desktop-server/browse.mjs";
import { loadBrowse } from "../lib/tmdb-client.js";
import ResultList from "./ResultList.js";

function CatalogResults({ kind, options, artwork, autoPage }) {
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const nextPage = useRef(1);
  const pending = useRef(null);
  const moreButton = useRef(null);

  const loadNext = useCallback(async () => {
    const page = nextPage.current;
    if (!page || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError(null);
    try {
      const data = await loadBrowse(kind, options, page, controller.signal);
      if (controller.signal.aborted) return;
      setItems((existing) => {
        const seen = new Set(existing.map((item) => item.id));
        const added = [];
        for (const item of data.items) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          added.push(item);
        }
        return [...existing, ...added];
      });
      nextPage.current = data.nextPage;
      setHasMore(Boolean(data.nextPage));
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [kind, options]);

  useEffect(() => {
    loadNext();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [loadNext]);

  useEffect(() => {
    const button = moreButton.current;
    if (!autoPage || loading || error || !hasMore || !button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadNext();
    }, { rootMargin: "0px 0px 360px 0px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [autoPage, error, hasMore, loading, loadNext]);

  return (
    <>
      <ResultList items={items} artwork={artwork} showKind={false} catalog />
      {error ? <div className="catalog-pagination">
        {error.status === 401 ? <p className="status" role="status">
          Add or update your TMDB key in <a href="/settings#tmdb">Settings</a> to browse the catalog.
        </p> : <>
          <p className="status" role="status">The catalog could not be loaded.</p>
          <button type="button" onClick={loadNext}>Retry</button>
        </>}
      </div> : <div className="catalog-pagination">
        {loading && <p className="status" role="status">{items.length ? "Loading more titles…" : "Loading titles…"}</p>}
        {hasMore && (items.length > 0 || !loading) && <button ref={moreButton} type="button" onClick={loadNext} disabled={loading}>Load more</button>}
        {!hasMore && <p className="status" role="status">{items.length ? "End of the available catalog." : "No titles match these filters."}</p>}
      </div>}
    </>
  );
}

export default function BrowseCatalog({ kind, options, onChange, artwork, autoPage }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { sort, genre, year, language, rating } = options;
  const activeFilters = [genre, year, language, rating].filter(Boolean).length;
  const currentYear = new Date().getFullYear();

  return (
    <main className="browse-catalog" aria-label={kind === "movie" ? "Movie catalog" : "TV show catalog"}>
      <div className="catalog-toolbar">
        <div className="catalog-sort">
          <label htmlFor="catalog-sort">Sort by</label>
          <select id="catalog-sort" value={sort} onChange={(event) => onChange({ ...options, sort: event.target.value })}>
            {browseSorts.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </div>
        <button type="button" aria-expanded={filtersOpen} aria-controls="catalog-filters" onClick={() => setFiltersOpen((open) => !open)}>
          Filter by{activeFilters > 0 && ` (${activeFilters})`}
        </button>
      </div>
      {filtersOpen && <form id="catalog-filters" className="catalog-filters" key={[genre, year, language, rating].join(":")} onSubmit={(event) => {
        event.preventDefault();
        onChange(browseOptions(kind, { sort, ...Object.fromEntries(new FormData(event.currentTarget)) }));
      }}>
        <div className="catalog-filter-field">
          <label htmlFor="catalog-genre">Genre</label>
          <select id="catalog-genre" name="genre" defaultValue={genre}>
            <option value="">All genres</option>
            {browseGenres[kind].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <div className="catalog-filter-field">
          <label htmlFor="catalog-year">{kind === "movie" ? "Release year" : "First aired"}</label>
          <input id="catalog-year" name="year" type="number" inputMode="numeric" min={browseFirstYear} max={currentYear} defaultValue={year} placeholder="Any year" />
        </div>
        <div className="catalog-filter-field">
          <label htmlFor="catalog-language">Original language</label>
          <select id="catalog-language" name="language" defaultValue={language}>
            <option value="">Any language</option>
            {browseLanguages.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
        <div className="catalog-filter-field">
          <label htmlFor="catalog-rating">Minimum rating</label>
          <select id="catalog-rating" name="rating" defaultValue={rating}>
            <option value="">Any rating</option>
            {[6, 7, 8].map((value) => <option key={value} value={value}>{value} / 10</option>)}
          </select>
        </div>
        <div className="catalog-filter-actions">
          <button type="submit">Apply filters</button>
          <button type="button" onClick={(event) => {
            event.currentTarget.form.reset();
            onChange({ ...browseDefaults, sort });
          }}>Clear filters</button>
        </div>
      </form>}
      <CatalogResults key={JSON.stringify(options)} kind={kind} options={options} artwork={artwork} autoPage={autoPage} />
    </main>
  );
}
