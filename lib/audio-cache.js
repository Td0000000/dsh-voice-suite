// Local WAV audio cache for synthesized TTS output.
// Strictly manages only `dsh-tts-<12-hex>.wav` files so user files in a shared folder are never touched.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { encodePcmToWav, parseWavHeader } from "./audio.js";

export const CACHE_FILE_PATTERN = /^dsh-tts-[0-9a-f]{12}\.wav$/i;

export function computeCacheKey({ endpointUrl, requestBody, sampleRate, responseFormat } = {}) {
  const payload = JSON.stringify({
    endpointUrl: String(endpointUrl || ""),
    requestBody: String(requestBody || ""),
    sampleRate: Number(sampleRate) || 24000,
    responseFormat: String(responseFormat || "auto"),
  });
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 12);
}

export function getCacheFilePath(cacheDir, key) {
  return path.join(path.resolve(cacheDir), `dsh-tts-${key}.wav`);
}

export function readCachedPcm(cacheDir, key, expectedSampleRate) {
  try {
    const filePath = getCacheFilePath(cacheDir, key);
    if (!fs.existsSync(filePath)) return null;
    const buf = fs.readFileSync(filePath);
    const hdr = parseWavHeader(buf);
    if (
      !hdr ||
      hdr.audioFormat !== 1 ||
      hdr.channels !== 1 ||
      hdr.bitsPerSample !== 16 ||
      hdr.sampleRate !== Number(expectedSampleRate)
    ) {
      return null;
    }
    const maxEnd = Math.min(buf.byteLength, hdr.dataOffset + hdr.dataSize);
    if (maxEnd <= hdr.dataOffset) return null;
    const pcm = buf.subarray(hdr.dataOffset, maxEnd);
    const evenLen = pcm.byteLength - (pcm.byteLength % 2);
    return evenLen > 0 ? pcm.subarray(0, evenLen) : null;
  } catch {
    return null;
  }
}

export function writeCachedWav(cacheDir, key, pcmBuffer, sampleRate) {
  const dir = path.resolve(cacheDir);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = getCacheFilePath(dir, key);
  const wav = encodePcmToWav(pcmBuffer, sampleRate);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, wav);
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      fs.copyFileSync(tmpPath, filePath);
      fs.unlinkSync(tmpPath);
    }
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
  return { filePath, bytes: wav.byteLength };
}

export function inspectCache(cacheDir) {
  const dir = path.resolve(cacheDir);
  if (!fs.existsSync(dir)) {
    return { dir, exists: false, fileCount: 0, totalBytes: 0, files: [] };
  }
  const entries = [];
  let totalBytes = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!CACHE_FILE_PATTERN.test(name)) continue;
    const full = path.join(dir, name);
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile()) continue;
      totalBytes += stat.size;
      entries.push({ name, bytes: stat.size, mtimeMs: stat.mtimeMs });
    } catch {
      // skip unreadable file
    }
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return {
    dir,
    exists: true,
    fileCount: entries.length,
    totalBytes,
    files: entries.slice(0, 20),
  };
}

export function clearCache(cacheDir) {
  const dir = path.resolve(cacheDir);
  let deletedCount = 0;
  let freedBytes = 0;
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir)) {
      if (!CACHE_FILE_PATTERN.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const stat = fs.statSync(full);
        if (!stat.isFile()) continue;
        fs.unlinkSync(full);
        deletedCount += 1;
        freedBytes += stat.size;
      } catch {
        // ignore single-file delete failures
      }
    }
  }
  return {
    deletedCount,
    freedBytes,
    status: inspectCache(dir),
  };
}

export function openCacheDir(cacheDir) {
  const dir = path.resolve(cacheDir);
  fs.mkdirSync(dir, { recursive: true });
  const cmd = process.platform === "win32"
    ? "explorer.exe"
    : process.platform === "darwin"
      ? "open"
      : "xdg-open";
  const child = spawn(cmd, [dir], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();
  return { opened: true, dir };
}
