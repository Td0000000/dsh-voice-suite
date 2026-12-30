// Bridge to official ctx.speechToText and audio limit entries via ctx.configEditor.

const DEFAULT_API_MAX_DURATION = 120;
const DEFAULT_API_MAX_BYTES = 4 * 1024 * 1024;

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

export function createSttBridge(ctx) {
  let activeService = null;

  ctx.inject(["speechToText"], (scope) => {
    scope.effect(() => {
      activeService = scope.speechToText;
      return () => {
        if (activeService === scope.speechToText) {
          activeService = null;
        }
      };
    });
  });

  const getStatus = () => {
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
        }))
      : [];

    return {
      servicePresent: Boolean(activeService),
      selection: snapshot?.selection ?? null,
      providers,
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
    getStatus,
    configureStt,
    updateLimits,
  };
}
