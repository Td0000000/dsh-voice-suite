// Preset-isolated tag-based auto-speak hub (Host side).
// IMPORTANT:
// - Never registers a global systemPrompt section.
// - Never listens to global session/event messages.
// - When `tts.autoSpeak.enabled === true`, publishes `dsh-voice-suite-autospeak`
//   to `Symbol.for("dsh.presetPlugins")` so preset editors list it under「非官方插件」
//   and users opt in ONLY for the specific main presets they choose.
import crypto from "node:crypto";
import { readCachedPcm, writeCachedWav } from "./audio-cache.js";
import {
  getPresetPluginRegistry,
  listMountedPresets,
  setHostBridge,
} from "./autospeak-hub.js";
import { resolveCacheDir, sanitizeTagName } from "./config.js";
import { computeSynthesisCacheKey, synthesizeWithEngine, validateEngineConfig } from "./tts-engines.js";

export const AUTO_SPEAK_PLUGIN_ID = "dsh-voice-suite-autospeak";
export const AUTO_SPEAK_PROMPT_SECTION = "dsh-voice-suite:auto-speak";
export const AUTO_SPEAK_PROMPT_ORDER = 2950;

const AUTOSPEAK_PLUGIN_URL = new URL("./autospeak-plugin.js", import.meta.url).href;
const MAX_SEEN_MESSAGES = 200;
const MAX_RECENT_JOBS = 20;
const MAX_SEGMENT_PCM_BYTES = 8 * 1024 * 1024;
const JOB_LEASE_EXPIRY_MS = 120_000;
const SSE_HEARTBEAT_MS = 20_000;

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isSubagent(session) {
  const header = session?.header;
  if (!header || typeof header !== "object") return false;
  return header.origin === "subagent" || Boolean(header.parentSession);
}

/**
 * Extract speech text wrapped in either:
 *   1. Fenced code block: ```<tagName>\n...\n```
 *   2. XML tag: <tagName>...</tagName> (or with attributes)
 * Unrelated fenced code blocks (e.g. ```xml ... ```) are ignored.
 */
