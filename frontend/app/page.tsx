import Search from "./Search";
import JsonLd from "./JsonLd";
import { HOME_TITLE, itemListJsonLd, socialMeta, SITE_DESC } from "../lib/seo.js";
import { discoverSections } from "../../desktop-server/discover.mjs";
import { readPreferences, readTmdbToken } from "../../desktop-server/preferences.mjs";
import { addArtwork } from "../../desktop-server/artwork.mjs";
import animeSections from "../lib/anime-discover-data.json";
import { browseOptions } from "../../desktop-server/browse.mjs";

export const revalidate = 0;

export async function generateMetadata({ searchParams }) {
  const q = String((await searchParams)?.q || "").trim();
  const meta = socialMeta({
    title: { absolute: HOME_TITLE },
    description: SITE_DESC,
    path: "/",
  });
  if (q) return { ...meta, robots: { index: false, follow: true } };
  return meta;
}

export default async function Home({ searchParams }) {
  const [params, prefs, credential] = await Promise.all([searchParams, readPreferences(), readTmdbToken()]);
  const q = String(params?.q || "").trim().slice(0, 250);
  const requestedMode = ["all", "movie", "tv"].includes(params?.browse) ? params.browse : null;
  const scope = params?.scope === "anime" || params?.scope === "screen" ? params.scope : requestedMode ? "screen" : prefs.searchScope;
  const browseMode = requestedMode ?? prefs.startTab;
  const discovering = scope === "anime" || browseMode === "all";
  const sections = q || scope === "anime" || !discovering || prefs.artwork === "hide" ? discoverSections() :
    await addArtwork(discoverSections(), credential.value, process.env.DEFE_SETTINGS_DIR, false);
  return (
    <>
      {!q && discovering && <JsonLd data={itemListJsonLd((scope === "anime" ? animeSections : sections)[0].items)} />}
      <Search initialSections={sections} q={q} initialScope={scope} defaultScope={prefs.searchScope} artwork={prefs.artwork === "show"}
        tmdbConfigured={Boolean(credential.value)} focusSearch={prefs.focusSearch === "on"} liveDiscover={prefs.liveDiscover === "on"}
        autoPage={prefs.catalogPaging === "auto"} defaultBrowseMode={prefs.startTab} defaultSort={prefs.catalogSort}
        initialBrowseMode={browseMode} initialBrowseOptions={browseOptions(browseMode, { sort: prefs.catalogSort, ...params })} />
    </>
  );
}
