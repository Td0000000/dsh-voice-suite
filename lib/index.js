// dsh-voice-suite Host entry plugin (DSH 0.4.x).
import fs from "node:fs";
import path from "node:path";
import { checkFfmpegAvailable } from "./audio.js";
import { clearCache, inspectCache, openCacheDir, writeCachedWav } from "./audio-cache.js";
import {
  DEFAULT_AUTO_SPEAK_PROMPT,
  defaultCacheDir,
  loadConfig,
  mergeConfig,
  normalizeTtsConfig,
  resolveCacheDir,
  saveConfig,
  storePath,
} from "./config.js";
import { createSttBridge } from "./stt-bridge.js";
import { createTagAutoSpeak } from "./tag-autospeak.js";
import { createTtsBridge } from "./tts-bridge.js";
import { computeSynthesisCacheKey, synthesizeWithEngine, validateEngineConfig } from "./tts-engines.js";
import { createServerLifecycle, createTtsLifecycle } from "./tts-lifecycle.js";

export const name = "dsh-voice-suite";
export const inject = [];
export const BUILD = "0.6.1";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_TEST_PCM_BYTES = 8 * 1024 * 1024;

function writeJson(res, status, payload) {
  res.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("请求体过大");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text);
}

function installWebRoutes(ctx, { getConfig, setConfig, reloadFromDisk, lifecycle, sttLifecycle, ttsBridge, autoSpeak, sttBridge }) {
  ctx.inject(["webServer"], (host) => {
    host.effect(() => {
      const disposers = [];
      const retryTimers = new Set();

      const registerRoute = (route, attempt = 0) => {
        try {
          disposers.push(host.webServer.register(route));
          return true;
        } catch (err) {
          if (attempt < 6) {
            const timer = setTimeout(() => {
              retryTimers.delete(timer);
              registerRoute(route, attempt + 1);
            }, 120 * (attempt + 1));
            retryTimers.add(timer);
            return false;
          }
          console.warn(`[dsh-voice-suite] register route ${route?.path} failed:`, err);
          return false;
        }
      };

      const buildCacheStatus = (ttsCfg = getConfig().tts) => ({
        enabled: ttsCfg?.cache?.enabled !== false,
        configuredDir: ttsCfg?.cache?.dir || "",
        defaultDir: defaultCacheDir(),
        ...inspectCache(resolveCacheDir(ttsCfg)),
      });

      const buildState = () => ({
        ok: true,
        build: BUILD,
        platform: process.platform,
        hasFfmpeg: checkFfmpegAvailable(),
        defaultAutoSpeakPrompt: DEFAULT_AUTO_SPEAK_PROMPT,
        config: getConfig(),
        ttsStatus: ttsBridge.getStatus(),
        lifecycleStatus: lifecycle.getStatus(),
        sttLifecycleStatus: sttLifecycle.getStatus(),
        cacheStatus: buildCacheStatus(),
        autoSpeakStatus: autoSpeak.getStatus(),
        sttStatus: sttBridge.getStatus(),
      });

      const methodGuard = (req, res, expected) => {
        if (req.method !== expected) {
          res.writeHead(405, { allow: expected });
          res.end();
          return false;
        }
        return true;
      };

      // GET /dsh-voice-suite/state
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/state",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "GET")) return;
          try {
            await reloadFromDisk();
            await lifecycle.refreshHealth();
            await sttLifecycle.refreshHealth();
            writeJson(res, 200, buildState());
          } catch (err) {
            writeJson(res, 500, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/config
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/config",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const next = mergeConfig(getConfig(), body);
            const saved = saveConfig(next);
            setConfig(saved);
            await ttsBridge.sync();
            await sttBridge.sync();
            autoSpeak.sync();
            await lifecycle.refreshHealth();
            writeJson(res, 200, buildState());
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/tts/takeover
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/takeover",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const mode = body?.mode === "deepseek" ? "deepseek" : "local";
            const ttsStatus = await ttsBridge.takeover(mode);
            writeJson(res, 200, { ok: true, ttsStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/tts/voice
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/voice",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const ttsStatus = await ttsBridge.configureVoice(body?.voice);
            writeJson(res, 200, { ok: true, ttsStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/tts/read-aloud-config
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/read-aloud-config",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const ttsStatus = await ttsBridge.updateReadAloudPacing(body || {});
            writeJson(res, 200, { ok: true, ttsStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/tts/server/start
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/server/start",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const lifecycleStatus = await lifecycle.start();
            writeJson(res, 200, { ok: true, lifecycleStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err), lifecycleStatus: lifecycle.getStatus() });
          }
        },
      });

      // POST /dsh-voice-suite/tts/server/stop
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/server/stop",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const lifecycleStatus = await lifecycle.stop();
            writeJson(res, 200, { ok: true, lifecycleStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err), lifecycleStatus: lifecycle.getStatus() });
          }
        },
      });

      // POST /dsh-voice-suite/tts/cache/open
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/cache/open",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const ttsCfg = getConfig().tts;
            openCacheDir(resolveCacheDir(ttsCfg));
            writeJson(res, 200, { ok: true, cacheStatus: buildCacheStatus(ttsCfg) });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/tts/cache/clear
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/cache/clear",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const ttsCfg = getConfig().tts;
            const cleared = clearCache(resolveCacheDir(ttsCfg));
            writeJson(res, 200, {
              ok: true,
              deletedCount: cleared.deletedCount,
              freedBytes: cleared.freedBytes,
              cacheStatus: buildCacheStatus(ttsCfg),
            });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/tts/test
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/tts/test",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          const abortController = new AbortController();
          const onClose = () => abortController.abort();
          res.once("close", onClose);
          let release = () => {};
          try {
            const body = await readJsonBody(req);
            const text = typeof body?.text === "string" && body.text.trim()
              ? body.text.trim()
              : "你好，这是本地语音合成的测试试听。";
            const ttsCfg = body?.ttsConfig
              ? normalizeTtsConfig(body.ttsConfig, getConfig().tts)
              : getConfig().tts;
            const validation = validateEngineConfig(ttsCfg);
            if (!validation.ok) {
              writeJson(res, 400, { ok: false, error: validation.message });
              return;
            }
            const voice = typeof body?.voice === "string" && body.voice.trim()
              ? body.voice.trim()
              : (ttsCfg.voices?.[0] || "");

            release = await lifecycle.acquireLease(abortController.signal);
            const startedAt = performance.now();
            const chunks = [];
            let totalBytes = 0;

            for await (const chunk of synthesizeWithEngine(ttsCfg, { text, voice }, abortController.signal)) {
              totalBytes += chunk.byteLength;
              if (totalBytes > MAX_TEST_PCM_BYTES) {
                throw new Error("试听音频超出 8 MiB 上限，请缩短测试文本");
              }
              chunks.push(chunk);
            }

            const pcm = chunks.length === 0 ? Buffer.alloc(0) : (chunks.length === 1 ? chunks[0] : Buffer.concat(chunks));
            const evenLen = pcm.byteLength - (pcm.byteLength % 2);
            const trimmed = evenLen === pcm.byteLength ? pcm : pcm.subarray(0, evenLen);
            const elapsedMs = Math.round(performance.now() - startedAt);
            const sampleRate = ttsCfg.sampleRate || 24000;
            const durationMs = Math.round(((trimmed.byteLength / 2) / sampleRate) * 1000);

            if (ttsCfg.cache?.enabled !== false && trimmed.byteLength > 0) {
              try {
                writeCachedWav(
                  resolveCacheDir(ttsCfg),
                  computeSynthesisCacheKey(ttsCfg, { text, voice }),
                  trimmed,
                  sampleRate,
                );
              } catch {
                // cache write is best-effort
              }
            }

            writeJson(res, 200, {
              ok: true,
              sampleRate,
              pcmBase64: trimmed.toString("base64"),
              bytes: trimmed.byteLength,
              durationMs,
              elapsedMs,
              lifecycleStatus: lifecycle.getStatus(),
              cacheStatus: buildCacheStatus(ttsCfg),
            });
          } catch (err) {
            if (!res.writableEnded) {
              writeJson(res, 400, { ok: false, error: String(err?.message || err) });
            }
          } finally {
            release();
            res.off("close", onClose);
          }
        },
      });

      // GET /dsh-voice-suite/autospeak/events (SSE)
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/autospeak/events",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "GET")) return;
          autoSpeak.attachSse(req, res);
        },
      });

      // POST /dsh-voice-suite/autospeak/segment
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/autospeak/segment",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          const abortController = new AbortController();
          const onClose = () => abortController.abort();
          res.once("close", onClose);
          try {
            const body = await readJsonBody(req);
            const result = await autoSpeak.synthesizeSegment(body || {}, abortController.signal);
            writeJson(res, 200, { ok: true, ...result, lifecycleStatus: lifecycle.getStatus() });
          } catch (err) {
            if (!res.writableEnded) {
              writeJson(res, 400, { ok: false, error: String(err?.message || err) });
            }
          } finally {
            res.off("close", onClose);
          }
        },
      });

      // POST /dsh-voice-suite/autospeak/done
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/autospeak/done",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const released = autoSpeak.finishJob(body?.jobId);
            writeJson(res, 200, { ok: true, released, lifecycleStatus: lifecycle.getStatus() });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/stt/configure
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/stt/configure",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const sttStatus = await sttBridge.configureStt(body);
            writeJson(res, 200, { ok: true, sttStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/stt/takeover
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/stt/takeover",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const mode = body?.mode === "custom" ? "custom" : "official";
            if (mode === "custom") {
              const next = mergeConfig(getConfig(), {
                stt: {
                  custom: {
                    ...(body?.custom && typeof body.custom === "object" ? body.custom : {}),
                    enabled: true,
                  },
                },
              });
              const saved = saveConfig(next);
              setConfig(saved);
            }
            const sttStatus = await sttBridge.takeover(mode);
            writeJson(res, 200, { ok: true, sttStatus, config: getConfig() });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      // POST /dsh-voice-suite/stt/server/start
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/stt/server/start",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const sttLifecycleStatus = await sttLifecycle.start();
            writeJson(res, 200, { ok: true, sttLifecycleStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err), sttLifecycleStatus: sttLifecycle.getStatus() });
          }
        },
      });

      // POST /dsh-voice-suite/stt/server/stop
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/stt/server/stop",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const sttLifecycleStatus = await sttLifecycle.stop();
            writeJson(res, 200, { ok: true, sttLifecycleStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err), sttLifecycleStatus: sttLifecycle.getStatus() });
          }
        },
      });

      // POST /dsh-voice-suite/stt/limits
      registerRoute({
        kind: "exact",
        path: "/dsh-voice-suite/stt/limits",
        handler: async (req, res) => {
          if (!methodGuard(req, res, "POST")) return;
          try {
            const body = await readJsonBody(req);
            const sttStatus = await sttBridge.updateLimits(body || {});
            writeJson(res, 200, { ok: true, sttStatus });
          } catch (err) {
            writeJson(res, 400, { ok: false, error: String(err?.message || err) });
          }
        },
      });

      return () => {
        for (const timer of retryTimers) clearTimeout(timer);
        retryTimers.clear();
        for (let i = disposers.length - 1; i >= 0; i -= 1) {
          try {
            disposers[i]?.();
          } catch {
            // ignore
          }
        }
      };
    });
  });
}

