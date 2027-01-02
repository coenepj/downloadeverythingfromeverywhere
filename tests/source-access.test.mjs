import assert from "node:assert/strict";
import { test } from "node:test";
import { downloadBlocked, nextPlayable, playbackBlocked, rateLimited, retryPlayback, sourceStatus, updateSourceStatus } from "../frontend/lib/source-access.js";

const a = "https://example.test/fixture.mp4?token=one";
const b = "https://example.test/fixture.mp4?token=two";
const c = "https://example.test/another.mp4";
const candidate = (url) => ({ url });

test("an actual access refusal blocks only the affected URL, not another signature", () => {
  const access = updateSourceStatus(new Map(), a, { code: "SOURCE_DENIED" });
  assert.equal(downloadBlocked(access, a), true);
  assert.equal(playbackBlocked(access, a), true);
  assert.equal(downloadBlocked(access, b), false);
});

test("transient download problems and playback errors do not block valid downloads", () => {
  let access = updateSourceStatus(new Map(), a, { code: "SOURCE_TIMEOUT" });
  assert.equal(downloadBlocked(access, a), false);
  access = updateSourceStatus(access, a, { playbackFailed: "Unsupported codec" });
  assert.equal(playbackBlocked(access, a), true);
  assert.equal(downloadBlocked(access, a), false);
  access = updateSourceStatus(access, a, { code: "FILE_CONFIRMED" });
  assert.equal(sourceStatus(access, a).code, "FILE_CONFIRMED");
  assert.equal(playbackBlocked(access, a), true);
});

test("automatic playback never repeats denied or attempted URLs", () => {
  const access = updateSourceStatus(new Map(), a, { code: "SOURCE_DENIED" });
  const playing = { automatic: true, sources: [candidate(b)], index: 0 };
  assert.equal(nextPlayable(access, playing, [candidate(a), candidate(b), candidate(c)]).url, c);
});

test("manual playback skips denied alternatives and stops when none remain", () => {
  const access = updateSourceStatus(new Map(), b, { code: "SOURCE_MISSING" });
  const playing = { automatic: false, sources: [candidate(a), candidate(b), candidate(c)], index: 0 };
  assert.equal(nextPlayable(access, playing).url, c);
  assert.equal(nextPlayable(access, { ...playing, index: 2 }), undefined);
});

test("a temporary origin cooldown expires and does not permanently block files", () => {
  const access = updateSourceStatus(new Map(), a, { code: "SOURCE_RATE_LIMIT", retryUntil: 100_000 });
  assert.equal(rateLimited(access, b, 99_000), true);
  assert.equal(rateLimited(access, b, 100_000), false);
  assert.equal(downloadBlocked(access, b), false);
});

test("an explicit playback retry clears transient player failures and keeps confirmed denials", () => {
  let access = updateSourceStatus(new Map(), a, { playbackFailed: "Connection interrupted" });
  access = updateSourceStatus(access, b, { code: "SOURCE_DENIED" });
  assert.equal(playbackBlocked(access, a), true);
  access = retryPlayback(access);
  assert.equal(playbackBlocked(access, a), false);
  assert.equal(playbackBlocked(access, b), true);
});
