// Audio header parsing, format detection, and streaming PCM s16le normalization.
import { spawn, spawnSync } from "node:child_process";

const MAX_HEADER_PROBE_BYTES = 64 * 1024;
const MAX_STDERR_BYTES = 4096;

const ffmpegCache = new Map();

/**
 * Parse a RIFF/WAVE header, skipping auxiliary chunks (LIST, JUNK, fact, etc.).
 * Returns null if the buffer does not yet contain a complete `fmt ` and `data` header.
 */
export function parseWavHeader(input) {
  const buf = Buffer.isBuffer(input)
    ? input
    : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buf.length < 12) return null;
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }

  let audioFormat = null;
  let channels = null;
  let sampleRate = null;
  let bitsPerSample = null;
  let offset = 12;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === "fmt ") {
      if (chunkSize < 16 || bodyStart + 16 > buf.length) return null;
      audioFormat = buf.readUInt16LE(bodyStart);
      channels = buf.readUInt16LE(bodyStart + 2);
      sampleRate = buf.readUInt32LE(bodyStart + 4);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      if (audioFormat === null) return null;
      return {
        audioFormat,
        channels,
        sampleRate,
        bitsPerSample,
        dataOffset: bodyStart,
        dataSize: chunkSize,
      };
    }

    // RIFF chunks are padded to even byte boundaries.
    const nextOffset = bodyStart + chunkSize + (chunkSize & 1);
    if (nextOffset <= offset) return null;
    offset = nextOffset;
  }

  return null;
}

/**
 * Best-effort audio container detection from magic bytes.
 */
export function detectAudioFormat(input) {
  const buf = Buffer.isBuffer(input)
    ? input
    : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE") {
    return "wav";
  }
  if (buf.length >= 4 && buf.toString("ascii", 0, 4) === "OggS") {
    return "ogg";
  }
  if (buf.length >= 4 && buf.toString("ascii", 0, 4) === "fLaC") {
    return "flac";
  }
  if (buf.length >= 3 && buf.toString("ascii", 0, 3) === "ID3") {
    return "mp3";
  }
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    return "mp3";
  }
  return "unknown";
}

export function checkFfmpegAvailable(ffmpegPath = "ffmpeg") {
  if (ffmpegCache.has(ffmpegPath)) {
    return ffmpegCache.get(ffmpegPath);
  }
  let ok = false;
  try {
    const res = spawnSync(ffmpegPath, ["-version"], {
      stdio: "ignore",
      timeout: 5000,
      windowsHide: true,
    });
    ok = res.status === 0;
  } catch {
    ok = false;
  }
  ffmpegCache.set(ffmpegPath, ok);
  return ok;
}

/**
 * Convert Web ReadableStream, Node Readable, AsyncIterable, or Uint8Array into Buffer chunks.
 */
export async function* toByteChunks(source) {
  if (!source) return;
  if (source instanceof Uint8Array || Buffer.isBuffer(source)) {
    if (source.byteLength > 0) {
      yield Buffer.from(source.buffer, source.byteOffset, source.byteLength);
    }
    return;
  }
  if (typeof source.getReader === "function") {
    const reader = source.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          yield Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        }
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    return;
  }
  if (typeof source[Symbol.asyncIterator] === "function") {
    for await (const chunk of source) {
      if (chunk instanceof Uint8Array || Buffer.isBuffer(chunk)) {
        if (chunk.byteLength > 0) {
          yield Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        }
      }
    }
  }
}

