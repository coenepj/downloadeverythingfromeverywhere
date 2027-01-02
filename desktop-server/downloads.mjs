import { randomUUID } from "node:crypto";
import { lookup } from "node:dns";
import { get } from "node:https";
import { BlockList, isIP } from "node:net";
import { pipeline } from "node:stream/promises";

const fileExtension = /\.(?:mp4|m4v|webm|mkv|ogv|mov|avi|mpeg|mpg|ts|m2ts|wmv|flv|mp3|m4a|flac|ogg|wav|aac|srt|ass|vtt|zip|rar|7z)$/i;
const fileTypes = new Map([
  ["video/mp4", ".mp4"], ["video/x-m4v", ".m4v"], ["video/webm", ".webm"],
  ["video/x-matroska", ".mkv"], ["application/x-matroska", ".mkv"],
  ["video/ogg", ".ogv"], ["video/quicktime", ".mov"], ["video/x-msvideo", ".avi"],
  ["video/mpeg", ".mpeg"], ["video/mp2t", ".ts"], ["video/x-ms-wmv", ".wmv"], ["video/x-flv", ".flv"],
  ["audio/mpeg", ".mp3"], ["audio/mp4", ".m4a"], ["audio/flac", ".flac"], ["audio/ogg", ".ogg"],
  ["audio/wav", ".wav"], ["audio/aac", ".aac"], ["application/x-subrip", ".srt"], ["text/vtt", ".vtt"],
  ["application/zip", ".zip"], ["application/x-zip-compressed", ".zip"], ["application/vnd.rar", ".rar"],
  ["application/x-rar-compressed", ".rar"], ["application/x-7z-compressed", ".7z"],
]);
const blocked = new BlockList();
for (const [network, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]]) {
  blocked.addSubnet(network, bits, "ipv4");
}
for (const [network, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) {
  blocked.addSubnet(network, bits, "ipv6");
}
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

class DownloadError extends Error {
  constructor(code, message, sourceStatus, retryAfter) {
    super(message);
    this.code = code;
    this.sourceStatus = sourceStatus;
    this.retryAfter = retryAfter;
  }
}

export function downloadFailure(error) {
  if (error instanceof DownloadError) {
    return { error: error.message, code: error.code, ...(error.sourceStatus ? { sourceStatus: error.sourceStatus } : {}),
      ...(Number.isFinite(error.retryAfter) ? { retryAfter: error.retryAfter } : {}) };
  }
  const code = error?.code;
  if (error?.name === "AbortError" || ["ABORT_ERR", "ETIMEDOUT", "ESOCKETTIMEDOUT"].includes(code)) {
    return { code: "SOURCE_TIMEOUT", error: "The source did not respond in time. Refresh the source search or try again later." };
  }
  if (["ENOTFOUND", "EAI_AGAIN", "ENODATA"].includes(code)) {
    return { code: "SOURCE_DNS", error: "The source's hostname could not be resolved." };
  }
  if (typeof code === "string" && /CERT|TLS|SSL|SELF_SIGNED/i.test(code)) {
    return { code: "SOURCE_TLS", error: "A secure connection to this source could not be established." };
  }
  if (["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "EPIPE"].includes(code)) {
    return { code: "SOURCE_CONNECTION", error: "The connection to this source failed or was interrupted." };
  }
  return { code: "DOWNLOAD_INTERNAL", error: "The app could not prepare this download. Refresh the source search and retry." };
}

const rateLimits = new Map();

export function retryDelay(value, now = Date.now()) {
  if (typeof value !== "string") return 60;
  const seconds = /^\d+$/.test(value.trim()) ? Number(value) : (Date.parse(value) - now) / 1000;
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : 60;
}

function rateLimitError(seconds) {
  return new DownloadError("SOURCE_RATE_LIMIT", `The source is limiting requests (HTTP 429). Try again in ${seconds} seconds.`, 429, seconds);
}

function checkRateLimit(url) {
  const until = rateLimits.get(url.origin);
  if (until > Date.now()) throw rateLimitError(Math.ceil((until - Date.now()) / 1000));
  rateLimits.delete(url.origin);
}

function rememberRateLimit(original, final, headers) {
  const now = Date.now(), seconds = retryDelay(headers?.["retry-after"], now);
  for (const [origin, until] of rateLimits) if (until <= now) rateLimits.delete(origin);
  for (const url of [original, final]) {
    rateLimits.set(url.origin, Math.max(rateLimits.get(url.origin) || 0, now + seconds * 1000));
  }
  return rateLimitError(seconds);
}

function sourceStatusError(status) {
  const suffix = ` (HTTP ${status})`;
  if (status === 404 || status === 410) return new DownloadError("SOURCE_MISSING", "The source says the file no longer exists" + suffix + ". Refresh the results.", status);
  if (status === 401 || status === 403 || status === 451) return new DownloadError("SOURCE_DENIED", "The source refused access" + suffix + ".", status);
  if (status === 429) return new DownloadError("SOURCE_RATE_LIMIT", "The source is limiting requests" + suffix + ". Try again later.", status);
  if (status >= 500) return new DownloadError("SOURCE_SERVER", "The source server returned an error" + suffix + ".", status);
  if (status === 206) return new DownloadError("SOURCE_PARTIAL", "The source returned only part of the file" + suffix + ".", status);
  return new DownloadError("SOURCE_HTTP", "The source did not return a complete file" + suffix + ".", status);
}

function publicLookup(hostname, options, callback) {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    const safe = addresses.filter(({ address, family }) => family === 4
      ? !blocked.check(address, "ipv4")
      : globalV6.check(address, "ipv6") && !blocked.check(address, "ipv6"));
    if (!safe.length) return callback(new DownloadError("SOURCE_PRIVATE", "The source does not resolve to a supported public address."));
    if (options.all) return callback(null, safe);
    return callback(null, safe[0].address, safe[0].family);
  });
}

