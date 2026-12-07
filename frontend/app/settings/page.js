import SiteHeader from "../SiteHeader.js";
import { browseSorts } from "../../../desktop-server/browse.mjs";
import { readPreferences, readTmdbToken } from "../../../desktop-server/preferences.mjs";

export const metadata = { title: "Settings", robots: { index: false, follow: false } };

const preferenceNotices = {
  preferences: "Changes saved.",
  "reset-preferences": "Default preferences restored.",
  "invalid-preferences": "Choose a value for each preference and try again.",
};

const tmdbNotices = {
  token: "TMDB connection verified and saved.",
  "tested-token": "Your saved TMDB credential works.",
  "removed-token": "Saved TMDB credential removed.",
  "invalid-token": "Enter an API key or API Read Access Token from your TMDB account.",
  "rejected-token": "TMDB rejected that credential. Copy a valid API key or API Read Access Token and try again.",
  "tmdb-unavailable": "TMDB could not be reached. Try again in a moment.",
};

const sections = [
  { id: "appearance", title: "Appearance", items: [
    ["theme", "Theme", [["dark", "Dark"], ["light", "Light"], ["system", "Match system"]]],
    ["interfaceScale", "Interface scale", [["small", "Small"], ["normal", "Normal"], ["large", "Large"]]],
    ["density", "Layout density", [["comfortable", "Comfortable"], ["compact", "Compact"]]],
    ["artwork", "Title artwork", [["show", "Show posters"], ["hide", "Text only"]]],
    ["motion", "Motion", [["system", "Match system"], ["reduced", "Reduce motion"]], "Controls smooth scrolling on Discover."],
  ] },
  { id: "browse", title: "Startup and browsing", items: [
    ["searchScope", "Default search category", [["screen", "Movies & TV"], ["anime", "Anime"]]],
    ["startTab", "Movies & TV start page", [["all", "Discover"], ["movie", "Movies"], ["tv", "TV shows"]], "Applies when Movies & TV is selected on startup."],
    ["focusSearch", "Focus search on startup", [["on", "On"], ["off", "Off"]]],
    ["liveDiscover", "Live Discover rows", [["on", "On"], ["off", "Off"]], "Turn off for the built-in selection of titles."],
    ["catalogSort", "Default catalog sort", browseSorts],
    ["catalogPaging", "Load more catalog titles", [["auto", "Automatically"], ["manual", "When I click Load more"]]],
  ] },
  { id: "playback", title: "Playback", items: [
    ["playerVolume", "Starting volume", [["100", "100%"], ["75", "75%"], ["50", "50%"], ["25", "25%"], ["0", "Silent"]]],
  ] },
];

function Preference({ item, prefs }) {
  const [name, label, options, hint] = item;
  const id = `setting-${name}`;
  return (
    <div className="setting-row">
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && <p className="setting-hint" id={`${id}-hint`}>{hint}</p>}
      </div>
      <select id={id} name={name} defaultValue={prefs[name]} aria-describedby={hint ? `${id}-hint` : undefined}>
        {options.map(([value, title]) => <option value={value} key={value}>{title}</option>)}
      </select>
    </div>
  );
}

export default async function Settings({ searchParams }) {
  const [params, prefs, token] = await Promise.all([searchParams, readPreferences(), readTmdbToken()]);
  const notice = params?.notice || "";
  const hasToken = Boolean(token.value);
  return (
    <div id="wrap" className="settings-page">
      <SiteHeader settings />
      <main>
        <div className="settings-heading">
          <h1>Settings</h1>
          <a href="/">Back to home</a>
        </div>
        <nav className="settings-nav" aria-label="Settings sections">
          <a href="#tmdb">TMDB</a>
          {sections.map(({ id, title }) => <a key={id} href={`#${id}`}>{title}</a>)}
        </nav>
        {Object.hasOwn(preferenceNotices, notice) && <p className="settings-notice" role="status">{preferenceNotices[notice]}</p>}
        <section id="tmdb" className="settings-section settings-metadata" aria-labelledby="tmdb-heading">
          <div className="settings-section-heading">
            <h2 id="tmdb-heading">The Movie Database</h2>
            <span className="tmdb-status" data-configured={hasToken}>{hasToken ? "Configured" : "Setup optional"}</span>
          </div>
          <p className="setting-hint">Use your own TMDB API key or read access token for the full Movies &amp; TV catalog and more posters. The app saves it on this device.</p>
          <p className="setting-hint"><a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener noreferrer">Get a key from your TMDB account</a></p>
          {Object.hasOwn(tmdbNotices, notice) && <p className="settings-notice" role="status">{tmdbNotices[notice]}</p>}
          <form className="settings-token-form" action="/desktop/settings" method="post">
            <label htmlFor="tmdb-token">API key or API Read Access Token</label>
            <input id="tmdb-token" name="token" type="password" required maxLength={4096} autoComplete="off" spellCheck={false} />
            <button type="submit" className="settings-save">{hasToken ? "Verify & replace" : "Verify & save"}</button>
          </form>
          {hasToken && <form className="settings-token-actions" action="/desktop/settings" method="post">
            <button type="submit" name="action" value="test">Test connection</button>
            {token.stored && <button type="submit" name="action" value="remove">Remove key</button>}
          </form>}
        </section>
        <form className="preferences-form" action="/desktop/settings/preferences" method="post">
          {sections.map(({ id, title, items }) => (
            <section key={id} id={id} className="settings-section" aria-labelledby={`${id}-heading`}>
              <h2 id={`${id}-heading`}>{title}</h2>
              {items.map((item) => <Preference key={item[0]} item={item} prefs={prefs} />)}
            </section>
          ))}
          <div className="settings-actions">
            <button type="submit" className="settings-save">Save changes</button>
            <button type="submit" name="action" value="reset" formNoValidate>Restore defaults</button>
          </div>
        </form>
      </main>
    </div>
  );
}
