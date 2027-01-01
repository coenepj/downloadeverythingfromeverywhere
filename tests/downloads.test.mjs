import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable, Writable } from "node:stream";
import { test } from "node:test";
import { downloadFailure, prepareDownload, sendDownload, retryDelay } from "../desktop-server/downloads.mjs";
import { isDirectLink } from "../frontend/lib/scrapers/_rank.js";

const source = "https://example.test/fixture.zip";
const request = () => new EventEmitter();
const fixture = Buffer.from("synthetic test bytes");

function openWith(statusCode, headers = {}) {
  return async (url) => ({ url, upstream: Object.assign(Readable.from([fixture]), { statusCode, headers }) });
}

test("a successful authorized file response is handed off once, unchanged", async () => {
  const opened = await prepareDownload(source, "fixture.zip", request(), openWith(200, {
    "content-type": "application/zip", "content-length": String(fixture.length),
  }));
  assert.ok(opened.id);
  const chunks = [];
  const response = new Writable({ write(chunk, encoding, callback) { chunks.push(chunk); callback(); } });
  response.writeHead = (status, headers) => {
    assert.equal(status, 200);
    assert.match(headers["Content-Disposition"], /fixture\.zip/);
  };
  assert.equal(await sendDownload(opened.id, response), true);
  assert.deepEqual(Buffer.concat(chunks), fixture);
  assert.equal(await sendDownload(opened.id, response), false);
});

for (const [status, code] of [[404, "SOURCE_MISSING"], [410, "SOURCE_MISSING"], [403, "SOURCE_DENIED"], [429, "SOURCE_RATE_LIMIT"], [503, "SOURCE_SERVER"], [206, "SOURCE_PARTIAL"]]) {
  test(`HTTP ${status} has a specific safe error`, async () => {
    await assert.rejects(prepareDownload(`https://status-${status}.example.test/fixture.zip`, "", request(), openWith(status)), (error) => {
      const result = downloadFailure(error);
      assert.equal(result.code, code);
      assert.equal(result.sourceStatus, status);
      return true;
    });
  });
}

test("HTML pages and empty media responses cannot be saved as a file", async () => {
  const page = await prepareDownload(source, "fixture.zip", request(), openWith(200, { "content-type": "text/html" }));
  assert.equal(page.code, "SOURCE_NOT_FILE");
  const empty = await prepareDownload(source, "fixture.zip", request(), openWith(200, { "content-type": "application/zip", "content-length": "0" }));
  assert.equal(empty.code, "SOURCE_EMPTY");
});

test("429 honors Retry-After and avoids repeated requests to the same origin", async () => {
  const url = "https://limited.example.test/fixture.zip";
  await assert.rejects(prepareDownload(url, "", request(), openWith(429, { "retry-after": "90" })), error => {
    assert.equal(downloadFailure(error).retryAfter, 90);
    return true;
  });
  await assert.rejects(prepareDownload("https://limited.example.test/second.zip", "", request(), () => assert.fail("network request during cooldown")), error => {
    assert.equal(downloadFailure(error).code, "SOURCE_RATE_LIMIT");
    return true;
  });
  assert.equal(retryDelay("Thu, 01 Jan 1970 00:02:00 GMT", 60_000), 60);
  assert.equal(retryDelay(undefined), 60);
});

test("network errors report useful categories without leaking private data", () => {
  for (const [code, expected] of [["ETIMEDOUT", "SOURCE_TIMEOUT"], ["ENOTFOUND", "SOURCE_DNS"], ["ECONNRESET", "SOURCE_CONNECTION"], ["CERT_HAS_EXPIRED", "SOURCE_TLS"]]) {
    const error = Object.assign(new Error("private-token-123"), { code });
    const result = downloadFailure(error);
    assert.equal(result.code, expected);
    assert.doesNotMatch(result.error, /private-token/);
  }
});

test("unsupported source addresses are rejected before making a connection", async () => {
  for (const url of ["http://example.test/file.zip", "https://127.0.0.1/file.zip", "https://example.test:444/file.zip", "https://user:secret@example.test/file.zip"]) {
    await assert.rejects(prepareDownload(url, "", request(), () => assert.fail("unexpected network call")), (error) => downloadFailure(error).code === "SOURCE_URL");
  }
});

test("only file-shaped URLs are called file candidates; a host page is not proof", () => {
  assert.equal(isDirectLink("https://example.test/video.mp4?signature=opaque"), true);
  assert.equal(isDirectLink("https://archive.org/details/example"), false);
  assert.equal(isDirectLink("https://example.test/?file=video.mp4"), false);
  assert.equal(isDirectLink("http://example.test/fixture.zip"), false);
});
