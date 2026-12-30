import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  clearCache,
  computeCacheKey,
  getCacheFilePath,
  inspectCache,
  readCachedPcm,
  writeCachedWav,
} from "../lib/audio-cache.js";

test("computeCacheKey is deterministic and sensitive to request parameters", () => {
  const base = {
    endpointUrl: "http://127.0.0.1:8081/v1/audio/speech",
    requestBody: '{"model":"neutts-mini-1","input":"你好","voice":"lin"}',
    sampleRate: 24000,
    responseFormat: "wav",
  };
  const k1 = computeCacheKey(base);
  const k2 = computeCacheKey({ ...base });
  const k3 = computeCacheKey({ ...base, requestBody: '{"model":"neutts-mini-1","input":"你好","voice":"wei"}' });
  const k4 = computeCacheKey({ ...base, sampleRate: 44100 });

  assert.match(k1, /^[0-9a-f]{12}$/);
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);
});

test("writeCachedWav and readCachedPcm round-trip cleanly and reject sampleRate mismatch", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vs-cache-rt-"));
  try {
    const key = computeCacheKey({ endpointUrl: "http://x", requestBody: "{}", sampleRate: 24000, responseFormat: "wav" });
    const pcm = Buffer.from([1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 0]);
    const written = writeCachedWav(dir, key, pcm, 24000);
    assert.equal(written.filePath, getCacheFilePath(dir, key));
    assert.equal(fs.existsSync(written.filePath), true);

    const hit = readCachedPcm(dir, key, 24000);
    assert.deepEqual(hit, pcm);

    const mismatch = readCachedPcm(dir, key, 44100);
    assert.equal(mismatch, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("inspectCache and clearCache only touch dsh-tts-*.wav and preserve unrelated files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vs-cache-clr-"));
  try {
    const keepWav = path.join(dir, "user-voice.wav");
    const keepTxt = path.join(dir, "readme.txt");
    fs.writeFileSync(keepWav, Buffer.from("user-audio"));
    fs.writeFileSync(keepTxt, "keep me");

    const k1 = computeCacheKey({ endpointUrl: "http://x", requestBody: "a", sampleRate: 24000, responseFormat: "wav" });
    const k2 = computeCacheKey({ endpointUrl: "http://x", requestBody: "b", sampleRate: 24000, responseFormat: "wav" });
    writeCachedWav(dir, k1, Buffer.from([1, 0, 2, 0]), 24000);
    writeCachedWav(dir, k2, Buffer.from([3, 0, 4, 0, 5, 0, 6, 0]), 24000);

    const before = inspectCache(dir);
    assert.equal(before.exists, true);
    assert.equal(before.fileCount, 2);
    assert.ok(before.totalBytes > 0);

    const cleared = clearCache(dir);
    assert.equal(cleared.deletedCount, 2);
    assert.equal(cleared.freedBytes, before.totalBytes);
    assert.equal(cleared.status.fileCount, 0);
    assert.equal(fs.existsSync(keepWav), true);
    assert.equal(fs.existsSync(keepTxt), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
