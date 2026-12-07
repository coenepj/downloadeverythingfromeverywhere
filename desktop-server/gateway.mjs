import { createServer, request } from "node:http";
import { Readable } from "node:stream";
import { discoverCatalog, loadCatalogMovie, loadCatalogTv, searchCatalog } from "./catalog.mjs";
import { normalizeTmdbToken, readTmdbToken, removeTmdbToken, resetPreferences, savePreferences, saveTmdbToken } from "./preferences.mjs";
import { requestTmdb } from "./tmdb-request.mjs";
import { browseOptions, browsePageLimit, tmdbBrowseParams } from "./browse.mjs";
import { findStreams } from "./streams.mjs";
import { prepareDownload, sendDownload } from "./downloads.mjs";

const loopback = "127.0.0.1";
const [port, frontendPort, scrapePort] = process.argv.slice(2, 5).map(Number);
const settingsDir = process.argv[5];
if (![port, frontendPort, scrapePort].every((value) => Number.isInteger(value) && value > 0 && value < 65536)
    || new Set([port, frontendPort, scrapePort]).size !== 3 || !settingsDir) {
  throw new Error("Expected three distinct local ports and a settings directory.");
}

const host = `${loopback}:${port}`;
const origin = `http://${host}`;
const scrapePaths = new Map([
  ["/desktop/scrape", ["POST", "/"]],
  ["/desktop/scrape/queue", ["GET", "/queue"]],
  ["/desktop/scrape/health", ["GET", "/health"]],
]);
const hopByHop = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];

function response(res, status, body, type = "text/plain; charset=utf-8", extra = {}) {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  });
  res.end(body);
}

function copyHeaders(incoming) {
  const headers = { ...incoming };
  const namedByConnection = (headers.connection || "").split(",").map((name) => name.trim().toLowerCase());
  for (const name of [...hopByHop, ...namedByConnection]) delete headers[name];
  return headers;
}

function proxy(req, res, targetPort, path, scrape = false) {
  const headers = copyHeaders(req.headers);
  if (scrape) {
    delete headers.authorization;
    delete headers.cookie;
    headers.host = `${loopback}:${targetPort}`;
  }
  const upstream = request({ hostname: loopback, port: targetPort, path, method: req.method, headers }, (remote) => {
    res.writeHead(remote.statusCode, copyHeaders(remote.headers));
    remote.on("error", () => res.destroy());
    remote.pipe(res);
  });
  upstream.on("error", () => {
    if (res.destroyed) return;
    if (res.headersSent) res.destroy();
    else response(res, 502, "The local application service is unavailable.");
  });
  req.on("aborted", () => upstream.destroy());
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
}

function settingsRedirect(res, notice, section = "") {
  const query = notice ? `?notice=${notice}` : "";
  response(res, 303, "", undefined, { Location: `/settings${query}${section}` });
}

async function tmdbCredentialError(token) {
  if (!token) return "invalid-token";
  try {
    const remote = await requestTmdb("/configuration", token);
    await remote.body?.cancel();
    if (remote.ok) return null;
    if (remote.status === 401 || remote.status === 403) return "rejected-token";
  } catch {
    // A temporary connection failure leaves the saved credential intact.
  }
  return "tmdb-unavailable";
}

async function settings(req, res, preferences) {
  if (req.method === "GET" && !preferences) {
    settingsRedirect(res);
    return;
  }
  if (req.method !== "POST") {
    response(res, 405, "Method not allowed.", undefined, { Allow: preferences ? "POST" : "GET, POST" });
    return;
  }
  if (req.headers.origin !== origin) {
    response(res, 403, "This request must come from the app.");
    return;
  }
  if (req.headers["content-type"]?.split(";", 1)[0] !== "application/x-www-form-urlencoded") {
    response(res, 415, "This request must use the settings form.");
    return;
  }
  let body = "";
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    body += chunk;
    if (body.length > 13000) {
      response(res, 413, "The settings form is too large.", undefined, { Connection: "close" });
      return;
    }
  }
  const form = new URLSearchParams(body);
  const action = form.get("action");
  if (preferences) {
    if (action === "reset") {
      await resetPreferences(settingsDir);
      settingsRedirect(res, "reset-preferences");
      return;
    }
    settingsRedirect(res, await savePreferences(settingsDir, form) ? "preferences" : "invalid-preferences");
    return;
  }
  if (action === "remove") {
    await removeTmdbToken(settingsDir);
    settingsRedirect(res, "removed-token", "#tmdb");
    return;
  }
  if (action === "test") {
    const { value } = await readTmdbToken(settingsDir);
    settingsRedirect(res, await tmdbCredentialError(value) || "tested-token", "#tmdb");
    return;
  }
  const token = normalizeTmdbToken(form.get("token"));
  const error = await tmdbCredentialError(token);
  if (!error) await saveTmdbToken(settingsDir, token);
  settingsRedirect(res, error || "token", "#tmdb");
}

