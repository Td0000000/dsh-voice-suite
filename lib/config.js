// dsh-voice-suite configuration schema (v3), v2 migration, normalization, and atomic persistence.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const LOCAL_TTS_PROVIDER_ID = "dsh-voice-suite-local-tts";
export const DEEPSEEK_TTS_PROVIDER_ID = "deepseek-tts";
export const LOCAL_STT_PROVIDER_ID = "dsh-voice-suite-local-stt";
export const CONFIG_VERSION = 3;

export const DEFAULT_AUTO_SPEAK_PROMPT = [
  "如果你这次回复适合用语音播报，请在回复末尾附上一小段放在 <{{tag}}>...</{{tag}}> 标签内的语音总结：",
  "- 不要长篇大论，不要复述正文细节，直接用 1～3 句简短自然的口语说出核心结论或重点即可；",
  "- 标签内只写纯文本口语，不要包含 Markdown 标记、代码块、列表符号、表格或链接；",
  "- 如果本次回复没有需要朗读的重点，不要输出该标签；后台会自动抓取标签内容并分段播放。",
].join("\n");

const MODIFIER_ORDER = ["control", "alt", "shift", "meta"];
const VALID_MOUSE_BUTTONS = new Set([1, 2, 3, 4]);
const VALID_VOICE_MODES = new Set(["toggle", "hold"]);
const VALID_RESPONSE_FORMATS = new Set(["auto", "wav", "pcm", "mp3", "ogg", "flac"]);
const VALID_LIFECYCLE_MODES = new Set(["on-demand", "resident", "external"]);

export function findDshHome() {
  const env = process.env.DSH_HOME;
  if (typeof env === "string" && env.trim().length > 0) {
    return path.resolve(env.trim());
  }
  return path.resolve(os.homedir(), ".dsh");
}

export function storePath(dshHome) {
  return path.join(dshHome ? path.resolve(dshHome) : findDshHome(), "voice-suite.json");
}

export function defaultCacheDir(dshHome) {
  return path.join(dshHome ? path.resolve(dshHome) : findDshHome(), "voice-suite-cache");
}

export function resolveCacheDir(ttsCfg, dshHome) {
  const custom = typeof ttsCfg?.cache?.dir === "string" ? ttsCfg.cache.dir.trim() : "";
  return custom ? path.resolve(custom) : defaultCacheDir(dshHome);
}

export function defaultConfig() {
  return {
    version: CONFIG_VERSION,
    shortcuts: {
      voiceInput: {
        enabled: true,
        trigger: { kind: "mouse", button: 3, modifiers: [] },
        mode: "toggle",
        holdMinMs: 180,
        allowInEditable: true,
        preventMouseNavigation: true,
        autoFocusInputAfterInsert: false,
        showToast: true,
      },
    },
    stt: {
      autoFocusAfterTranscript: false,
      custom: {
        enabled: false,
        providerId: LOCAL_STT_PROVIDER_ID,
        displayName: "自定义 STT (Voice Suite)",
        endpointUrl: "http://127.0.0.1:8080/v1/audio/transcriptions",
        requestBodyJson: JSON.stringify(
          {
            model: "whisper-1",
            language: "{{language}}",
          },
          null,
          2,
        ),
        headersJson: "{}",
        fileField: "file",
        textPath: "text",
        timeoutMs: 60000,
        lifecycle: {
          mode: "external",
          startCommand: "",
          healthUrl: "",
          stopProcessName: "",
          startupTimeoutSec: 30,
          idleReleaseSeconds: 300,
        },
      },
    },
    tts: {
      enabled: true,
      providerId: LOCAL_TTS_PROVIDER_ID,
      displayName: "本地 TTS (Voice Suite)",
      endpointUrl: "http://127.0.0.1:8080/v1/audio/speech",
      requestBodyJson: JSON.stringify(
        {
          model: "tts-1",
          input: "{{text}}",
          voice: "default",
          response_format: "wav",
        },
        null,
        2,
      ),
      headersJson: '{"Content-Type": "application/json"}',
      responseFormat: "auto",
      sampleRate: 24000,
      maxCharacters: 300,
      timeoutMs: 60000,
      voices: ["default"],
      lifecycle: {
        mode: "on-demand",
        startCommand: "",
        healthUrl: "http://127.0.0.1:8080/health",
        stopProcessName: "",
        startupTimeoutSec: 30,
        idleReleaseSeconds: 60,
      },
      cache: {
        enabled: true,
        dir: "",
      },
      autoSpeak: {
        enabled: true,
        tagName: "tts",
        autoPlay: true,
        hideFenceInChat: true,
        prompt: DEFAULT_AUTO_SPEAK_PROMPT,
      },
    },
  };
}

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function clampInt(value, min, max, fallback) {
  return Math.round(clampNumber(value, min, max, fallback));
}

