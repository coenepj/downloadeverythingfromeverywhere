"use client";

import { useEffect, useRef, useState } from "react";
import ResultList from "./ResultList.js";

function Shelf({ shelf, items, artwork, showKind }) {
  const viewport = useRef(null);
  const [edges, setEdges] = useState(0);
  const titleId = `shelf-${shelf.id}`;
  const listId = `${titleId}-titles`;

  useEffect(() => {
    const list = viewport.current;
    const update = () => {
      const start = list.scrollLeft > 2;
      const end = list.scrollLeft + list.clientWidth < list.scrollWidth - 2;
      setEdges((start ? 1 : 0) | (end ? 2 : 0));
    };
    const observer = new ResizeObserver(update);
    observer.observe(list);
    update();
    list.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", update);
    };
  }, [items.length]);

  function move(direction) {
    const list = viewport.current;
    const cardWidth = list.firstElementChild?.offsetWidth || 100;
    list.scrollBy({ left: direction * Math.max(cardWidth, list.clientWidth - cardWidth) });
  }

  return (
    <section className="discover-shelf" aria-labelledby={titleId}>
      <div className="shelf-heading">
        <h2 id={titleId}>{shelf.title}</h2>
        {edges > 0 && <div className="shelf-controls">
          <button type="button" aria-controls={listId} aria-label={`Previous titles in ${shelf.title}`} disabled={!(edges & 1)} onClick={() => move(-1)}>‹</button>
          <button type="button" aria-controls={listId} aria-label={`Next titles in ${shelf.title}`} disabled={!(edges & 2)} onClick={() => move(1)}>›</button>
        </div>}
      </div>
      <ResultList id={listId} listRef={viewport} items={items} artwork={artwork} showKind={showKind} shelf />
    </section>
  );
}

export default function Discover({ sections, scope, artwork }) {
  const anime = scope === "anime";
  const hasTmdb = !anime && sections.some(({ items }) => items.some((item) => typeof item.id === "number" || item.poster?.startsWith("https://image.tmdb.org/")));
  return (
    <main className={`discover${anime ? " anime-discover" : ""}`}>
      {sections.map((shelf) => shelf.items.length > 0 && (
        <Shelf key={shelf.id} shelf={shelf} items={shelf.items} artwork={artwork} showKind={!anime} />
      ))}
      <p className="discover-credits">
        Title information from {anime ? <a href="https://myanimelist.net/" target="_blank" rel="noreferrer">MyAnimeList</a> : <>
          <a href="https://en.wikipedia.org/" target="_blank" rel="noreferrer">Wikipedia</a> · <a href="https://www.tvmaze.com/" target="_blank" rel="noreferrer">TVmaze</a>
          {hasTmdb && <> · Uses the <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">TMDB API</a> without endorsement.</>}
        </>}
      </p>
    </main>
  );
}