function publicUrl(value, base) {
  if (typeof value !== "string" || value.length > 10000) throw new DownloadError("SOURCE_URL", "Invalid source URL.");
  let url;
  try { url = new URL(value, base); }
  catch { throw new DownloadError("SOURCE_URL", "Invalid source URL."); }
  const host = url.hostname.replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || url.port || !host.includes(".") ||
      isIP(host) || /\.(localhost|local|internal)$/i.test(host)) throw new DownloadError("SOURCE_URL", "This source is not a supported public HTTPS file URL.");
  return url;
}

async function openFile(url, signal) {
  for (let redirects = 0; ; redirects++) {
    checkRateLimit(url);
    const upstream = await new Promise((resolve, reject) => {
      const request = get(url, {
        signal, lookup: publicLookup, agent: false,
        headers: { "Accept-Encoding": "identity", "User-Agent": "DownloadEverythingFromEverywhere/1.8" },
      }, (incoming) => {
        // The browser opens its download connection after the headers are checked.
        incoming.on("error", () => {});
        resolve(incoming);
      });
      request.once("error", reject);
      request.setTimeout(60_000, () => request.destroy(new DownloadError("SOURCE_TIMEOUT", "The source stopped responding.")));
    });
    if (![301, 302, 303, 307, 308].includes(upstream.statusCode)) return { upstream, url };
    const location = upstream.headers.location;
    upstream.destroy();
    if (!location || redirects >= 4) throw new DownloadError("SOURCE_REDIRECT", "The source returned an invalid or excessive redirect chain.");
    url = publicUrl(location, url);
  }
}

function decodeFilename(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function fileNameFromHeaders(headers) {
  const disposition = headers["content-disposition"] || "";
  const encoded = /(?:^|;)\s*filename\*=UTF-8'[^']*'([^;]+)/i.exec(disposition)?.[1];
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;]*))/i.exec(disposition);
  return encoded ? decodeFilename(encoded.trim()) : (plain?.[1] || plain?.[2] || "").trim();
}

function safeName(value) {
  return String(value || "").replace(/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "_")
    .trim().replace(/^[. ]+|[. ]+$/g, "");
}

function fileName(headers, url, original, label) {
  const type = headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  const suffix = fileTypes.get(type);
  const choices = [fileNameFromHeaders(headers), ...[url, original].map((address) => decodeFilename(address.pathname.split("/").pop()))].map(safeName);
  const remoteName = choices.find((name) => fileExtension.test(name));
  if (!suffix && (!remoteName || ![undefined, "application/octet-stream", "binary/octet-stream", "application/download", "application/force-download"].includes(type))) return null;
  const extension = remoteName?.match(fileExtension)[0] || suffix;
  const preferred = safeName(label);
  const name = preferred.toLowerCase().endsWith(extension.toLowerCase()) ? preferred : remoteName || `video${extension}`;
  let stem = name.slice(0, -extension.length).slice(0, 145).replace(/[\uD800-\uDBFF]$/, "");
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = `_${stem}`;
  return `${stem}${extension}`;
}

const pending = new Map();
let preparing = 0;

export async function prepareDownload(source, label, client, open = openFile) {
  const original = publicUrl(source);
  checkRateLimit(original);
  if (preparing + pending.size >= 8) return { code: "DOWNLOAD_BUSY", error: "Too many files are opening. Try again in a moment." };
  preparing++;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18_000);
  client.once("close", () => { if (!client.writableFinished) controller.abort(); });
  let upstream;
  let handedOff = false;
  try {
    const result = await open(original, controller.signal);
    upstream = result.upstream;
    if (upstream.statusCode === 429) throw rememberRateLimit(original, result.url, upstream.headers);
    if (upstream.statusCode !== 200) throw sourceStatusError(upstream.statusCode);
    const { headers } = upstream;
    const name = fileName(headers, result.url, original, label);
    if (!name) return { code: "SOURCE_NOT_FILE", error: "The source returned a page or an unsupported file instead of downloadable media." };
    if (headers["content-length"] === "0") return { code: "SOURCE_EMPTY", error: "The source returned an empty file." };
    if (![undefined, "identity"].includes(headers["content-encoding"])) return { code: "SOURCE_ENCODING", error: "The source returned an unsupported content encoding." };
    const id = randomUUID();
    const expiry = setTimeout(() => { pending.delete(id); upstream.destroy(); }, 30_000).unref();
    pending.set(id, { upstream, name, expiry });
    handedOff = true;
    return { id };
  } finally {
    preparing--;
    clearTimeout(timeout);
    if (!handedOff) upstream?.destroy();
  }
}

export async function sendDownload(id, response) {
  const file = pending.get(id);
  if (!file) return false;
  pending.delete(id);
  clearTimeout(file.expiry);
  const { upstream, name } = file;
  if (upstream.destroyed && !upstream.complete) return false;
  const ascii = name.replace(/[^\x20-\x7e]|%/g, "_");
  const encoded = encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  const headers = {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (upstream.headers["content-length"]) headers["Content-Length"] = upstream.headers["content-length"];
  response.writeHead(200, headers);
  await pipeline(upstream, response);
  return true;
}
