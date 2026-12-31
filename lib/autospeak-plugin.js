// Standalone preset-scoped AI tag auto-speak plugin.
// NEVER mounted in cordis.patch.yml — only injected into presets that explicitly opt in
// (via a preset editor's「非官方插件」checklist or a custom preset's `plugins` array).
import {
  dispatchSessionEvent,
  getEffectiveConfig,
  registerMountedPreset,
} from "./autospeak-hub.js";
import {
  AUTO_SPEAK_PROMPT_ORDER,
  AUTO_SPEAK_PROMPT_SECTION,
  buildAutoSpeakPrompt,
} from "./tag-autospeak.js";

export const name = "dsh-voice-suite-autospeak";
export const inject = [];

export function isSubagentSession(session) {
  const header = session?.header;
  if (!header || typeof header !== "object") return false;
  return header.origin === "subagent" || Boolean(header.parentSession);
}

export function apply(ctx, config = {}) {
  const configuredPresetId = typeof config?.presetId === "string" ? config.presetId.trim() : "";
  const previewOnly = config?.previewOnly === true;
  const subagentOnly = config?.subagentOnly === true;
  const allowSubagents = config?.allowSubagents === true;

  const resolveOwnPresetId = () => {
    if (configuredPresetId) return configuredPresetId;
    try {
      const composed = ctx.get?.("agentPresets")?.composedPreset?.(ctx);
      return typeof composed === "string" ? composed.trim() : "";
    } catch {
      return "";
    }
  };

  if (!previewOnly && typeof ctx.effect === "function") {
    ctx.effect(() => registerMountedPreset(resolveOwnPresetId));
  }

  // 1. Scoped system prompt: lives strictly inside this preset's realm
  //    and double-guards against subagents inheriting the same preset.
  ctx.inject(["systemPrompt"], (promptCtx) => {
    const dispose = promptCtx.systemPrompt.section({
      name: AUTO_SPEAK_PROMPT_SECTION,
      order: AUTO_SPEAK_PROMPT_ORDER,
      interpolate: false,
      retirement: "Voice auto-speak instructions no longer apply.",
      text: (context) => {
        const cfg = getEffectiveConfig();
        if (!cfg?.tts?.autoSpeak?.enabled) return "";
        if (subagentOnly && !allowSubagents) return "";
        if (!allowSubagents && isSubagentSession(context?.agent?.session)) return "";
        return buildAutoSpeakPrompt(cfg);
      },
    });
    if (typeof promptCtx.effect === "function") {
      promptCtx.effect(() => () => {
        try {
          dispose?.();
        } catch {
          // ignore
        }
      });
    }
  });

  // 2. Scoped assistant/message listener (skipped during temporary preview mounts).
  //    Filters strictly by own presetId and excludes subagent sessions.
  if (!previewOnly) {
    const onSessionEvent = (session, event, lookupCtx) => {
      if (event?.type !== "assistant/message") return;
      const cfg = getEffectiveConfig();
      if (!cfg?.tts?.autoSpeak?.enabled) return;
      if (subagentOnly && !allowSubagents) return;
      if (!allowSubagents && isSubagentSession(session)) return;

      const ownPresetId = resolveOwnPresetId();
      if (!ownPresetId) return;

      const agentsSvc = lookupCtx?.agents || lookupCtx?.get?.("agents") || ctx.get?.("agents");
      const agentPresets = lookupCtx?.get?.("agentPresets") || ctx.get?.("agentPresets");
      const agent = session?.id !== undefined ? agentsSvc?.get?.(session.id) : undefined;

      let sessionPresetId = "";
      try {
        sessionPresetId =
          (agent ? agentPresets?.composedPreset?.(agent.ctx) : "") ||
          agentPresets?.presetForSession?.(session) ||
          session?.header?.agentPreset ||
          "";
      } catch {
        sessionPresetId = session?.header?.agentPreset || "";
      }

      if (sessionPresetId !== ownPresetId) return;
      dispatchSessionEvent(session, event, { presetId: ownPresetId });
    };

    ctx.inject(["agents"], (agentsCtx) => {
      if (typeof agentsCtx.on === "function") {
        agentsCtx.on(
          "session/event",
          (session, event) => onSessionEvent(session, event, agentsCtx),
          { global: true },
        );
      }
    });
  }
}