export function extractTaggedSpeech(markdown, tagName = "tts") {
  if (typeof markdown !== "string" || !markdown) return null;
  const tag = sanitizeTagName(tagName, "tts");
  const tagLower = tag.toLowerCase();
  const xmlRegex = new RegExp(`<${escapeRegExp(tag)}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapeRegExp(tag)}>`, "gi");

  const extracted = [];
  const fenceRegex = /```([A-Za-z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;

  const collectXmlFromPlain = (segment) => {
    xmlRegex.lastIndex = 0;
    let xmlMatch;
    while ((xmlMatch = xmlRegex.exec(segment)) !== null) {
      const content = String(xmlMatch[1] || "").trim();
      if (content) extracted.push(content);
    }
  };

  while ((match = fenceRegex.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      collectXmlFromPlain(markdown.slice(lastIndex, match.index));
    }
    const lang = (match[1] || "").trim().toLowerCase();
    if (lang === tagLower) {
      const content = String(match[2] || "").trim();
      if (content) extracted.push(content);
    }
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < markdown.length) {
    collectXmlFromPlain(markdown.slice(lastIndex));
  }

  if (extracted.length === 0) return null;
  return extracted.join("\n").trim() || null;
}

/**
 * Split clean speech text into sentence-aligned segments <= maxChars.
 */
export function splitSpeechSegments(text, maxChars = 300) {
  const clean = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  const limit = Math.max(50, Math.floor(Number(maxChars) || 300));
  if (clean.length <= limit) return [clean];

  const segments = [];
  let cursor = 0;
  while (cursor < clean.length) {
    if (cursor + limit >= clean.length) {
      const tail = clean.slice(cursor).trim();
      if (tail) segments.push(tail);
      break;
    }
    const windowStr = clean.slice(cursor, cursor + limit);
    const strong = windowStr.match(/[\s\S]*([。！？；.!?;]|\n)/);
    let cut = strong && strong[0].length > limit * 0.25 ? strong[0].length : 0;
    if (!cut) {
      const weak = windowStr.match(/[\s\S]*([，,、])/);
      cut = weak && weak[0].length > limit * 0.35 ? weak[0].length : limit;
    }
    const part = clean.slice(cursor, cursor + cut).trim();
    if (part) segments.push(part);
    cursor += cut;
  }
  return segments.filter(Boolean);
}

export function buildAutoSpeakPrompt(config) {
  const asCfg = config?.tts?.autoSpeak;
  const raw = typeof asCfg?.prompt === "string" ? asCfg.prompt.trim() : "";
  if (!raw) return "";
  const tag = sanitizeTagName(asCfg?.tagName, "tts");
  return raw.replace(/\{\{\s*tag\s*\}\}/g, tag);
}

export function createTagAutoSpeak(ctx, { getConfig, lifecycle }) {
  let disposeRegistry = null;
  let disposed = false;
  let lastError = null;
  let lastJob = null;

  const seenMessages = new Set();
  const recentJobs = new Map();
  const sseClients = new Map(); // res -> heartbeat timer
  const jobLeases = new Map(); // jobId -> { release, timer }

  const unregisterPresetPlugin = () => {
    if (!disposeRegistry) return;
    const fn = disposeRegistry;
    disposeRegistry = null;
    try {
      fn();
    } catch {
      // ignore teardown errors
    }
  };

  const buildDescriptor = () => ({
    id: AUTO_SPEAK_PLUGIN_ID,
    pluginName: "dsh-voice-suite/autospeak-plugin",
    moduleUrl: AUTOSPEAK_PLUGIN_URL,
    sourcePackage: "dsh-voice-suite",
    name: "AI 标签自动朗读（语音增强）",
    nameEn: "AI tag auto-speak (Voice suite)",
    category: "非官方插件",
    description:
      "仅在当前预设的主对话中注入 <tts> 要点播报提示词，并在回复结束后自动提取切片播报；绝不向全局预设或子 Agent 暴露。",
    descriptionEn:
      "Injects <tts> speech-summary prompt and auto-plays tagged summaries strictly inside this preset's main conversation (never exposed globally or to subagents).",
    subagentCompatible: false,
    buildRows: ({ presetId, previewOnly, subagentOnly } = {}) => [
      {
        id: AUTO_SPEAK_PLUGIN_ID,
        name: AUTOSPEAK_PLUGIN_URL,
        config: {
          ...(presetId ? { presetId } : {}),
          ...(previewOnly ? { previewOnly: true } : {}),
          ...(subagentOnly ? { subagentOnly: true } : {}),
        },
      },
    ],
  });

  const sync = () => {
    if (disposed) return;
    const enabled = Boolean(getConfig()?.tts?.autoSpeak?.enabled);
    if (!enabled) {
      unregisterPresetPlugin();
      lastError = null;
      return;
    }
    if (!disposeRegistry) {
      try {
        disposeRegistry = getPresetPluginRegistry().register(buildDescriptor());
        lastError = null;
      } catch (err) {
        lastError = String(err?.message || err);
      }
    }
  };

  const closeSseClient = (res) => {
    const timer = sseClients.get(res);
    if (timer !== undefined) {
      clearInterval(timer);
      sseClients.delete(res);
    }
  };

  const broadcastSse = (eventName, payload) => {
    if (sseClients.size === 0) return;
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of [...sseClients.keys()]) {
      try {
        if (res.writableEnded || res.destroyed) {
          closeSseClient(res);
          continue;
        }
        res.write(frame);
      } catch {
        closeSseClient(res);
      }
    }
  };

  const rememberSeen = (key) => {
    seenMessages.add(key);
    if (seenMessages.size > MAX_SEEN_MESSAGES) {
      const oldest = seenMessages.values().next().value;
      if (oldest !== undefined) seenMessages.delete(oldest);
    }
  };

  const rememberJob = (job) => {
    recentJobs.set(job.jobId, job);
    lastJob = {
      jobId: job.jobId,
      messageId: job.messageId,
      presetId: job.presetId || "",
      segmentCount: job.segments.length,
      createdAt: job.createdAt,
    };
    if (recentJobs.size > MAX_RECENT_JOBS) {
      const oldest = recentJobs.keys().next().value;
      if (oldest !== undefined) recentJobs.delete(oldest);
    }
  };

  const finishJob = (jobId) => {
    if (!jobId) return false;
    const record = jobLeases.get(jobId);
    if (!record) return false;
    jobLeases.delete(jobId);
    if (record.timer) clearTimeout(record.timer);
    try {
      record.release();
    } catch {
      // ignore
    }
    return true;
  };

  const ensureJobLease = async (jobId, signal) => {
    if (!lifecycle) return () => {};
    if (!jobId) {
      return lifecycle.acquireLease(signal);
    }
    const existing = jobLeases.get(jobId);
    if (existing) {
      if (existing.timer) clearTimeout(existing.timer);
      existing.timer = setTimeout(() => finishJob(jobId), JOB_LEASE_EXPIRY_MS);
      return () => {};
    }
    const release = await lifecycle.acquireLease(signal);
    const timer = setTimeout(() => finishJob(jobId), JOB_LEASE_EXPIRY_MS);
    jobLeases.set(jobId, { release, timer });
    return () => {};
  };

  const synthesizeSegment = async ({ jobId, text, voice }, signal) => {
    const cleanText = typeof text === "string" ? text.trim() : "";
    if (!cleanText) throw new Error("待合成文本为空");
    const ttsCfg = getConfig().tts;
    const validation = validateEngineConfig(ttsCfg);
    if (!validation.ok) throw new Error(validation.message);

    const sampleRate = ttsCfg.sampleRate || 24000;
    const cacheEnabled = ttsCfg.cache?.enabled !== false;
    const cacheDir = resolveCacheDir(ttsCfg);
    const cacheKey = computeSynthesisCacheKey(ttsCfg, { text: cleanText, voice });

    if (cacheEnabled) {
      const cached = readCachedPcm(cacheDir, cacheKey, sampleRate);
      if (cached) {
        const durationMs = Math.round(((cached.byteLength / 2) / sampleRate) * 1000);
        return {
          sampleRate,
          pcmBase64: cached.toString("base64"),
          bytes: cached.byteLength,
          durationMs,
          elapsedMs: 0,
          cached: true,
        };
      }
    }

    const perCallRelease = await ensureJobLease(jobId, signal);
    const startedAt = performance.now();
    try {
      const chunks = [];
      let totalBytes = 0;
      for await (const chunk of synthesizeWithEngine(ttsCfg, { text: cleanText, voice }, signal)) {
        totalBytes += chunk.byteLength;
        if (totalBytes > MAX_SEGMENT_PCM_BYTES) {
          throw new Error("单段音频超出 8 MiB 上限");
        }
        chunks.push(chunk);
      }
      const pcm = chunks.length === 0 ? Buffer.alloc(0) : (chunks.length === 1 ? chunks[0] : Buffer.concat(chunks));
      const evenLen = pcm.byteLength - (pcm.byteLength % 2);
      const trimmed = evenLen === pcm.byteLength ? pcm : pcm.subarray(0, evenLen);
      const elapsedMs = Math.round(performance.now() - startedAt);
      const durationMs = Math.round(((trimmed.byteLength / 2) / sampleRate) * 1000);

      if (cacheEnabled && trimmed.byteLength > 0) {
        try {
          writeCachedWav(cacheDir, cacheKey, trimmed, sampleRate);
        } catch {
          // cache write is best-effort
        }
      }

      return {
        sampleRate,
        pcmBase64: trimmed.toString("base64"),
        bytes: trimmed.byteLength,
        durationMs,
        elapsedMs,
        cached: false,
      };
    } finally {
      perCallRelease();
    }
  };

  /**
   * Dispatch a tagged assistant/message strictly from a preset-scoped autospeak-plugin instance.
   * Rejects subagent sessions unconditionally.
   */
  const dispatchAutoSpeak = (session, event, meta = {}) => {
    if (disposed) return false;
    const cfg = getConfig();
    const asCfg = cfg?.tts?.autoSpeak;
    if (!asCfg?.enabled) return false;
    if (event?.type !== "assistant/message") return false;
    if (isSubagent(session)) return false;

    const msg = event?.data?.message;
    const messageId = msg?.id || `${session?.id || "s"}:${event?.seq ?? Date.now()}`;
    if (seenMessages.has(messageId)) return false;

    const content = Array.isArray(msg?.content) ? msg.content : [];
    const markdown = content
      .filter((b) => b && b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("");
    if (!markdown) return false;

    const tagName = sanitizeTagName(asCfg.tagName, "tts");
    const speechText = extractTaggedSpeech(markdown, tagName);
    if (!speechText) return false;

    const segments = splitSpeechSegments(speechText, cfg.tts.maxCharacters || 300);
    if (segments.length === 0) return false;

    rememberSeen(messageId);
    const job = {
      jobId: crypto.randomUUID(),
      sessionId: session?.id || "",
      presetId: typeof meta?.presetId === "string" ? meta.presetId : "",
      messageId,
      tagName,
      segments,
      sampleRate: cfg.tts.sampleRate || 24000,
      autoPlay: Boolean(asCfg.autoPlay),
      createdAt: Date.now(),
    };
    rememberJob(job);
    broadcastSse("speak", job);
    return true;
  };

  const attachSse = (req, res) => {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    res.write(": connected\n\n");

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        closeSseClient(res);
        return;
      }
      try {
        res.write(": ping\n\n");
      } catch {
        closeSseClient(res);
      }
    }, SSE_HEARTBEAT_MS);
    heartbeat.unref?.();
    sseClients.set(res, heartbeat);

    const cleanup = () => closeSseClient(res);
    req?.once?.("close", cleanup);
    res.once("close", cleanup);
  };

  const disposeBridge = setHostBridge({ getConfig, dispatchAutoSpeak });
  sync();

  ctx.effect(() => () => {
    disposed = true;
    unregisterPresetPlugin();
    disposeBridge();
    for (const jobId of [...jobLeases.keys()]) finishJob(jobId);
    for (const res of [...sseClients.keys()]) {
      closeSseClient(res);
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  });

  const getStatus = () => ({
    enabled: Boolean(getConfig()?.tts?.autoSpeak?.enabled),
    scopeMode: "preset-only",
    presetPluginId: AUTO_SPEAK_PLUGIN_ID,
    presetPluginRegistered: Boolean(disposeRegistry),
    mountedPresets: listMountedPresets(),
    tagName: sanitizeTagName(getConfig()?.tts?.autoSpeak?.tagName, "tts"),
    connectedClients: sseClients.size,
    lastJob,
    lastError,
  });

  return {
    sync,
    attachSse,
    synthesizeSegment,
    finishJob,
    dispatchAutoSpeak,
    getStatus,
  };
}
