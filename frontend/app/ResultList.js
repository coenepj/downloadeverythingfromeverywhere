import { isBlocked } from "../lib/blocked.js";

export default function ResultList({ items, artwork, shelf = false, catalog = false, showKind = true, listRef, id }) {
  if (!items.length) return null;
  const layout = shelf ? "shelf-results" : catalog ? "catalog-results" : "search-results";
  return (
    <ul id={id} ref={listRef} className={`results ${layout}`}>
      {items.map((item) => {
        const route = item.media_type === "movie" ? "m" : item.media_type === "anime" ? "a" : "s";
        const blocked = isBlocked(route, item.id);
        const kind = item.media_type === "movie" ? "Movie" : item.media_type === "anime" ? "Anime" : "TV show";
        const content = (
          <>
            {artwork && item.poster ? (
              <img src={item.poster} alt="" width={56} height={84} loading="lazy" onError={(event) => { event.currentTarget.hidden = true; }} />
            ) : null}
            <span className="result-info">
              <span className="name">{item.name}{item.year ? ` (${item.year})` : ""}</span>
              {showKind && <span className="meta">{kind}</span>}
              {catalog && item.rating != null && <span className="meta">{item.rating.toFixed(1)} / 10</span>}
            </span>
          </>
        );
        return (
          <li key={`${item.media_type}-${item.id}`}>
            {blocked ? <div className="result-card blocked">{content}</div> : (
              <a href={`/${route}/${item.id}`} className="result-card">{content}</a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
