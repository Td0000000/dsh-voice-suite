import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  PRESET_PLUGINS_SYMBOL,
  getPresetPluginRegistry,
} from "../lib/autospeak-hub.js";
import { apply as applyAutoSpeakPlugin, isSubagentSession } from "../lib/autospeak-plugin.js";
import { LOCAL_TTS_PROVIDER_ID, defaultConfig, mergeConfig, saveConfig, storePath } from "../lib/config.js";
import { apply as applyHostPlugin } from "../lib/index.js";
import { createSttBridge } from "../lib/stt-bridge.js";
import {
  AUTO_SPEAK_PLUGIN_ID,
  AUTO_SPEAK_PROMPT_SECTION,
  buildAutoSpeakPrompt,
  createTagAutoSpeak,
  extractTaggedSpeech,
  splitSpeechSegments,
} from "../lib/tag-autospeak.js";
import { createTtsBridge } from "../lib/tts-bridge.js";
import {
  buildHttpRequestBody,
  interpolateTemplate,
  synthesizeWithEngine,
  tokenizeArgs,
} from "../lib/tts-engines.js";
import { createTtsLifecycle } from "../lib/tts-lifecycle.js";

function buildWav(pcmBytes, sampleRate = 44100) {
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

async function collect(iterable) {
  const chunks = [];
  for await (const c of iterable) chunks.push(c);
  return Buffer.concat(chunks);
}

test("interpolateTemplate and buildHttpRequestBody escape JSON and auto-inject input", () => {
  const raw = '{"text":"{{text}}","voice":"{{voice}}","speed":{{speed}}}';
  const rendered = interpolateTemplate(
    raw,
    { text: '你好 "世界"\n第二行\\结束', voice: "v1", speed: 1.25 },
    { jsonMode: true },
  );
  const parsed = JSON.parse(rendered);
  assert.equal(parsed.text, '你好 "世界"\n第二行\\结束');
  assert.equal(parsed.voice, "v1");
  assert.equal(parsed.speed, 1.25);

  const autoInjected = JSON.parse(buildHttpRequestBody('{"model":"zonos3","options":{"language":"zh"}}', { text: "直接注入" }));
  assert.equal(autoInjected.model, "zonos3");
  assert.equal(autoInjected.input, "直接注入");
});

test("tokenizeArgs preserves Windows backslashes inside double quotes", () => {
  const tokens = tokenizeArgs('--model "C:\\my path\\zh.onnx" --output \'a b.wav\' --flag');
  assert.deepEqual(tokens, ["--model", "C:\\my path\\zh.onnx", "--output", "a b.wav", "--flag"]);
});

test("universal HTTP engine synthesizes both WAV and PCM over loopback", async () => {
  const expectedPcm = Buffer.from([10, 0, 20, 0, 30, 0, 40, 0]);
  const receivedBodies = [];

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    receivedBodies.push({ url: req.url, body: Buffer.concat(chunks).toString("utf8") });

    if (req.url === "/pcm") {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.end(expectedPcm);
      return;
    }
    if (req.url === "/wav") {
      res.writeHead(200, { "content-type": "audio/wav" });
      res.end(buildWav(expectedPcm, 44100));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const cfgWav = {
      ...defaultConfig().tts,
      endpointUrl: `http://127.0.0.1:${port}/wav`,
      requestBodyJson: '{"model":"zonos3","input":"{{text}}","options":{"language":"{{voice}}"}}',
      responseFormat: "auto",
      sampleRate: 44100,
    };
    const trickyText = '中文"引号"\n换行';
    const out1 = await collect(synthesizeWithEngine(cfgWav, { text: trickyText, voice: "zh" }));
    assert.deepEqual(out1, expectedPcm);
    const parsedBody = JSON.parse(receivedBodies[0].body);
    assert.equal(parsedBody.input, trickyText);
    assert.equal(parsedBody.options.language, "zh");

    const cfgPcm = {
      ...defaultConfig().tts,
      endpointUrl: `http://127.0.0.1:${port}/pcm`,
      requestBodyJson: '{"model":"kokoro"}',
      responseFormat: "pcm",
    };
    const out2 = await collect(synthesizeWithEngine(cfgPcm, { text: "测试自动注入" }));
    assert.deepEqual(out2, expectedPcm);
    assert.equal(JSON.parse(receivedBodies[1].body).input, "测试自动注入");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("extractTaggedSpeech handles XML tags, fenced blocks, and ignores unrelated code blocks", () => {
  const md = [
    "这是普通回答。",
    "```xml",
    "<tts>代码块里的假标签不应被提取</tts>",
    "```",
    "这里是正文说明。",
    "<tts>第一段需要朗读的内容。</tts>",
    "```tts",
    "第二段代码块朗读内容。",
    "```",
  ].join("\n");

  const extracted = extractTaggedSpeech(md, "tts");
  assert.equal(extracted, "第一段需要朗读的内容。\n第二段代码块朗读内容。");
  assert.equal(extractTaggedSpeech("没有标签的普通文字", "tts"), null);

  const long =
    "第一句话是一个比较长的测试句子，用来确认切片函数会在句号位置切分。第二句话同样是一个较长的测试句子，确保不会超过最大字符数限制。第三句话继续补充更多内容，用来验证自动分句逻辑的完整性。";
  const segs = splitSpeechSegments(long, 50);
  assert.ok(segs.length >= 2);
  assert.ok(segs.every((s) => s.length <= 50));
});

test("tag-autospeak never exposes globally; registers in dsh.presetPlugins and isolates presets & subagents", async () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vs-as-cache-"));
  let config = mergeConfig(defaultConfig(), { tts: { cache: { enabled: true, dir: cacheDir }, autoSpeak: { enabled: false } } });
  let globalPromptRegistered = 0;
  let globalSessionListenerRegistered = 0;

  const cleanups = [];
  const hostCtx = {
    inject(deps, cb) {
      if (deps[0] === "systemPrompt") {
        globalPromptRegistered += 1;
        cb({ systemPrompt: { section() { return () => {}; } }, effect() {} });
      }
    },
    on(eventName) {
      if (eventName === "session/event") globalSessionListenerRegistered += 1;
    },
    effect(fn) {
      const c = fn();
      if (typeof c === "function") cleanups.push(c);
    },
  };

  let leaseCount = 0;
  let releaseCount = 0;
  const fakeLifecycle = {
    acquireLease: async () => {
      leaseCount += 1;
      return () => {
        releaseCount += 1;
      };
    },
  };

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/octet-stream" });
    res.end(Buffer.from([1, 0, 2, 0]));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  const presetCleanups = [];
  try {
    config.tts.endpointUrl = `http://127.0.0.1:${port}/speech`;
    config.tts.responseFormat = "pcm";
    const autoSpeak = createTagAutoSpeak(hostCtx, { getConfig: () => config, lifecycle: fakeLifecycle });
    const registry = getPresetPluginRegistry();

    // Disabled by default: zero global hooks, not registered as preset plugin
    assert.equal(globalPromptRegistered, 0);
    assert.equal(globalSessionListenerRegistered, 0);
    assert.equal(registry.entries.has(AUTO_SPEAK_PLUGIN_ID), false);
    assert.equal(autoSpeak.getStatus().presetPluginRegistered, false);

    const sseWrites = [];
    const mockRes = {
      writableEnded: false,
      destroyed: false,
      writeHead() {},
      write(chunk) { sseWrites.push(String(chunk)); },
      once() {},
      end() { this.writableEnded = true; },
    };
    const mockReq = { once() {} };
    autoSpeak.attachSse(mockReq, mockRes);

    // Enable: still ZERO global exposure, registers in Symbol.for("dsh.presetPlugins")
    config = mergeConfig(config, {
      tts: { autoSpeak: { enabled: true, tagName: "tts" } },
    });
    autoSpeak.sync();
    assert.equal(globalPromptRegistered, 0);
    assert.equal(globalSessionListenerRegistered, 0);
    assert.equal(globalThis[PRESET_PLUGINS_SYMBOL].entries.has(AUTO_SPEAK_PLUGIN_ID), true);
    const desc = registry.entries.get(AUTO_SPEAK_PLUGIN_ID);
    assert.equal(desc.category, "非官方插件");
    assert.equal(desc.subagentCompatible, false);
    assert.match(buildAutoSpeakPrompt(config), /<tts>/);

    // Mount standalone autospeak-plugin strictly inside preset "main-preset"
    let scopedPromptDef = null;
    let scopedSessionHandler = null;
    const presetCtx = {
      get(key) {
        if (key === "agentPresets") {
          return {
            composedPreset: (c) => c?.presetId || "",
            presetForSession: (s) => s?.header?.agentPreset || "",
          };
        }
        return undefined;
      },
      inject(deps, cb) {
        if (deps[0] === "systemPrompt") {
          cb({
            systemPrompt: {
              section(def) {
                scopedPromptDef = def;
                return () => { scopedPromptDef = null; };
              },
            },
            effect(fn) {
              const c = fn();
              if (typeof c === "function") presetCleanups.push(c);
            },
          });
        }
        if (deps[0] === "agents") {
          cb({
            agents: {
              get: (id) => ({ ctx: { presetId: id === "s-main" ? "main-preset" : id === "s-sub" ? "main-preset" : "other-preset" } }),
            },
            get: (key) => presetCtx.get(key),
            on(eventName, fn) {
              if (eventName === "session/event") scopedSessionHandler = fn;
            },
          });
        }
      },
      effect(fn) {
        const c = fn();
        if (typeof c === "function") presetCleanups.push(c);
      },
    };
    applyAutoSpeakPlugin(presetCtx, { presetId: "main-preset" });
    assert.ok(scopedPromptDef);
    assert.equal(scopedPromptDef.name, AUTO_SPEAK_PROMPT_SECTION);
    assert.equal(scopedPromptDef.interpolate, false);
    assert.deepEqual(autoSpeak.getStatus().mountedPresets, ["main-preset"]);

    // Prompt visibility checks: main session gets prompt, subagent session gets ""
    const mainAgent = { session: { id: "s-main", header: { agentPreset: "main-preset" } } };
    const subAgent = { session: { id: "s-sub", header: { origin: "subagent", parentSession: "s-main", agentPreset: "main-preset" } } };
    assert.equal(isSubagentSession(subAgent.session), true);
    assert.equal(isSubagentSession(mainAgent.session), false);
    assert.match(scopedPromptDef.text({ agent: mainAgent }), /<tts>/);
    assert.equal(scopedPromptDef.text({ agent: subAgent }), "");

    // subagentOnly mount always returns ""
    let subOnlyDef = null;
    applyAutoSpeakPlugin({
      inject(deps, cb) {
        if (deps[0] === "systemPrompt") {
          cb({ systemPrompt: { section(d) { subOnlyDef = d; return () => {}; } }, effect() {} });
        }
      },
      effect() {},
    }, { presetId: "sub-preset", subagentOnly: true, previewOnly: true });
    assert.equal(subOnlyDef.text({ agent: mainAgent }), "");

    // Events from other presets are ignored
    scopedSessionHandler(
      { id: "s-other", header: { agentPreset: "other-preset" } },
      { type: "assistant/message", data: { message: { id: "m-other", content: [{ type: "text", text: "<tts>其他预设不应播报</tts>" }] } } },
    );
    // Events from subagents inheriting "main-preset" are ignored
    scopedSessionHandler(
      { id: "s-sub", header: { origin: "subagent", parentSession: "s-main", agentPreset: "main-preset" } },
      { type: "assistant/message", data: { message: { id: "m-sub", content: [{ type: "text", text: "<tts>子代理不应播报</tts>" }] } } },
    );
    assert.equal(sseWrites.filter((s) => s.startsWith("event: speak")).length, 0);

    // Event from main session of opted-in preset triggers SSE speak job
    scopedSessionHandler(
      { id: "s-main", header: { agentPreset: "main-preset" } },
      { type: "assistant/message", data: { message: { id: "m2", content: [{ type: "text", text: "好的。\n<tts>你好世界。测试第二句。</tts>" }] } } },
    );
    const speakFrames = sseWrites.filter((s) => s.startsWith("event: speak"));
    assert.equal(speakFrames.length, 1);
    const jobPayload = JSON.parse(speakFrames[0].split("data: ")[1]);
    assert.equal(jobPayload.messageId, "m2");
    assert.equal(jobPayload.presetId, "main-preset");
    assert.deepEqual(jobPayload.segments, ["你好世界。测试第二句。"]);

    // Duplicate messageId ignored
    scopedSessionHandler(
      { id: "s-main", header: { agentPreset: "main-preset" } },
      { type: "assistant/message", data: { message: { id: "m2", content: [{ type: "text", text: "<tts>重复</tts>" }] } } },
    );
    assert.equal(sseWrites.filter((s) => s.startsWith("event: speak")).length, 1);

    // Multi-segment synthesis reuses ONE lifecycle lease until finishJob
    const seg1 = await autoSpeak.synthesizeSegment({ jobId: jobPayload.jobId, text: "第一段" });
    const seg2 = await autoSpeak.synthesizeSegment({ jobId: jobPayload.jobId, text: "第二段" });
    assert.equal(seg1.cached, false);
    assert.equal(seg2.cached, false);
    assert.equal(leaseCount, 1);
    assert.equal(releaseCount, 0);
    autoSpeak.finishJob(jobPayload.jobId);
    assert.equal(releaseCount, 1);

    // Repeating same text serves from local cache WITHOUT acquiring a new lifecycle lease
    const segHit = await autoSpeak.synthesizeSegment({ jobId: "job-hit", text: "第一段" });
    assert.equal(segHit.cached, true);
    assert.equal(leaseCount, 1);

    // Disable: unregisters from dsh.presetPlugins and prompt returns ""
    config = mergeConfig(config, { tts: { autoSpeak: { enabled: false } } });
    autoSpeak.sync();
    assert.equal(registry.entries.has(AUTO_SPEAK_PLUGIN_ID), false);
    assert.equal(scopedPromptDef.text({ agent: mainAgent }), "");
  } finally {
    for (const c of presetCleanups) c();
    for (const c of cleanups) c();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

test("tts-lifecycle auto-starts a child HTTP server on demand and releases immediately when idleReleaseSeconds=0", async () => {
  // Reserve a free port first
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vs-lc-"));
  const serverScript = path.join(tempDir, "dummy-tts.mjs");
  fs.writeFileSync(
    serverScript,
    `import http from 'node:http';
const s = http.createServer((req, res) => {
  res.writeHead(200);
  res.end('ok');
});
s.listen(${port}, '127.0.0.1');
`,
    "utf8",
  );

  const cleanups = [];
  const cfg = mergeConfig(defaultConfig(), {
    tts: {
      endpointUrl: `http://127.0.0.1:${port}/v1/audio/speech`,
      lifecycle: {
        mode: "on-demand",
        startCommand: `"${process.execPath}" "${serverScript}"`,
        healthUrl: `http://127.0.0.1:${port}/health`,
        stopProcessName: "",
        startupTimeoutSec: 10,
        idleReleaseSeconds: 0,
      },
    },
  });

  const ctx = {
    effect(fn) {
      const c = fn();
      if (typeof c === "function") cleanups.push(c);
    },
  };

  try {
    const lifecycle = createTtsLifecycle(ctx, () => cfg);
    const release = await lifecycle.acquireLease();
    assert.equal(lifecycle.getStatus().state, "running");
    assert.equal(await lifecycle.checkHealth(), true);

    // Releasing with idleReleaseSeconds = 0 triggers immediate shutdown
    release();
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(await lifecycle.checkHealth(), false);
    assert.equal(lifecycle.getStatus().state, "stopped");
  } finally {
    for (const c of cleanups) await c();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("tts-bridge registers, switches provider, configures voice, edits pacing, and reloads from disk", async () => {
  const prevHome = process.env.DSH_HOME;
  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vs-reload3-"));
  process.env.DSH_HOME = tempHome;
  const cleanups = [];
  const routes = new Map();
  let registeredProvider = null;

  try {
    const cfgPath = storePath(tempHome);
    saveConfig(defaultConfig(), cfgPath);

    const mockTtsService = {
      register(provider) {
        registeredProvider = provider;
        return async () => {
          if (registeredProvider === provider) registeredProvider = null;
        };
      },
      snapshot: () => ({
        selected: LOCAL_TTS_PROVIDER_ID,
        providers: registeredProvider ? [{ ...registeredProvider.info, voice: registeredProvider.info.voices[0], availability: { phase: "ready" } }] : [],
      }),
    };

    const mockWebServer = {
      register(route) {
        routes.set(route.path, route);
        return () => routes.delete(route.path);
      },
    };

    const ctx = {
      inject(deps, cb) {
        if (deps[0] === "textToSpeech") cb({ textToSpeech: mockTtsService, effect: (fn) => { const c = fn(); if (typeof c === "function") cleanups.push(c); } });
        if (deps[0] === "webServer") cb({ webServer: mockWebServer, effect: (fn) => { const c = fn(); if (typeof c === "function") cleanups.push(c); } });
      },
      effect(fn) {
        const c = fn();
        if (typeof c === "function") cleanups.push(c);
      },
      on() {},
      get: () => undefined,
    };

    applyHostPlugin(ctx);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(registeredProvider.info.audio.sampleRate, 24000);

    saveConfig(mergeConfig(defaultConfig(), { tts: { sampleRate: 44100, voices: ["v1"] } }), cfgPath);

    let body = "";
    let status = 0;
    await routes.get("/dsh-voice-suite/state").handler(
      { method: "GET" },
      { writeHead: (c) => { status = c; }, end: (b) => { body = b; } },
    );
    assert.equal(status, 200);
    const parsed = JSON.parse(body);
    assert.equal(parsed.build, "0.6.0");
    assert.equal(parsed.config.tts.sampleRate, 44100);
    assert.ok(parsed.cacheStatus);
    assert.equal(registeredProvider.info.audio.sampleRate, 44100);

    // Clear cache route responds ok
    let clearBody = "";
    let clearStatus = 0;
    await routes.get("/dsh-voice-suite/tts/cache/clear").handler(
      { method: "POST" },
      { writeHead: (c) => { clearStatus = c; }, end: (b) => { clearBody = b; } },
    );
    assert.equal(clearStatus, 200);
    assert.equal(JSON.parse(clearBody).ok, true);
  } finally {
    for (const c of cleanups) await c();
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
    fs.rmSync(tempHome, { recursive: true, force: true });
  }
});

test("stt-bridge exposes status and edits limits via configEditor", async () => {
  const edited = {};
  const apiEntry = { options: { id: "api-speech-to-text", config: { maxDurationSeconds: 120, maxAudioBytes: 4194304 } } };
  const senseEntry = { options: { id: "speech-to-text-sensevoice", config: { maxAudioBytes: 4194304 } } };
  const mockStt = {
    snapshot: () => ({
      selection: { mode: "explicit", providerId: "sensevoice-local", language: "zh" },
      providers: [{ id: "sensevoice-local", name: "SenseVoice", location: "host-local", languages: ["auto", "zh"], preparation: { phase: "ready" } }],
    }),
    configure: async (patch) => { edited.configure = patch; },
  };
  const mockEditor = {
    entries: () => [apiEntry, senseEntry],
    configuration: () => [
      { entry: apiEntry, inherited: { maxDurationSeconds: 120, maxAudioBytes: 4194304 }, override: {} },
      { entry: senseEntry, inherited: { maxAudioBytes: 4194304 }, override: {} },
    ],
    edit: async (entry, change) => { edited[entry.options.id] = change(entry.options.config); },
  };

  const bridge = createSttBridge({
    inject(deps, cb) {
      if (deps[0] === "speechToText") cb({ speechToText: mockStt, effect: (fn) => fn() });
    },
    get: (s) => (s === "configEditor" ? mockEditor : undefined),
  });

  const status = bridge.getStatus();
  assert.equal(status.servicePresent, true);
  assert.equal(status.limits.apiMaxDurationSeconds, 120);
  await bridge.configureStt({ language: "en" });
  assert.deepEqual(edited.configure, { language: "en" });
  await bridge.updateLimits({ maxDurationSeconds: 240, maxAudioBytes: 8 * 1024 * 1024 });
  assert.equal(edited["api-speech-to-text"].maxDurationSeconds, 240);
});