export function apply(ctx) {
  const cfgFile = storePath();
  let currentConfig = loadConfig(cfgFile);
  let lastJson = JSON.stringify(currentConfig);
  const getConfig = () => currentConfig;
  const setConfig = (next) => {
    currentConfig = next;
    lastJson = JSON.stringify(next);
  };

  const lifecycle = createTtsLifecycle(ctx, getConfig);
  const sttLifecycle = createServerLifecycle(
    ctx,
    () => getConfig()?.stt?.custom?.lifecycle,
    () => getConfig()?.stt?.custom?.endpointUrl,
  );
  const ttsBridge = createTtsBridge(ctx, getConfig, lifecycle);
  const autoSpeak = createTagAutoSpeak(ctx, { getConfig, lifecycle });
  const sttBridge = createSttBridge(ctx, getConfig, sttLifecycle);

  const reloadFromDisk = async () => {
    const next = loadConfig(cfgFile);
    const nextJson = JSON.stringify(next);
    if (nextJson === lastJson) return false;
    currentConfig = next;
    lastJson = nextJson;
    await ttsBridge.sync();
    await sttBridge.sync();
    autoSpeak.sync();
    return true;
  };

  // Watch voice-suite.json directory so external edits sync automatically.
  ctx.effect(() => {
    let watcher = null;
    let debounceTimer = null;
    const cfgDir = path.dirname(cfgFile);
    const cfgBase = path.basename(cfgFile);
    try {
      fs.mkdirSync(cfgDir, { recursive: true });
      watcher = fs.watch(cfgDir, (_event, filename) => {
        if (filename && String(filename) !== cfgBase) return;
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          void reloadFromDisk().catch(() => {});
        }, 250);
      });
    } catch {
      // Filesystem watching is best-effort; GET /state always reloads from disk.
    }
    return () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (watcher) {
        try {
          watcher.close();
        } catch {
          // ignore
        }
        watcher = null;
      }
    };
  });

  installWebRoutes(ctx, { getConfig, setConfig, reloadFromDisk, lifecycle, sttLifecycle, ttsBridge, autoSpeak, sttBridge });
}
