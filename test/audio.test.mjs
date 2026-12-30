import assert from "node:assert/strict";
import test from "node:test";
import {
  checkFfmpegAvailable,
  detectAudioFormat,
  encodePcmToWav,
  normalizeToPcmStream,
  parseWavHeader,
} from "../lib/audio.js";

function buildWav(pcmBytes, { sampleRate = 24000, channels = 1, bitsPerSample = 16, extraChunk = null } = {}) {
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const fmt = Buffer.alloc(24);
  fmt.write("fmt ", 0, "ascii");
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(1, 8); // PCM
  fmt.writeUInt16LE(channels, 10);
  fmt.writeUInt32LE(sampleRate, 12);
  fmt.writeUInt32LE(byteRate, 16);
  fmt.writeUInt16LE(blockAlign, 20);
  fmt.writeUInt16LE(bitsPerSample, 22);

  const chunks = [fmt];
  if (extraChunk) {
    const pad = extraChunk.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0);
    const hdr = Buffer.alloc(8);
    hdr.write("JUNK", 0, "ascii");
    hdr.writeUInt32LE(extraChunk.length, 4);
    chunks.push(hdr, extraChunk, pad);
  }
  const dataHdr = Buffer.alloc(8);
  dataHdr.write("data", 0, "ascii");
  dataHdr.writeUInt32LE(pcmBytes.length, 4);
  chunks.push(dataHdr, pcmBytes);

  const body = Buffer.concat(chunks);
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(body.length + 4, 4);
  riff.write("WAVE", 8, "ascii");
  return Buffer.concat([riff, body]);
}

async function collect(iterable) {
  const out = [];
  for await (const chunk of iterable) out.push(chunk);
  return Buffer.concat(out);
}

test("parseWavHeader skips auxiliary chunks and reads PCM metadata", () => {
  const pcm = Buffer.alloc(480, 0x12);
  const wav = buildWav(pcm, { sampleRate: 24000, channels: 1, bitsPerSample: 16, extraChunk: Buffer.from("abc") });
  const info = parseWavHeader(wav);
  assert.ok(info);
  assert.equal(info.audioFormat, 1);
  assert.equal(info.channels, 1);
  assert.equal(info.sampleRate, 24000);
  assert.equal(info.bitsPerSample, 16);
  assert.equal(info.dataSize, 480);
  assert.equal(wav.length - info.dataOffset, 480);
});

test("detectAudioFormat identifies WAV, MP3, OGG, FLAC", () => {
  const wav = buildWav(Buffer.alloc(4));
  assert.equal(detectAudioFormat(wav), "wav");
  assert.equal(detectAudioFormat(Buffer.from("ID3\x04\x00\x00")), "mp3");
  assert.equal(detectAudioFormat(Buffer.from([0xff, 0xfb, 0x90, 0x00])), "mp3");
  assert.equal(detectAudioFormat(Buffer.from("OggS\x00\x02")), "ogg");
  assert.equal(detectAudioFormat(Buffer.from("fLaC\x00\x00")), "flac");
  assert.equal(detectAudioFormat(Buffer.from("hello")), "unknown");
});

test("normalizeToPcmStream strips matching WAV header without spawning ffmpeg", async () => {
  const pcm = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const wav = buildWav(pcm, { sampleRate: 24000, channels: 1, bitsPerSample: 16 });
  // Provide an intentionally non-existent ffmpeg path to prove zero spawn.
  const out = await collect(
    normalizeToPcmStream(wav, { format: "auto", targetSampleRate: 24000, ffmpegPath: "nonexistent-ffmpeg-bin" }),
  );
  assert.deepEqual(out, pcm);
});

test("normalizeToPcmStream passes raw pcm straight through", async () => {
  const pcm = Buffer.from([0, 1, 2, 3, 4, 5]);
  const out = await collect(
    normalizeToPcmStream(pcm, { format: "pcm", targetSampleRate: 24000, ffmpegPath: "nonexistent-ffmpeg-bin" }),
  );
  assert.deepEqual(out, pcm);
});

test("normalizeToPcmStream resamples mismatched WAV via ffmpeg when available", { skip: !checkFfmpegAvailable() }, async () => {
  // 0.1s of 16000 Hz mono s16le = 1600 samples = 3200 bytes
  const pcm16k = Buffer.alloc(3200, 0);
  const wav16k = buildWav(pcm16k, { sampleRate: 16000, channels: 1, bitsPerSample: 16 });
  const out24k = await collect(normalizeToPcmStream(wav16k, { format: "auto", targetSampleRate: 24000 }));
  // 0.1s at 24000 Hz mono s16le = 2400 samples = 4800 bytes (allow small resampler tolerance)
  assert.ok(Math.abs(out24k.length - 4800) <= 64, `Expected ~4800 bytes, got ${out24k.length}`);
});

test("normalizeToPcmStream respects AbortSignal", async () => {
  const ac = new AbortController();
  ac.abort(new Error("cancelled"));
  await assert.rejects(
    () => collect(normalizeToPcmStream(Buffer.alloc(16), { format: "pcm" }, ac.signal)),
    /cancelled/,
  );
});

test("encodePcmToWav round-trips cleanly through parseWavHeader", () => {
  const pcm = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9]); // odd length should truncate trailing byte
  const wav = encodePcmToWav(pcm, 24000, 1, 16);
  const info = parseWavHeader(wav);
  assert.ok(info);
  assert.equal(info.audioFormat, 1);
  assert.equal(info.channels, 1);
  assert.equal(info.sampleRate, 24000);
  assert.equal(info.bitsPerSample, 16);
  assert.equal(info.dataSize, 8);
  assert.deepEqual(wav.subarray(info.dataOffset), Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
});
