// Bridge to official ctx.speechToText:
// - Registers an optional custom HTTP STT provider (OpenAI multipart or JSON base64).
// - Supports switching between custom STT and official default providers.
// - Edits audio duration/size limits via ctx.configEditor.
import { LOCAL_STT_PROVIDER_ID, defaultConfig } from "./config.js";
import { transcribeWithEngine, validateSttConfig } from "./stt-engines.js";

const DEFAULT_API_MAX_DURATION = 120;
const DEFAULT_API_MAX_BYTES = 4 * 1024 * 1024;
const CUSTOM_STT_LANGUAGES = ["auto", "zh", "en", "yue", "ja", "ko"];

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

export function createSttBridge(ctx, getConfig = () => defaultConfig(), lifecycle = null) {
  let activeService = null;
  let unregister = null;
  let registeredProviderId = null;
  let lastError = null;
  let disposed = false;
  let syncChain = Promise.resolve();

  const buildProvider = (customCfg) => {
    const providerId =
      customCfg?.providerId && customCfg.providerId !== "auto"
        ? customCfg.providerId
        : LOCAL_STT_PROVIDER_ID;
    const validation = validateSttConfig(customCfg);
    const preparation = validation.ok
      ? { phase: "ready" }
      : { phase: "failed", message: validation.message };

    return {
      info: {
        id: providerId,
        name: customCfg?.displayName || "自定义 STT (Voice Suite)",
        location: "host-local",
        languages: CUSTOM_STT_LANGUAGES,
      },
      preparation: {
        snapshot: () => preparation,
        subscribe: () => () => {},
      },
      transcribe: async (input, signal) => {
        const latest = getConfig()?.stt?.custom || customCfg;
        const release = lifecycle ? await lifecycle.acquireLease(signal) : () => {};
        try {
          return await transcribeWithEngine(latest, input, signal);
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
    const customCfg = getConfig()?.stt?.custom;
    await performUnregister();

    if (!activeService || typeof activeService.register !== "function" || !customCfg?.enabled) {
      lastError = null;
      return;
    }

    const provider = buildProvider(customCfg);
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

  ctx.inject(["speechToText"], (scope) => {
    scope.effect(() => {
      activeService = scope.speechToText;
      void sync();
      return async () => {
        if (activeService === scope.speechToText) {
          activeService = null;
        }
        await performUnregister();
      };
    });
  });

  if (typeof ctx.effect === "function") {
    ctx.effect(() => async () => {
      disposed = true;
      activeService = null;
      await performUnregister();
    });
  }

  const getStatus = () => {
    const customCfg = getConfig()?.stt?.custom || defaultConfig().stt.custom;
    const localProviderId = customCfg.providerId || LOCAL_STT_PROVIDER_ID;
    const validation = validateSttConfig(customCfg);

    let snapshot = null;
    if (activeService && typeof activeService.snapshot === "function") {
      try {
        snapshot = activeService.snapshot();
      } catch {
        snapshot = null;
      }
    }

    const editor = ctx.get?.("configEditor");
    const apiRow = readEffectiveEntryConfig(editor, "api-speech-to-text");
    const senseRow = readEffectiveEntryConfig(editor, "speech-to-text-sensevoice");

    const apiMaxDurationSeconds = Number(apiRow?.config?.maxDurationSeconds) || DEFAULT_API_MAX_DURATION;
    const apiMaxAudioBytes = Number(apiRow?.config?.maxAudioBytes) || DEFAULT_API_MAX_BYTES;
    const sensevoiceMaxAudioBytes = Number(senseRow?.config?.maxAudioBytes) || DEFAULT_API_MAX_BYTES;

    const providers = Array.isArray(snapshot?.providers)
      ? snapshot.providers.map((p) => ({
          id: p.id,
          name: p.name,
          location: p.location,
          languages: Array.isArray(p.languages) ? p.languages : [],
          preparation: p.preparation ?? { phase: "ready" },
          isCustom: p.id === localProviderId,
        }))
      : [];

    const selection = snapshot?.selection ?? null;
    return {
      servicePresent: Boolean(activeService),
      selection,
      providers,
      customRegistered: Boolean(unregister && registeredProviderId),
      localProviderId,
      isCustomSelected: Boolean(selection?.providerId === localProviderId),
      validation,
      lastError,
      lifecycleStatus: lifecycle ? lifecycle.getStatus() : null,
      limits: {
        apiMaxDurationSeconds,
        apiMaxAudioBytes,
        sensevoiceMaxAudioBytes,
      },
      canEditLimits: Boolean(apiRow?.entry || senseRow?.entry),
    };
  };

  const configureStt = async (patch) => {
    if (!activeService || typeof activeService.configure !== "function") {
      throw new Error("未检测到官方 speechToText 服务，请先在「插件」中启用官方语音输入插件");
    }
    const cleanPatch = {};
    if (typeof patch?.providerId === "string" && patch.providerId.trim()) {
      cleanPatch.providerId = patch.providerId.trim();
    }
    if (typeof patch?.language === "string" && patch.language.trim()) {
      cleanPatch.language = patch.language.trim();
    }
    await activeService.configure(cleanPatch);
    return getStatus();
  };

  const takeover = async (mode) => {
    if (!activeService || typeof activeService.configure !== "function") {
      throw new Error("未检测到官方 speechToText 服务，请先在「插件」中启用官方语音输入插件");
    }
    const customCfg = getConfig()?.stt?.custom || defaultConfig().stt.custom;
    const localId = customCfg.providerId || LOCAL_STT_PROVIDER_ID;

    if (mode === "custom") {
      const check = validateSttConfig(customCfg);
      if (!check.ok) throw new Error(check.message);
      await sync();
      await activeService.configure({ providerId: localId });
      return getStatus();
    }

    // Switch back to official default: prefer "auto" if supported, else first non-custom provider.
    try {
      await activeService.configure({ providerId: "auto" });
      return getStatus();
    } catch {
      const status = getStatus();
      const fallbackOfficial = status.providers.find((p) => p.id !== localId);
      if (!fallbackOfficial) {
        throw new Error("未检测到可用的官方语音识别服务，请确认官方语音输入插件已启用");
      }
      await activeService.configure({ providerId: fallbackOfficial.id });
      return getStatus();
    }
  };

  const updateLimits = async ({ maxDurationSeconds, maxAudioBytes }) => {
    const editor = ctx.get?.("configEditor");
    if (!editor || typeof editor.entries !== "function" || typeof editor.edit !== "function") {
      throw new Error("当前环境不可用 configEditor，无法保存音频限制");
    }

    const duration = Math.round(Number(maxDurationSeconds));
    const bytes = Math.round(Number(maxAudioBytes));

    if (!Number.isFinite(duration) || duration < 10 || duration > 600) {
      throw new Error("最大录音时长需在 10 到 600 秒之间");
    }
    if (!Number.isFinite(bytes) || bytes < 1024 * 1024 || bytes > 32 * 1024 * 1024) {
      throw new Error("最大音频字节数需在 1 MiB 到 32 MiB 之间");
    }

    const entries = editor.entries();
    const apiEntry = entries.find((e) => e.options?.id === "api-speech-to-text");
    const senseEntry = entries.find((e) => e.options?.id === "speech-to-text-sensevoice");

    if (!apiEntry && !senseEntry) {
      throw new Error("未找到 api-speech-to-text 或 speech-to-text-sensevoice 配置项");
    }

    if (apiEntry) {
      await editor.edit(apiEntry, (current) => ({
        ...current,
        maxDurationSeconds: duration,
        maxAudioBytes: bytes,
      }));
    }
    if (senseEntry) {
      await editor.edit(senseEntry, (current) => ({
        ...current,
        maxAudioBytes: bytes,
      }));
    }

    return getStatus();
  };

  return {
    sync,
    takeover,
    getStatus,
    configureStt,
    updateLimits,
  };
}
