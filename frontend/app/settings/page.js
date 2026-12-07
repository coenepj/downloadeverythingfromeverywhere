import SiteHeader from "../SiteHeader.js";
import { readPreferences, readTmdbToken } from "../../../desktop-server/preferences.mjs";

export const metadata = { title: "Settings", robots: { index: false, follow: false } };

const notices = {
  preferences: "Preferences saved.",
  token: "TMDB token saved.",
  "removed-token": "TMDB token removed.",
  "invalid-token": "Enter the API Read Access Token shown in your TMDB account.",
  "invalid-preferences": "Choose a value for each preference and try again.",
};

export default async function Settings({ searchParams }) {
  const [params, prefs, token] = await Promise.all([searchParams, readPreferences(), readTmdbToken()]);
  const notice = params?.notice;
  return (
    <div id="wrap" className="settings-page">
      <SiteHeader settings />
      <main>
        <h1>Settings</h1>
        {Object.hasOwn(notices, notice || "") && <p className="settings-notice" role="status">{notices[notice]}</p>}
        <form className="preferences-form" action="/desktop/settings/preferences" method="post">
          <section className="settings-section" aria-labelledby="appearance-heading">
            <h2 id="appearance-heading">Appearance</h2>
            <div className="setting-row">
              <label htmlFor="setting-theme">Theme</label>
              <select id="setting-theme" name="theme" defaultValue={prefs.theme}>
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="system">Match Windows</option>
              </select>
            </div>
            <div className="setting-row">
              <label htmlFor="setting-density">Layout density</label>
              <select id="setting-density" name="density" defaultValue={prefs.density}>
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </div>
            <div className="setting-row">
              <label htmlFor="setting-artwork">Title artwork</label>
              <select id="setting-artwork" name="artwork" defaultValue={prefs.artwork}>
                <option value="show">Show posters</option>
                <option value="hide">Text only</option>
              </select>
            </div>
          </section>
          <section className="settings-section" aria-labelledby="search-heading">
            <h2 id="search-heading">Search</h2>
            <div className="setting-row">
              <label htmlFor="setting-search">Default search category</label>
              <select id="setting-search" name="searchScope" defaultValue={prefs.searchScope}>
                <option value="screen">Movies &amp; TV</option>
                <option value="anime">Anime</option>
              </select>
            </div>
          </section>
          <div className="settings-actions"><button type="submit" className="settings-save">Save changes</button><a href="/">Back to Discover</a></div>
        </form>
        <section className="settings-section settings-metadata" aria-labelledby="tmdb-heading">
          <h2 id="tmdb-heading">The Movie Database</h2>
          <p className="status">An optional TMDB token adds more artwork and trending titles.</p>
          <p className="status">{token.value && "A TMDB token is configured. "}<a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener noreferrer">Get a token</a></p>
          <form className="settings-token-form" action="/desktop/settings" method="post">
            <label htmlFor="tmdb-token">TMDB API key or Read Access Token</label>
            <input id="tmdb-token" name="token" type="password" required maxLength={4096} autoComplete="off" spellCheck={false} />
            <button type="submit">{token.stored ? "Replace token" : "Save token"}</button>
            {token.stored && <button type="submit" name="action" value="remove" formNoValidate>Remove token</button>}
          </form>
        </section>
      </main>
    </div>
  );
}
