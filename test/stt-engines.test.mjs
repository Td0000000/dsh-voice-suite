import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { LOCAL_STT_PROVIDER_ID, defaultConfig, mergeConfig } from "../lib/config.js";
import { createSttBridge } from "../lib/stt-bridge.js";
import { extractTranscriptText, transcribeWithEngine, validateSttConfig } from "../lib/stt-engines.js";

function buildWav(pcmBytes, sampleRate = 16000) {
  const hdr = Buffer.alloc(44);
  hdr.write("RIFF", 0, "ascii");
  hdr.writeUInt32LE(36 + pcmBytes.length, 4);
  hdr.write("WAVE", 8, "ascii");
  hdr.write("fmt ", 12, "ascii");
  hdr.writeUInt32LE(16, 16);
  hdr.writeUInt16LE(1, 20);
  hdr.writeUInt16LE(1, 22);
  hdr.writeUInt32LE(sampleRate, 24);
  hdr.writeUInt32LE(sampleRate * 2, 28);
  hdr.writeUInt16LE(2, 32);
  hdr.writeUInt16LE(16, 34);
  hdr.write("data", 36, "ascii");
  hdr.writeUInt32LE(pcmBytes.length, 40);
  return Buffer.concat([hdr, pcmBytes]);
}

test("extractTranscriptText supports nested JSON paths and plain text fallback", () => {
  assert.equal(extractTranscriptText('{"text":"你好世界"}', "application/json", "text"), "你好世界");
  assert.equal(extractTranscriptText('{"data":{"transcript":"嵌套结果"}}', "application/json", "data.transcript"), "嵌套结果");
  assert.equal(extractTranscriptText("  纯文本结果  ", "text/plain", "text"), "纯文本结果");
});

test("transcribeWithEngine sends OpenAI multipart WAV and JSON base64 modes over loopback", async () => {
  const received = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    received.push({
      url: req.url,
      contentType: req.headers["content-type"] || "",
      body: Buffer.concat(chunks),
    });

    if (req.url === "/multipart") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ text: "多段表单识别成功" }));
      return;
    }
    if (req.url === "/json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { text: "JSON识别成功" } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const wav = buildWav(Buffer.alloc(32000), 16000); // 1.0s

  try {
    // 1. Multipart mode omits empty language on "auto"
    const res1 = await transcribeWithEngine(
      {
        ...defaultConfig().stt.custom,
        endpointUrl: `http://127.0.0.1:${port}/multipart`,
        requestBodyJson: '{"model":"whisper-1","language":"{{language}}"}',
      },
      { audio: wav, language: "auto" },
    );
    assert.equal(res1.text, "多段表单识别成功");
    assert.equal(res1.audioSeconds, 1);
    assert.match(received[0].contentType, /multipart\/form-data/);
    const raw1 = received[0].body.toString("utf8");
    assert.match(raw1, /name="model"/);
    assert.match(raw1, /whisper-1/);
    assert.doesNotMatch(raw1, /name="language"/);
    assert.match(raw1, /name="file"; filename="recording\.wav"/);

    // 2. JSON base64 mode
    const res2 = await transcribeWithEngine(
      {
        ...defaultConfig().stt.custom,
        endpointUrl: `http://127.0.0.1:${port}/json`,
        requestBodyJson: '{"audio":"{{audio_base64}}","language":"{{language}}"}',
        textPath: "data.text",
      },
      { audio: wav, language: "zh" },
    );
    assert.equal(res2.text, "JSON识别成功");
    assert.match(received[1].contentType, /application\/json/);
    const parsed2 = JSON.parse(received[1].body.toString("utf8"));
    assert.equal(parsed2.language, "zh");
    assert.equal(parsed2.audio, wav.toString("base64"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("stt-bridge registers custom STT, switches to custom, and falls back to official default", async () => {
  let config = mergeConfig(defaultConfig(), {
    stt: {
      custom: {
        enabled: true,
        endpointUrl: "http://127.0.0.1:8090/v1/audio/transcriptions",
      },
    },
  });
  let registered = null;
  let configured = null;

  const mockStt = {
    register(provider) {
      registered = provider;
      return async () => {
        if (registered === provider) registered = null;
      };
    },
    snapshot: () => ({
      selection: { mode: configured?.providerId === "auto" ? "auto" : "explicit", providerId: configured?.providerId || "sensevoice-local", language: "auto" },
      providers: [
        { id: "sensevoice-local", name: "SenseVoice", location: "host-local", languages: ["auto", "zh"], preparation: { phase: "ready" } },
        ...(registered ? [{ ...registered.info, preparation: registered.preparation.snapshot() }] : []),
      ],
    }),
    configure: async (patch) => {
      configured = patch;
    },
  };

  const cleanups = [];
  const bridge = createSttBridge(
    {
      inject(deps, cb) {
        if (deps[0] === "speechToText") {
          cb({
            speechToText: mockStt,
            effect: (fn) => {
              const c = fn();
              if (typeof c === "function") cleanups.push(c);
            },
          });
        }
      },
      effect: (fn) => {
        const c = fn();
        if (typeof c === "function") cleanups.push(c);
      },
      get: () => undefined,
    },
    () => config,
  );

  await bridge.sync();
  assert.ok(registered);
  assert.equal(registered.info.id, LOCAL_STT_PROVIDER_ID);
  assert.equal(registered.info.languages.includes("auto"), true);
  assert.equal(validateSttConfig(config.stt.custom).ok, true);

  await bridge.takeover("custom");
  assert.deepEqual(configured, { providerId: LOCAL_STT_PROVIDER_ID });
  assert.equal(bridge.getStatus().isCustomSelected, true);

  await bridge.takeover("official");
  assert.deepEqual(configured, { providerId: "auto" });

  config = mergeConfig(config, { stt: { custom: { enabled: false } } });
  await bridge.sync();
  assert.equal(registered, null);

  for (const c of cleanups) await c();
});