function asString(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function asBool(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeModifiers(raw) {
  if (!Array.isArray(raw)) return [];
  const set = new Set();
  for (const item of raw) {
    if (typeof item === "string" && MODIFIER_ORDER.includes(item)) {
      set.add(item);
    }
  }
  return MODIFIER_ORDER.filter((m) => set.has(m));
}

/**
 * Normalize a keyboard or mouse trigger.
 * Mouse button 0 (left click) is explicitly rejected to avoid breaking UI interaction.
 */
export function normalizeTrigger(raw) {
  if (raw === null || raw === undefined || raw === false) return null;
  if (!isPlainObject(raw)) return null;

  const modifiers = normalizeModifiers(raw.modifiers);
  if (raw.kind === "keyboard") {
    const code = typeof raw.code === "string" ? raw.code.trim() : "";
    if (!code || code.length > 40) return null;
    return { kind: "keyboard", code, modifiers };
  }
  if (raw.kind === "mouse") {
    const button = Number(raw.button);
    if (!Number.isInteger(button) || !VALID_MOUSE_BUTTONS.has(button)) return null;
    return { kind: "mouse", button, modifiers };
  }
  return null;
}

export function sanitizeTagName(raw, fallback = "tts") {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim().replace(/^[<`]+|[>`]+$/g, "");
  if (/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(trimmed)) return trimmed;
  return fallback;
}

export function sanitizeProcessName(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().replace(/\.exe$/i, "");
  if (!cleaned) return "";
  if (/^[A-Za-z0-9._-]{1,64}$/.test(cleaned)) return cleaned;
  return "";
}

function normalizeVoices(raw, fallback) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string") {
    list = raw.split(/[\r\n,]+/);
  } else {
    list = fallback;
  }
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out.length > 0 ? out : ["default"];
}

function migrateLegacyHttpFields(src, base) {
  const hasEndpoint = typeof src.endpointUrl === "string" && src.endpointUrl.trim().length > 0;
  const hasBody = typeof src.requestBodyJson === "string";
  if (hasEndpoint && hasBody) {
    return {
      endpointUrl: src.endpointUrl.trim(),
      requestBodyJson: src.requestBodyJson,
      headersJson: asString(src.headersJson, base.headersJson),
      responseFormat: VALID_RESPONSE_FORMATS.has(src.responseFormat) ? src.responseFormat : base.responseFormat,
    };
  }

  // Smoothly migrate v2 customHttp / openai shapes if present
  const legacyCustom = isPlainObject(src.customHttp) ? src.customHttp : null;
  const legacyOpenAi = isPlainObject(src.openai) ? src.openai : null;

  if (legacyCustom && typeof legacyCustom.url === "string" && legacyCustom.url.trim()) {
    return {
      endpointUrl: hasEndpoint ? src.endpointUrl.trim() : legacyCustom.url.trim(),
      requestBodyJson: hasBody ? src.requestBodyJson : asString(legacyCustom.bodyTemplate, base.requestBodyJson),
      headersJson: asString(src.headersJson, asString(legacyCustom.headersJson, base.headersJson)),
      responseFormat: VALID_RESPONSE_FORMATS.has(src.responseFormat)
        ? src.responseFormat
        : (VALID_RESPONSE_FORMATS.has(legacyCustom.responseFormat) ? legacyCustom.responseFormat : base.responseFormat),
    };
  }

  if (legacyOpenAi && typeof legacyOpenAi.baseUrl === "string" && legacyOpenAi.baseUrl.trim()) {
    const bodyObj = {
      model: legacyOpenAi.model || "kokoro",
      input: "{{text}}",
      ...(legacyOpenAi.responseFormat ? { response_format: legacyOpenAi.responseFormat } : {}),
    };
    return {
      endpointUrl: hasEndpoint ? src.endpointUrl.trim() : legacyOpenAi.baseUrl.trim(),
      requestBodyJson: hasBody ? src.requestBodyJson : JSON.stringify(bodyObj, null, 2),
      headersJson: asString(
        src.headersJson,
        legacyOpenAi.apiKey
          ? JSON.stringify({ "Content-Type": "application/json", Authorization: `Bearer ${legacyOpenAi.apiKey}` })
          : base.headersJson,
      ),
      responseFormat: VALID_RESPONSE_FORMATS.has(src.responseFormat)
        ? src.responseFormat
        : (VALID_RESPONSE_FORMATS.has(legacyOpenAi.responseFormat) ? legacyOpenAi.responseFormat : base.responseFormat),
    };
  }

  return {
    endpointUrl: hasEndpoint ? src.endpointUrl.trim() : base.endpointUrl,
    requestBodyJson: hasBody ? src.requestBodyJson : base.requestBodyJson,
    headersJson: asString(src.headersJson, base.headersJson),
    responseFormat: VALID_RESPONSE_FORMATS.has(src.responseFormat) ? src.responseFormat : base.responseFormat,
  };
}

