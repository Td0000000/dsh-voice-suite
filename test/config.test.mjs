import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  DEFAULT_AUTO_SPEAK_PROMPT,
  LOCAL_TTS_PROVIDER_ID,
  defaultCacheDir,
  defaultConfig,
  loadConfig,
  mergeConfig,
  normalizeConfig,
  normalizeTrigger,
  resolveCacheDir,
  sanitizeProcessName,
  sanitizeTagName,
  saveConfig,
} from "../lib/config.js";

test("defaultConfig returns v3 schema with preset-only autoSpeak (no global toggle), cache enabled, and custom STT defaults", () => {
  const cfg = defaultConfig();
  assert.equal(cfg.version, 3);
  assert.equal(cfg.shortcuts.voiceInput.enabled, true);
  assert.equal("readAloud" in cfg.shortcuts, false);
  assert.equal(cfg.stt.custom.enabled, false);
  assert.equal(cfg.stt.custom.endpointUrl, "http://127.0.0.1:8080/v1/audio/transcriptions");
  assert.equal(cfg.tts.providerId, LOCAL_TTS_PROVIDER_ID);
  assert.equal(cfg.tts.endpointUrl, "http://127.0.0.1:8080/v1/audio/speech");
  assert.equal(cfg.tts.sampleRate, 24000);
  assert.equal(cfg.tts.cache.enabled, true);
  assert.equal(cfg.tts.cache.dir, "");
  assert.equal(resolveCacheDir(cfg.tts, "/tmp/dsh-home"), defaultCacheDir("/tmp/dsh-home"));
  assert.equal(resolveCacheDir({ cache: { dir: "/tmp/custom-cache" } }, "/tmp/dsh-home"), path.resolve("/tmp/custom-cache"));
  assert.equal(cfg.tts.lifecycle.mode, "on-demand");
  assert.equal(cfg.tts.lifecycle.startCommand, "");
  assert.equal(cfg.tts.lifecycle.idleReleaseSeconds, 60);
  assert.equal("enabled" in cfg.tts.autoSpeak, false);
  assert.equal(cfg.tts.autoSpeak.tagName, "tts");
  assert.equal(cfg.tts.autoSpeak.prompt, DEFAULT_AUTO_SPEAK_PROMPT);
  assert.match(DEFAULT_AUTO_SPEAK_PROMPT, /<\{\{tag\}\}>/);
  assert.match(DEFAULT_AUTO_SPEAK_PROMPT, /不要长篇大论/);
  assert.match(DEFAULT_AUTO_SPEAK_PROMPT, /重点/);
});

test("normalizeConfig migrates v2 customHttp config cleanly and preserves shortcuts", () => {
  const v2 = {
    version: 2,
    shortcuts: {
      voiceInput: {
        enabled: true,
        trigger: { kind: "mouse", button: 4, modifiers: [] },
        mode: "toggle",
        holdMinMs: 180,
        allowInEditable: true,
        preventMouseNavigation: true,
        autoFocusInputAfterInsert: true,
        showToast: true,
      },
    },
    tts: {
      backend: "custom-http",
      displayName: "ZONOS3-Mini (audio.cpp)",
      sampleRate: 44100,
      maxCharacters: 300,
      voices: ["zh", "en_us"],
      customHttp: {
        url: "http://127.0.0.1:8080/v1/audio/speech",
        method: "POST",
        headersJson: '{"Content-Type": "application/json"}',
        bodyTemplate: '{"model":"zonos3","input":"{{text}}","options":{"language":"{{voice}}"}}',
        responseFormat: "wav",
      },
    },
  };
  const migrated = normalizeConfig(v2);
  assert.equal(migrated.version, 3);
  assert.equal(migrated.shortcuts.voiceInput.trigger.button, 4);
  assert.equal(migrated.shortcuts.voiceInput.autoFocusInputAfterInsert, true);
  assert.equal(migrated.tts.endpointUrl, "http://127.0.0.1:8080/v1/audio/speech");
  assert.equal(migrated.tts.responseFormat, "wav");
  assert.match(migrated.tts.requestBodyJson, /zonos3/);
  assert.equal(migrated.tts.sampleRate, 44100);
});

test("sanitizeTagName and sanitizeProcessName reject unsafe values", () => {
  assert.equal(sanitizeTagName("<speak_out>"), "speak_out");
  assert.equal(sanitizeTagName("```tts```"), "tts");
  assert.equal(sanitizeTagName("123bad!"), "tts");
  assert.equal(sanitizeProcessName("audiocpp_server.exe"), "audiocpp_server");
  assert.equal(sanitizeProcessName("bad;rm -rf"), "");
});

test("normalizeTrigger rejects mouse button 0 (left click)", () => {
  assert.equal(normalizeTrigger({ kind: "mouse", button: 0, modifiers: [] }), null);
  assert.deepEqual(
    normalizeTrigger({ kind: "keyboard", code: "F13", modifiers: ["alt", "control"] }),
    { kind: "keyboard", code: "F13", modifiers: ["control", "alt"] },
  );
});

test("saveConfig and loadConfig persist v3 config atomically", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vs-cfg3-"));
  const file = path.join(dir, "voice-suite.json");
  try {
    const updated = mergeConfig(defaultConfig(), {
      tts: {
        lifecycle: { mode: "on-demand", idleReleaseSeconds: 0 },
        autoSpeak: { tagName: "speak", autoPlay: true },
      },
    });
    saveConfig(updated, file);
    const loaded = loadConfig(file);
    assert.equal(loaded.tts.lifecycle.idleReleaseSeconds, 0);
    assert.equal("enabled" in loaded.tts.autoSpeak, false);
    assert.equal(loaded.tts.autoSpeak.tagName, "speak");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
