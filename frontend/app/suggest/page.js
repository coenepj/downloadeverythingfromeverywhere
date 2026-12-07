import SiteHeader from "../SiteHeader.js";
import { recentSuggestions } from "../../lib/desktop-suggestions.js";

export const metadata = { title: "suggest", robots: { index: false, follow: true } };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }) {
  const ok = String((await searchParams)?.ok || "") === "1";
  const hook = process.env.SUGGEST_WEBHOOK_URL;
  const local = !hook && process.env.DEFE_SETTINGS_DIR;
  const enabled = Boolean(hook || local);
  const suggestions = local ? await recentSuggestions(local) : [];
  return (
    <div id="wrap">
      <SiteHeader />
      {enabled ? (
        <form action="/api/suggest" method="post">
          {local && <p>Suggestions are saved on this PC.</p>}
          <p>
            <input name="title" aria-label="Title" placeholder="title" autoComplete="off" maxLength={256} />
          </p>
          <p>
            <textarea name="body" aria-label="Suggestion or issue" required placeholder="suggestion or issue" rows={8} maxLength={4096} />
          </p>
          <p>
            <button type="submit">submit</button>
          </p>
        </form>
      ) : (
        <p>suggestions are disabled on this instance.</p>
      )}
      {enabled && ok ? <p role="status">{local ? "Suggestion saved." : "Suggestion sent."}</p> : null}
      {suggestions.length > 0 && (
        <section aria-label="Saved suggestions">
          <h2>Saved suggestions</h2>
          {suggestions.map((suggestion, index) => (
            <div className="panel" key={`${suggestion.created}-${index}`}>
              {suggestion.title && <strong>{suggestion.title}</strong>}
              <p>{suggestion.body}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
