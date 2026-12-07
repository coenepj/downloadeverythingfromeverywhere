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
  const requestedMode = params?.browse === "movie" || params?.browse === "tv" ? params.browse : "all";
  const scope = params?.scope === "anime" || params?.scope === "screen" ? params.scope : requestedMode !== "all" ? "screen" : prefs.searchScope;
  const browseMode = scope === "screen" ? requestedMode : "all";
  const sections = q || scope === "anime" || browseMode !== "all" || prefs.artwork === "hide" ? discoverSections() :
    await addArtwork(discoverSections(), credential.value, process.env.DEFE_SETTINGS_DIR, false);
  return (
    <>
      {!q && browseMode === "all" && <JsonLd data={itemListJsonLd((scope === "anime" ? animeSections : sections)[0].items)} />}
      <Search initialSections={sections} q={q} initialScope={scope} defaultScope={prefs.searchScope} artwork={prefs.artwork === "show"}
        initialBrowseMode={browseMode} initialBrowseOptions={browseOptions(browseMode, params)} />
    </>
  );
}