export function normalizeTtsConfig(raw, base = defaultConfig().tts) {
  const src = isPlainObject(raw) ? raw : {};
  const lcSrc = isPlainObject(src.lifecycle) ? src.lifecycle : {};
  const cacheSrc = isPlainObject(src.cache) ? src.cache : {};
  const asSrc = isPlainObject(src.autoSpeak) ? src.autoSpeak : {};

  const providerIdRaw = asString(src.providerId, base.providerId).trim();
  const providerId = providerIdRaw && providerIdRaw !== DEEPSEEK_TTS_PROVIDER_ID
    ? providerIdRaw
    : LOCAL_TTS_PROVIDER_ID;

  const migrated = migrateLegacyHttpFields(src, base);

  return {
    enabled: asBool(src.enabled, base.enabled),
    providerId,
    displayName: asString(src.displayName, base.displayName).trim() || base.displayName,
    endpointUrl: migrated.endpointUrl,
    requestBodyJson: migrated.requestBodyJson,
    headersJson: migrated.headersJson,
    responseFormat: migrated.responseFormat,
    sampleRate: clampInt(src.sampleRate, 8000, 48000, base.sampleRate),
    maxCharacters: clampInt(src.maxCharacters, 50, 5000, base.maxCharacters),
    timeoutMs: clampInt(src.timeoutMs, 3000, 300000, base.timeoutMs),
    voices: normalizeVoices(src.voices, base.voices),
    lifecycle: {
      mode: VALID_LIFECYCLE_MODES.has(lcSrc.mode) ? lcSrc.mode : base.lifecycle.mode,
      startCommand: asString(lcSrc.startCommand, base.lifecycle.startCommand).trim(),
      healthUrl: asString(lcSrc.healthUrl, base.lifecycle.healthUrl).trim(),
      stopProcessName: Object.prototype.hasOwnProperty.call(lcSrc, "stopProcessName")
        ? sanitizeProcessName(lcSrc.stopProcessName)
        : base.lifecycle.stopProcessName,
      startupTimeoutSec: clampInt(lcSrc.startupTimeoutSec, 5, 180, base.lifecycle.startupTimeoutSec),
      idleReleaseSeconds: clampInt(lcSrc.idleReleaseSeconds, 0, 3600, base.lifecycle.idleReleaseSeconds),
    },
    cache: {
      enabled: asBool(cacheSrc.enabled, base.cache.enabled),
      dir: asString(cacheSrc.dir, base.cache.dir).trim(),
    },
    autoSpeak: {
      enabled: asBool(asSrc.enabled, base.autoSpeak.enabled),
      tagName: sanitizeTagName(asSrc.tagName, base.autoSpeak.tagName),
      autoPlay: asBool(asSrc.autoPlay, base.autoSpeak.autoPlay),
      hideFenceInChat: asBool(asSrc.hideFenceInChat, base.autoSpeak.hideFenceInChat),
      prompt: (typeof asSrc.prompt === "string" ? asSrc.prompt : base.autoSpeak.prompt).slice(0, 8000),
    },
  };
}

export function normalizeSttCustomConfig(raw, base = defaultConfig().stt.custom) {
  const src = isPlainObject(raw) ? raw : {};
  const lcSrc = isPlainObject(src.lifecycle) ? src.lifecycle : {};
  const baseLc = base.lifecycle || {
    mode: "external",
    startCommand: "",
    healthUrl: "",
    stopProcessName: "",
    startupTimeoutSec: 30,
    idleReleaseSeconds: 300,
  };
  const providerIdRaw = asString(src.providerId, base.providerId).trim();
  const providerId = providerIdRaw && providerIdRaw !== "auto"
    ? providerIdRaw
    : LOCAL_STT_PROVIDER_ID;
  const fileFieldRaw = asString(src.fileField, base.fileField).trim();
  const fileField = /^[A-Za-z0-9_.-]{1,40}$/.test(fileFieldRaw) ? fileFieldRaw : base.fileField;
  return {
    enabled: asBool(src.enabled, base.enabled),
    providerId,
    displayName: asString(src.displayName, base.displayName).trim() || base.displayName,
    endpointUrl: asString(src.endpointUrl, base.endpointUrl).trim() || base.endpointUrl,
    requestBodyJson: asString(src.requestBodyJson, base.requestBodyJson),
    headersJson: asString(src.headersJson, base.headersJson),
    fileField,
    textPath: asString(src.textPath, base.textPath).trim() || "text",
    timeoutMs: clampInt(src.timeoutMs, 3000, 300000, base.timeoutMs),
    lifecycle: {
      mode: VALID_LIFECYCLE_MODES.has(lcSrc.mode) ? lcSrc.mode : baseLc.mode,
      startCommand: asString(lcSrc.startCommand, baseLc.startCommand).trim(),
      healthUrl: asString(lcSrc.healthUrl, baseLc.healthUrl).trim(),
      stopProcessName: Object.prototype.hasOwnProperty.call(lcSrc, "stopProcessName")
        ? sanitizeProcessName(lcSrc.stopProcessName)
        : baseLc.stopProcessName,
      startupTimeoutSec: clampInt(lcSrc.startupTimeoutSec, 5, 180, baseLc.startupTimeoutSec),
      idleReleaseSeconds: clampInt(lcSrc.idleReleaseSeconds, 0, 3600, baseLc.idleReleaseSeconds),
    },
  };
}

