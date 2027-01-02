// Status is scoped to the exact URL, including any signature or query string.
// A failed download and a failed browser decode are different observations.
const terminal = new Set(["SOURCE_DENIED", "SOURCE_MISSING", "SOURCE_NOT_FILE", "SOURCE_EMPTY", "SOURCE_PRIVATE", "SOURCE_URL"]);

function key(url) {
  try { return new URL(url).href; } catch { return String(url); }
}

export function sourceStatus(states, url) {
  return states.get(key(url)) || {};
}

export function updateSourceStatus(states, url, patch) {
  const updated = new Map(states);
  updated.set(key(url), { ...sourceStatus(states, url), ...patch });
  return updated;
}

export function downloadBlocked(states, url) {
  return terminal.has(sourceStatus(states, url).code);
}

export function playbackBlocked(states, url) {
  return downloadBlocked(states, url) || !!sourceStatus(states, url).playbackFailed || rateLimited(states, url);
}

export function retryPlayback(states) {
  return new Map([...states].map(([url, status]) => [url, { ...status, playbackFailed: null }]));
}

export function rateLimited(states, url, now = Date.now()) {
  try {
    const origin = new URL(url).origin;
    for (const [candidate, status] of states) {
      if (status.code === "SOURCE_RATE_LIMIT" && status.retryUntil > now && new URL(candidate).origin === origin) return true;
    }
  } catch {}
  return false;
}

export function nextPlayable(states, playing, candidates = []) {
  if (!playing) return undefined;
  if (playing.automatic) return candidates.find((candidate) =>
    !playbackBlocked(states, candidate.url) && !playing.sources.some((tried) => key(tried.url) === key(candidate.url)));
  return playing.sources.slice(playing.index + 1).find((candidate) => !playbackBlocked(states, candidate.url));
}