const titlePath = /^\/(?:movie|tv)\/[1-9]\d{0,9}$/;
const seasonPath = /^\/tv\/[1-9]\d{0,9}\/season\/\d{1,5}$/;

async function tmdb(req, res, url) {
  if (req.method !== "GET") {
    response(res, 405, "Method not allowed.", undefined, { Allow: "GET" });
    return;
  }
  const path = url.pathname.slice("/desktop/tmdb".length);
  let params = new URLSearchParams();
  const browseKind = /^\/discover\/(movie|tv)$/.exec(path)?.[1];
  if (path === "/search/multi") {
    const query = (url.searchParams.get("query") || "").trim();
    if (!query || query.length > 250) {
      response(res, 400, "Enter a title of 250 characters or fewer.");
      return;
    }
    params.set("query", query);
    params.set("include_adult", "false");
  } else if (browseKind) {
    const page = url.searchParams.get("page") ?? "1";
    if (!/^[1-9]\d{0,2}$/.test(page) || Number(page) > browsePageLimit) {
      response(res, 400, "Choose a valid catalog page.");
      return;
    }
    params = tmdbBrowseParams(browseKind, page, browseOptions(browseKind, Object.fromEntries(url.searchParams)));
  } else if (titlePath.test(path)) {
    params.set("append_to_response", "external_ids,images");
  } else if (!seasonPath.test(path)) {
    response(res, 404, "Unknown metadata route.");
    return;
  }
  const { value: token } = await readTmdbToken(settingsDir);
  if (!token) {
    response(res, 401, "Add your own TMDB API key or read access token in Settings to use the full catalog.");
    return;
  }
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  let remote;
  try {
    remote = await requestTmdb(path, token, params, AbortSignal.any([controller.signal, AbortSignal.timeout(24_000)]));
  } catch {
    if (!res.destroyed) response(res, 502, "TMDB could not be reached.");
    return;
  }
  if (!remote.ok || !remote.body) {
    await remote.body?.cancel();
    response(res, remote.status === 401 ? 401 : remote.status === 404 ? 404 : 502, "TMDB could not return metadata.");
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff" });
  const stream = Readable.fromWeb(remote.body);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

async function catalog(req, res, url) {
  if (req.method !== "GET") {
    response(res, 405, "Method not allowed.", undefined, { Allow: "GET" });
    return;
  }
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  const signal = controller.signal;
  let data;
  try {
    if (url.pathname === "/desktop/catalog/search") {
      const query = (url.searchParams.get("q") || "").trim();
      if (!query || query.length > 250) {
        response(res, 400, "Enter a title of 250 characters or fewer.");
        return;
      }
      data = await searchCatalog(query, signal);
    } else if (url.pathname === "/desktop/catalog/streams") {
      const title = (url.searchParams.get("title") || "").trim();
      const year = url.searchParams.get("year") || "";
      const season = url.searchParams.get("season") || "";
      const episode = url.searchParams.get("episode") || "";
      if (!title || title.length > 180 || (year && !/^\d{4}$/.test(year)) ||
          ((season || episode) && (!/^[1-9]\d{0,2}$/.test(season) || !/^[1-9]\d{0,3}$/.test(episode)))) {
        response(res, 400, "Choose a valid title or episode.");
        return;
      }
      data = await findStreams({ title, year, season, episode }, signal);
    } else if (url.pathname === "/desktop/catalog/discover") {
      const { value } = await readTmdbToken(settingsDir);
      data = await discoverCatalog(value, settingsDir);
    } else {
      const detail = url.pathname.match(/^\/desktop\/catalog\/(movie|tv)\/([^/]+)$/);
      if (!detail) {
        response(res, 404, "Unknown catalog route.");
        return;
      }
      const load = detail[1] === "movie" ? loadCatalogMovie : loadCatalogTv;
      data = await load(detail[2], signal);
    }
  } catch (error) {
    if (res.destroyed) return;
    const missing = /\b404\b/.test(error.message);
    response(res, missing ? 404 : 502, missing ? "Title not found." : "Title details are temporarily unavailable.");
    return;
  }
  if (!res.destroyed) response(res, 200, JSON.stringify(data), "application/json; charset=utf-8");
}

async function download(req, res, url) {
  const id = /^\/desktop\/download\/([\da-f-]{36})$/.exec(url.pathname)?.[1];
  if (req.method === "GET" && id && !url.search) {
    if (!await sendDownload(id, res)) response(res, 404, "This download link expired. Click the source again.");
    return;
  }
  if (req.method !== "POST" || url.pathname !== "/desktop/download" || url.search) {
    response(res, 405, "Method not allowed.");
    return;
  }
  if (req.headers.origin !== origin || req.headers["x-defe-manual"] !== "1") {
    response(res, 403, "This request must come from the app.");
    return;
  }
  if (req.headers["content-type"]?.split(";", 1)[0] !== "application/json") {
    response(res, 415, "Expected an app download request.");
    return;
  }
  let body = "";
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    body += chunk;
    if (body.length > 12000) {
      response(res, 413, "This download link is too long.", undefined, { Connection: "close" });
      return;
    }
  }
  let result;
  try {
    const { source, name } = JSON.parse(body);
    result = await prepareDownload(source, typeof name === "string" ? name : "", res);
  } catch {
    result = { error: "The app could not download this file. The link may have expired or the source may be unavailable." };
  }
  if (!res.destroyed) response(res, result.error ? 422 : 200, JSON.stringify(result), "application/json; charset=utf-8");
}

const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== host) {
      response(res, 403, "Open the app from its launcher.");
      return;
    }
    if (!req.url?.startsWith("/") || req.url.startsWith("//") || req.url.includes("\\")) {
      response(res, 400, "Invalid request path.");
      return;
    }
    const url = new URL(req.url, origin);
    if (url.pathname === "/api/suggest" && req.method === "POST" && req.headers.origin !== origin) {
      response(res, 403, "This request must come from the app.");
      return;
    }
    if (!url.pathname.startsWith("/desktop/")) {
      proxy(req, res, frontendPort, req.url);
      return;
    }
    if ((req.headers.origin && req.headers.origin !== origin) || req.headers["sec-fetch-site"] === "cross-site") {
      response(res, 403, "This request must come from the app.");
      return;
    }
    if (url.pathname === "/desktop/settings" || url.pathname === "/desktop/settings/preferences") {
      await settings(req, res, url.pathname.endsWith("/preferences"));
      return;
    }
    if (url.pathname === "/desktop/download" || url.pathname.startsWith("/desktop/download/")) {
      await download(req, res, url);
      return;
    }
    if (url.pathname.startsWith("/desktop/tmdb/")) {
      await tmdb(req, res, url);
      return;
    }
    if (url.pathname.startsWith("/desktop/catalog/")) {
      await catalog(req, res, url);
      return;
    }
    const scrapeRoute = scrapePaths.get(url.pathname);
    if (!scrapeRoute || url.search) {
      response(res, 404, "Unknown local app route.");
      return;
    }
    const [method, path] = scrapeRoute;
    if (req.method !== method) {
      response(res, 405, "Method not allowed.", undefined, { Allow: method });
      return;
    }
    if (method === "POST" && (req.headers.origin !== origin || req.headers["x-defe-manual"] !== "1")) {
      response(res, 403, "This request must come from the app.");
      return;
    }
    proxy(req, res, scrapePort, path, true);
  } catch {
    if (res.destroyed) return;
    if (res.headersSent) res.destroy();
    else response(res, 500, "The app could not complete the request.");
  }
});

server.listen(port, loopback);