export function normalizeConfig(raw) {
  const base = defaultConfig();
  const src = isPlainObject(raw) ? raw : {};
  const scSrc = isPlainObject(src.shortcuts) ? src.shortcuts : {};
  const viSrc = isPlainObject(scSrc.voiceInput) ? scSrc.voiceInput : {};
  const sttSrc = isPlainObject(src.stt) ? src.stt : {};

  const viTrigger = Object.prototype.hasOwnProperty.call(viSrc, "trigger")
    ? normalizeTrigger(viSrc.trigger)
    : base.shortcuts.voiceInput.trigger;

  return {
    version: CONFIG_VERSION,
    shortcuts: {
      voiceInput: {
        enabled: asBool(viSrc.enabled, base.shortcuts.voiceInput.enabled),
        trigger: viTrigger,
        mode: VALID_VOICE_MODES.has(viSrc.mode) ? viSrc.mode : base.shortcuts.voiceInput.mode,
        holdMinMs: clampInt(viSrc.holdMinMs, 50, 2000, base.shortcuts.voiceInput.holdMinMs),
        allowInEditable: asBool(viSrc.allowInEditable, base.shortcuts.voiceInput.allowInEditable),
        preventMouseNavigation: asBool(
          viSrc.preventMouseNavigation,
          base.shortcuts.voiceInput.preventMouseNavigation,
        ),
        autoFocusInputAfterInsert: asBool(
          viSrc.autoFocusInputAfterInsert,
          base.shortcuts.voiceInput.autoFocusInputAfterInsert,
        ),
        showToast: asBool(viSrc.showToast, base.shortcuts.voiceInput.showToast),
      },
    },
    stt: {
      autoFocusAfterTranscript: asBool(
        sttSrc.autoFocusAfterTranscript,
        base.stt.autoFocusAfterTranscript,
      ),
      custom: normalizeSttCustomConfig(sttSrc.custom, base.stt.custom),
    },
    tts: normalizeTtsConfig(src.tts, base.tts),
  };
}

export function mergeConfig(current, patch) {
  const base = normalizeConfig(current);
  const src = isPlainObject(patch) ? patch : {};
  const scPatch = isPlainObject(src.shortcuts) ? src.shortcuts : {};
  const sttPatch = isPlainObject(src.stt) ? src.stt : {};
  const ttsPatch = isPlainObject(src.tts) ? src.tts : {};

  return normalizeConfig({
    ...base,
    shortcuts: {
      voiceInput: {
        ...base.shortcuts.voiceInput,
        ...(isPlainObject(scPatch.voiceInput) ? scPatch.voiceInput : {}),
      },
    },
    stt: {
      ...base.stt,
      ...sttPatch,
      custom: {
        ...base.stt.custom,
        ...(isPlainObject(sttPatch.custom) ? sttPatch.custom : {}),
        lifecycle: {
          ...base.stt.custom.lifecycle,
          ...(isPlainObject(sttPatch.custom?.lifecycle) ? sttPatch.custom.lifecycle : {}),
        },
      },
    },
    tts: {
      ...base.tts,
      ...ttsPatch,
      lifecycle: {
        ...base.tts.lifecycle,
        ...(isPlainObject(ttsPatch.lifecycle) ? ttsPatch.lifecycle : {}),
      },
      cache: {
        ...base.tts.cache,
        ...(isPlainObject(ttsPatch.cache) ? ttsPatch.cache : {}),
      },
      autoSpeak: {
        ...base.tts.autoSpeak,
        ...(isPlainObject(ttsPatch.autoSpeak) ? ttsPatch.autoSpeak : {}),
      },
    },
  });
}

export function loadConfig(filePath = storePath()) {
  try {
    if (!fs.existsSync(filePath)) return defaultConfig();
    const rawText = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(rawText);
    return normalizeConfig(parsed);
  } catch {
    return defaultConfig();
  }
}

export function saveConfig(doc, filePath = storePath()) {
  const normalized = normalizeConfig(doc);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const content = `${JSON.stringify(normalized, null, 2)}\n`;
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      // Windows fallback when destination exists and is temporarily locked/open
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
  return normalized;
}
