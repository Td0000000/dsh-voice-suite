// Bridge between dsh-voice-suite local TTS engines and official ctx.textToSpeech / ctx.configEditor.
import { readCachedPcm, writeCachedWav } from "./audio-cache.js";
import { DEEPSEEK_TTS_PROVIDER_ID, LOCAL_TTS_PROVIDER_ID, resolveCacheDir } from "./config.js";
import { computeSynthesisCacheKey, synthesizeWithEngine, validateEngineConfig } from "./tts-engines.js";

const MAX_CACHE_PCM_BYTES = 16 * 1024 * 1024;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readEffectiveEntryConfig(editor, entryId) {
  if (!editor || typeof editor.configuration !== "function") return null;
  try {
    const rows = editor.configuration();
    const match = rows.find((row) => row.entry?.options?.id === entryId);
    if (!match) return null;
    return {
      entry: match.entry,
      config: {
        ...(match.inherited && typeof match.inherited === "object" ? match.inherited : {}),
        ...(match.override && typeof match.override === "object" ? match.override : {}),
      },
    };
  } catch {
    return null;
  }
}

export function createTtsBridge(ctx, getConfig, lifecycle = null) {
  let activeService = null;
  let unregister = null;
  let registeredProviderId = null;
  let lastError = null;
  let disposed = false;
  let syncChain = Promise.resolve();

  const buildProvider = (ttsCfg) => {
    const providerId = ttsCfg.providerId || LOCAL_TTS_PROVIDER_ID;
    const voices = Array.isArray(ttsCfg.voices) && ttsCfg.voices.length > 0
      ? [...ttsCfg.voices]
      : ["default"];

    const validation = validateEngineConfig(ttsCfg);
    const availability = validation.ok
      ? { phase: "ready" }
      : { phase: "failed", message: validation.message };

    return {
      info: {
        id: providerId,
        name: ttsCfg.displayName || "本地 TTS (Voice Suite)",
        location: "host-local",
        audio: {
          encoding: "pcm-s16le",
          sampleRate: ttsCfg.sampleRate || 24000,
        },
        maxCharacters: ttsCfg.maxCharacters || 600,
        voices,
      },
      availability: {
        snapshot: () => availability,
        subscribe: () => () => {},
      },
      async *synthesize(input, signal) {
        const ttsCfg = getConfig().tts;
        const sampleRate = ttsCfg.sampleRate || 24000;
        const cacheEnabled = ttsCfg.cache?.enabled !== false;
        const text = String(input?.text ?? "");
        let cacheDir = "";
        let cacheKey = "";

        if (cacheEnabled && text.trim()) {
          cacheDir = resolveCacheDir(ttsCfg);
          cacheKey = computeSynthesisCacheKey(ttsCfg, input);
          const cached = readCachedPcm(cacheDir, cacheKey, sampleRate);
          if (cached) {
            yield cached;
            return;
          }
        }

        const release = lifecycle ? await lifecycle.acquireLease(signal) : () => {};
        const collected = [];
        let totalBytes = 0;
        let cacheable = cacheEnabled && Boolean(cacheKey);
        try {
          for await (const chunk of synthesizeWithEngine(ttsCfg, input, signal)) {
            if (cacheable) {
              totalBytes += chunk.byteLength;
              if (totalBytes <= MAX_CACHE_PCM_BYTES) {
                collected.push(chunk);
              } else {
                cacheable = false;
                collected.length = 0;
              }
            }
            yield chunk;
          }
          if (cacheable && !signal?.aborted && totalBytes > 0) {
            try {
              const pcm = collected.length === 1 ? collected[0] : Buffer.concat(collected);
              writeCachedWav(cacheDir, cacheKey, pcm, sampleRate);
            } catch {
              // cache write is best-effort
            }
          }
        } finally {
          release();
        }
      },
    };
  };

  const performUnregister = async () => {
    if (!unregister) return;
    const fn = unregister;
    unregister = null;
    registeredProviderId = null;
    try {
      await fn();
    } catch {
      // Service may already be torn down during restart.
    }
  };

  const performSync = async () => {
    if (disposed) return;
    const cfg = getConfig();
    const ttsCfg = cfg?.tts;
    await performUnregister();

    if (!activeService || !ttsCfg?.enabled) {
      lastError = null;
      return;
    }

    const provider = buildProvider(ttsCfg);
    try {
      unregister = activeService.register(provider);
      registeredProviderId = provider.info.id;
      lastError = null;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  };

  const sync = () => {
    const next = syncChain.then(performSync, performSync);
    syncChain = next.catch(() => {});
    return next;
  };

  ctx.inject(["textToSpeech"], (scope) => {
    scope.effect(() => {
      activeService = scope.textToSpeech;
      void sync();
      return async () => {
        if (activeService === scope.textToSpeech) {
          activeService = null;
        }
        await performUnregister();
      };
    });
  });

  ctx.effect(() => async () => {
    disposed = true;
    activeService = null;
    await performUnregister();
  });

  const getStatus = () => {
    const cfg = getConfig();
    const ttsCfg = cfg.tts;
    const validation = validateEngineConfig(ttsCfg);
    const localProviderId = ttsCfg.providerId || LOCAL_TTS_PROVIDER_ID;

    let snapshot = null;
    if (activeService && typeof activeService.snapshot === "function") {
      try {
        snapshot = activeService.snapshot();
      } catch {
        snapshot = null;
      }
    }

    const providers = Array.isArray(snapshot?.providers)
      ? snapshot.providers.map((p) => ({
          id: p.id,
          name: p.name,
          location: p.location,
          sampleRate: p.audio?.sampleRate ?? null,
          maxCharacters: p.maxCharacters ?? null,
          voices: Array.isArray(p.voices) ? p.voices : [],
          activeVoice: p.voice ?? null,
          availability: p.availability ?? { phase: "ready" },
        }))
      : [];

    const selectedProvider = snapshot?.selected ?? null;
    const selectedInfo = providers.find((p) => p.id === selectedProvider) || null;
    const editor = ctx.get?.("configEditor");
    const hasEntry = Boolean(
      editor && typeof editor.entries === "function" &&
        editor.entries().some((e) => e.options?.id === "text-to-speech"),
    );
    const readAloudRow = readEffectiveEntryConfig(editor, "read-aloud");
    const segmentSeconds = Number(readAloudRow?.config?.segmentSeconds) || 30;
    const dispatchBelowSeconds = Number(readAloudRow?.config?.dispatchBelowSeconds) || 15;

    return {
      servicePresent: Boolean(activeService),
      selectedProvider,
      activeVoice: selectedInfo?.activeVoice ?? null,
      selectedVoices: selectedInfo?.voices ?? [],
      providers,
      localRegistered: Boolean(unregister && registeredProviderId),
      localProviderId,
      isTakenOver: Boolean(selectedProvider && selectedProvider === localProviderId),
      canTakeover: hasEntry,
      readAloud: {
        segmentSeconds,
        dispatchBelowSeconds,
        canEdit: Boolean(readAloudRow?.entry),
      },
      validation,
      lastError,
    };
  };

  const configureVoice = async (voice) => {
    if (!activeService || typeof activeService.configure !== "function") {
      throw new Error("未检测到官方 textToSpeech 服务，请先在「插件」中启用官方朗读插件");
    }
    const cleanVoice = typeof voice === "string" ? voice.trim() : "";
    if (!cleanVoice) throw new Error("音色 ID 不能为空");
    await activeService.configure({ voice: cleanVoice });
    return getStatus();
  };

  const updateReadAloudPacing = async ({ segmentSeconds, dispatchBelowSeconds }) => {
    const editor = ctx.get?.("configEditor");
    if (!editor || typeof editor.entries !== "function" || typeof editor.edit !== "function") {
      throw new Error("当前环境不可用 configEditor，无法保存官方朗读分段配置");
    }
    const seg = Math.round(Number(segmentSeconds));
    const below = Math.round(Number(dispatchBelowSeconds));
    if (!Number.isFinite(seg) || seg < 5 || seg > 300) {
      throw new Error("每段朗读时长 (segmentSeconds) 需在 5 到 300 秒之间");
    }
    if (!Number.isFinite(below) || below < 1 || below > 300) {
      throw new Error("预取阈值 (dispatchBelowSeconds) 需在 1 到 300 秒之间");
    }
    const entry = editor.entries().find((e) => e.options?.id === "read-aloud");
    if (!entry) {
      throw new Error("未找到官方 read-aloud 配置项，请先在「插件」中启用官方朗读插件");
    }
    await editor.edit(entry, (current) => ({
      ...current,
      segmentSeconds: seg,
      dispatchBelowSeconds: below,
    }));
    return getStatus();
  };

  const setOfficialProvider = async (targetProviderId) => {
    const editor = ctx.get?.("configEditor");
    if (!editor || typeof editor.entries !== "function" || typeof editor.edit !== "function") {
      throw new Error("当前环境不可用 configEditor，请确认 DSH 桌面端正常运行或手动修改 cordis.patch.yml");
    }
    const entry = editor.entries().find((e) => e.options?.id === "text-to-speech");
    if (!entry) {
      throw new Error("未找到官方 text-to-speech 配置项，请先在「插件」中启用官方朗读插件（read-aloud-bundle）");
    }

    const localId = getConfig().tts.providerId || LOCAL_TTS_PROVIDER_ID;
    if (targetProviderId === localId) {
      await sync();
    }

    await editor.edit(entry, (current) => ({
      ...current,
      defaultProvider: targetProviderId,
    }));

    // Wait briefly for Loader reconciliation to re-inject the restarted textToSpeech service.
    for (let i = 0; i < 15; i += 1) {
      if (activeService) break;
      await wait(50);
    }
    if (activeService && getConfig().tts.enabled) {
      await sync();
    }
    return getStatus();
  };

  const takeover = async (mode) => {
    const localId = getConfig().tts.providerId || LOCAL_TTS_PROVIDER_ID;
    const target = mode === "deepseek" ? DEEPSEEK_TTS_PROVIDER_ID : localId;
    return setOfficialProvider(target);
  };

  return {
    sync,
    getStatus,
    setOfficialProvider,
    takeover,
    configureVoice,
    updateReadAloudPacing,
  };
}
