"use client";

import { createContext } from "react";
import { isSemiDirectLink, isTelegramLink } from "../lib/scrapers/_rank.js";
import { groupDownloadLinks, matchesPlaybackTitle } from "../lib/scrapers/_tags.js";

export const Playback = createContext(null);
export const SourceAccess = createContext(null);

let playbackSession = 0;

export function playbackRequest(sources, automatic = false) {
  return { sources, automatic, session: ++playbackSession, index: 0, attempt: 0 };
}

export function playableHosters(group) {
  return group.hosters.flatMap((hoster) => {
    const url = videoUrl(hoster.url);
    return url && !isSemiDirectLink(hoster.url) && !isTelegramLink(hoster.url) ? [{ url, label: hoster.label }] : [];
  });
}

const excerpt = /(?:^|[^a-z\d])(?:sample|trailer|teaser|clip|excerpt|preview)(?:[^a-z\d]|$)/i;

export function rankedMovieSources(rows, movie, publicSources = []) {
  const choices = new Map();
  const year = String(movie.year || "");

  function add(url, label, height, tags) {
    const quality = height >= 2160 ? 41 : height >= 1080 ? 31 : height >= 720 ? 22 : height >= 480 ? 13 : 5;
    let rank = quality + (/\.(?:mp4|m4v|webm)$/i.test(url.pathname) ? 8 : 0);
    if (tags.includes("x264")) rank += 4;
    if (tags.includes("x265")) rank -= 8;
    if (tags.includes("DV") || tags.includes("REMUX")) rank -= 6;
    const size = tags.map((tag) => /^(\d+(?:\.\d+)?)(GB|MB)$/i.exec(tag)).find(Boolean);
    if (size) {
      const gigabytes = Number(size[1]) / (size[2].toUpperCase() === "MB" ? 1024 : 1);
      if (gigabytes > 2) rank -= Math.min(25, 5 * Math.log2(gigabytes / 2));
    }
    const existing = choices.get(url.href);
    if (!existing || rank > existing.rank) choices.set(url.href, { url: url.href, label, rank });
  }

  for (const group of groupDownloadLinks(rows)) {
    const matched = [movie.name, movie.query].some((title) => title && matchesPlaybackTitle(group, { title, year }));
    if (!matched || excerpt.test(group.name.slice(group.name.indexOf(year) + year.length))) continue;
    const height = Number.parseInt(group.tags.find((tag) => /^\d{3,4}p$/i.test(tag)), 10) || 0;
    for (const { url } of playableHosters(group)) {
      if (!excerpt.test(url.pathname.split("/").pop())) add(url, `${group.name} · ${url.hostname}`, height, group.tags);
    }
  }
  for (const source of publicSources) {
    const url = videoUrl(source.url);
    if (url) add(url, [source.provider, source.height && `${source.height}p`].filter(Boolean).join(" · "), source.height, []);
  }
  return [...choices.values()].sort((a, b) => b.rank - a.rank).slice(0, 10);
}

export function videoUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname;
    if (url.protocol !== "https:" || url.username || url.password || !host.includes(".") ||
        host.includes(":") || /^[\d.]+$/.test(host) || /\.(?:localhost|local|internal)\.?$/i.test(host) ||
        !/\.(?:mp4|m4v|webm|mkv|ogv)$/i.test(decodeURIComponent(url.pathname))) return null;
    return url;
  } catch {
    return null;
  }
}