async function* transcodeViaFfmpeg(prefixBuffers, restIterator, targetSampleRate, ffmpegPath, signal) {
  signal?.throwIfAborted?.();

  const args = [
    "-hide_banner",
    "-loglevel", "error",
    "-i", "pipe:0",
    "-f", "s16le",
    "-acodec", "pcm_s16le",
    "-ac", "1",
    "-ar", String(targetSampleRate),
    "pipe:1",
  ];

  const child = spawn(ffmpegPath, args, {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    shell: false,
  });

  let stderrBuf = Buffer.alloc(0);
  child.stderr.on("data", (chunk) => {
    if (stderrBuf.length < MAX_STDERR_BYTES) {
      stderrBuf = Buffer.concat([stderrBuf, chunk]).subarray(0, MAX_STDERR_BYTES);
    }
  });

  const killChild = () => {
    if (!child.killed && child.exitCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  };

  const onAbort = () => killChild();
  signal?.addEventListener?.("abort", onAbort, { once: true });

  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, sig) => resolve({ code, sig }));
  });

  // Ignore EPIPE when ffmpeg exits early or aborts
  child.stdin.on("error", () => {});

  const writeChunk = (buf) =>
    new Promise((resolve) => {
      if (child.stdin.destroyed || child.stdin.writableEnded || signal?.aborted) {
        resolve();
        return;
      }
      const ok = child.stdin.write(buf);
      if (ok) resolve();
      else child.stdin.once("drain", resolve);
    });

  const feeder = (async () => {
    try {
      for (const buf of prefixBuffers) {
        if (buf.byteLength > 0) await writeChunk(buf);
      }
      for (;;) {
        if (signal?.aborted || child.stdin.destroyed) break;
        const { done, value } = await restIterator.next();
        if (done) break;
        if (value && value.byteLength > 0) await writeChunk(value);
      }
    } catch {
      // Upstream errors are surfaced or abort stops the child.
    } finally {
      if (!child.stdin.destroyed && !child.stdin.writableEnded) {
        child.stdin.end();
      }
    }
  })();

  let completedNormally = false;
  try {
    for await (const outChunk of child.stdout) {
      signal?.throwIfAborted?.();
      if (outChunk.byteLength > 0) {
        yield Buffer.from(outChunk.buffer, outChunk.byteOffset, outChunk.byteLength);
      }
    }
    const { code, sig } = await exitPromise;
    await feeder;
    signal?.throwIfAborted?.();
    if (code !== 0) {
      const detail = stderrBuf.toString("utf8").trim();
      throw new Error(
        `ffmpeg transcode failed (code=${code}, signal=${sig || "none"})${detail ? `: ${detail}` : ""}`,
      );
    }
    completedNormally = true;
  } finally {
    signal?.removeEventListener?.("abort", onAbort);
    if (!completedNormally) {
      killChild();
      try {
        await restIterator.return?.();
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Normalize an audio byte stream into mono 16-bit signed little-endian PCM at `targetSampleRate`.
 * - format === 'pcm': passes through directly with zero transcode.
 * - format === 'wav' or auto-detected WAV matching target format: strips header with zero ffmpeg spawn.
 * - Otherwise: streams through ffmpeg.
 */
export async function* normalizeToPcmStream(source, options = {}, signal) {
  const {
    format = "auto",
    targetSampleRate = 24000,
    ffmpegPath = "ffmpeg",
  } = options;

  signal?.throwIfAborted?.();
  const iterator = toByteChunks(source);

  if (format === "pcm") {
    for await (const chunk of { [Symbol.asyncIterator]: () => iterator }) {
      signal?.throwIfAborted?.();
      if (chunk.byteLength > 0) yield chunk;
    }
    return;
  }

  // Probe the head of the stream so we can decide zero-copy WAV stripping vs ffmpeg.
  const headChunks = [];
  let headBytes = 0;
  let streamEnded = false;
  while (headBytes < MAX_HEADER_PROBE_BYTES) {
    signal?.throwIfAborted?.();
    const { done, value } = await iterator.next();
    if (done) {
      streamEnded = true;
      break;
    }
    if (value && value.byteLength > 0) {
      headChunks.push(value);
      headBytes += value.byteLength;
      // Stop probing early as soon as we have enough to inspect header or detect non-WAV.
      const combined = headChunks.length === 1 ? headChunks[0] : Buffer.concat(headChunks);
      if (combined.length >= 12) {
        const detected = detectAudioFormat(combined);
        if (format !== "wav" && detected !== "wav") {
          break;
        }
        const wav = parseWavHeader(combined);
        if (wav !== null) {
          break;
        }
      }
    }
  }

  if (headBytes === 0) return;

  const head = headChunks.length === 1 ? headChunks[0] : Buffer.concat(headChunks);
  const detected = format === "auto" ? detectAudioFormat(head) : format;

  if (detected === "wav") {
    const wav = parseWavHeader(head);
    const isDirectPcmMatch =
      wav !== null &&
      wav.audioFormat === 1 &&
      wav.channels === 1 &&
      wav.bitsPerSample === 16 &&
      wav.sampleRate === targetSampleRate;

    if (isDirectPcmMatch) {
      // Streaming WAVs commonly set dataSize to 0xFFFFFFFF or 0.
      const finiteLimit =
        wav.dataSize > 0 && wav.dataSize < 0xffffffff ? wav.dataSize : Infinity;
      let emitted = 0;

      const emitSlice = (buf) => {
        if (buf.byteLength === 0 || emitted >= finiteLimit) return null;
        const remaining = finiteLimit - emitted;
        const slice = buf.byteLength > remaining ? buf.subarray(0, remaining) : buf;
        emitted += slice.byteLength;
        return slice;
      };

      const first = emitSlice(head.subarray(wav.dataOffset));
      if (first) yield first;

      if (!streamEnded && emitted < finiteLimit) {
        for (;;) {
          signal?.throwIfAborted?.();
          const { done, value } = await iterator.next();
          if (done) break;
          const slice = emitSlice(value);
          if (slice) yield slice;
          if (emitted >= finiteLimit) break;
        }
      }
      return;
    }
  }

  if (!checkFfmpegAvailable(ffmpegPath)) {
    throw new Error(
      `需要 ffmpeg 来转换音频格式（当前检测格式：${detected}），但未找到可执行文件：${ffmpegPath}。请安装 ffmpeg 或将后端输出格式改为 pcm。`,
    );
  }

  yield* transcodeViaFfmpeg([head], iterator, targetSampleRate, ffmpegPath, signal);
}

/**
 * Wrap raw little-endian s16le PCM bytes into a standard 44-byte RIFF/WAVE Buffer.
 */
export function encodePcmToWav(pcmBytes, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const raw = Buffer.isBuffer(pcmBytes)
    ? pcmBytes
    : Buffer.from(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
  const evenLen = raw.length - (raw.length % 2);
  const payload = evenLen === raw.length ? raw : raw.subarray(0, evenLen);
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + payload.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(payload.length, 40);
  return Buffer.concat([header, payload]);
}
