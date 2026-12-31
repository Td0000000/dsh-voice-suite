// dsh-voice-suite Web Client plugin (DSH 0.4.x)
// Zero-build native React + DSH CSS variables, full dark/light theme support.

window.__ModuleLoader__.load({
  id: "dsh-voice-suite",
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const NAME = "dsh-voice-suite";
    const ORDER = 41; // Settings section slot order
    const INJECT = ["slots"];
    const STYLE_ID = "dsh-vs-styles";

    // Official 8-locale aria-label sets verified from dsh-experimental-client-ui-voice-input
    const VOICE_START_LABELS = new Set([
      "开始录音",
      "Start recording",
      "録音を開始",
      "Empezar a grabar",
      "Commencer l'enregistrement",
      "Starten Sie die Aufnahme",
      "Начать запись",
      "Comece a gravar",
      "打开语音输入引导",
      "Open voice input setup",
      "音声入力のセットアップを開く",
      "Abrir configuración de entrada de voz",
      "Ouvrir la configuration de la saisie vocale",
      "Öffnen Sie die Einrichtung der Spracheingabe",
      "Открыть настройку голосового ввода",
      "Abra a configuração de entrada de voz",
    ]);

    const VOICE_STOP_LABELS = new Set([
      "停止并识别",
      "Stop and transcribe",
      "停止して文字起こし",
      "Detener y transcribir",
      "Arrêtez et transcrivez",
      "Stoppen Sie und transkribieren Sie",
      "Остановить и расшифровать",
      "Pare e transcreva",
    ]);

    const VOICE_INSERT_LABELS = new Set([
      "插入文字",
      "Insert text",
      "Insertar texto",
      "Insérer du texte",
      "Text einfügen",
      "Inserir texto",
    ]);

    const MODIFIER_ORDER = ["control", "alt", "shift", "meta"];
    const MODIFIER_KEY_CODES = new Set([
      "ControlLeft",
      "ControlRight",
      "AltLeft",
      "AltRight",
      "ShiftLeft",
      "ShiftRight",
      "MetaLeft",
      "MetaRight",
    ]);

    const MOUSE_BUTTON_NAMES_ZH = {
      1: "鼠标中键",
      2: "鼠标右键",
      3: "鼠标后退侧键 (X1)",
      4: "鼠标前进侧键 (X2)",
    };

    const MOUSE_BUTTON_NAMES_EN = {
      1: "Middle Click",
      2: "Right Click",
      3: "Mouse Back (X1)",
      4: "Mouse Forward (X2)",
    };

    const CODE_LABELS = {
      Space: "Space",
      Enter: "Enter",
      Escape: "Esc",
      Tab: "Tab",
      Backspace: "Backspace",
      Delete: "Delete",
      Backquote: "`",
      Minus: "-",
      Equal: "=",
      BracketLeft: "[",
      BracketRight: "]",
      Backslash: "\\",
      Semicolon: ";",
      Quote: "'",
      Comma: ",",
      Period: ".",
      Slash: "/",
      ArrowUp: "↑",
      ArrowDown: "↓",
      ArrowLeft: "←",
      ArrowRight: "→",
    };

    const SCOPED_CSS = `
.dsh-vs {
  width: 100%;
  max-width: 900px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--dsw-alias-label-primary, #e5e7eb);
  font-family: inherit;
  padding: 4px 0 36px;
  box-sizing: border-box;
  --vs-ink: var(--dsw-alias-label-primary, #e5e7eb);
  --vs-muted: var(--dsw-alias-label-secondary, var(--dsw-alias-label-tertiary, #9ca3af));
  --vs-dim: var(--dsw-alias-label-dimmed, var(--dsw-alias-label-caption, #6b7280));
  --vs-card: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-3, rgba(128,128,128,0.06)));
  --vs-card-border: var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, rgba(128,128,128,0.22)));
  --vs-platform: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2, rgba(128,128,128,0.08)));
  --vs-input-bg: var(--dsw-alias-bg-layer-1, rgba(128,128,128,0.1));
  --vs-hover: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.12));
  --vs-border: var(--dsw-alias-border-l3, rgba(128,128,128,0.26));
  --vs-border-soft: var(--dsw-alias-border-l2, rgba(128,128,128,0.16));
  --vs-primary: var(--dsw-alias-button-primary-fill, #2563eb);
  --vs-primary-hover: var(--dsw-alias-button-primary-hover, #1d4ed8);
  --vs-on-primary: var(--dsw-alias-label-primary-inverted, #ffffff);
  --vs-success: var(--dsw-alias-state-success-primary, #10b981);
  --vs-warn: var(--dsw-alias-state-warn-primary, #f59e0b);
  --vs-danger: var(--dsw-alias-state-error-primary, #ef4444);
  --vs-mono: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
}
.dsh-vs *, .dsh-vs *::before, .dsh-vs *::after { box-sizing: border-box; }
.dsh-vs-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.dsh-vs-title { margin: 0; font-size: 21px; font-weight: 700; letter-spacing: -0.02em; color: var(--vs-ink); }
.dsh-vs-sub { margin: 4px 0 0; font-size: 13px; color: var(--vs-muted); line-height: 1.5; }
.dsh-vs-tabs-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid var(--vs-border-soft); }
.dsh-vs-tabs { display: inline-flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--vs-platform); border: 1px solid var(--vs-border-soft); }
.dsh-vs-tab { appearance: none; border: 1px solid transparent; background: transparent; color: var(--vs-muted); font: inherit; font-size: 13px; font-weight: 500; padding: 6px 14px; border-radius: 8px; cursor: pointer; transition: all 0.14s ease; }
.dsh-vs-tab:hover { color: var(--vs-ink); }
.dsh-vs-tab.is-active { background: var(--vs-card); color: var(--vs-ink); font-weight: 600; border-color: var(--vs-border); }
.dsh-vs-card { background: var(--vs-card); border: 1px solid var(--vs-card-border); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.dsh-vs-card-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.dsh-vs-card-title { margin: 0; font-size: 15px; font-weight: 600; color: var(--vs-ink); }
.dsh-vs-card-desc { margin: 2px 0 0; font-size: 12px; color: var(--vs-muted); line-height: 1.45; }
.dsh-vs-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dsh-vs-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.dsh-vs-field { display: flex; flex-direction: column; gap: 5px; }
.dsh-vs-label { font-size: 12px; font-weight: 500; color: var(--vs-muted); }
.dsh-vs-input, .dsh-vs-select, .dsh-vs-textarea {
  width: 100%; font: inherit; font-size: 13px; color: var(--vs-ink);
  background: var(--vs-input-bg); border: 1px solid var(--vs-border); border-radius: 8px;
  padding: 7px 10px; outline: none; transition: border-color 0.14s ease;
}
.dsh-vs-textarea { font-family: var(--vs-mono); font-size: 12px; min-height: 92px; resize: vertical; line-height: 1.5; }
.dsh-vs-input:focus, .dsh-vs-select:focus, .dsh-vs-textarea:focus { border-color: var(--vs-primary); }
.dsh-vs-btn {
  appearance: none; font: inherit; font-size: 13px; font-weight: 500;
  color: var(--vs-ink); background: var(--vs-input-bg); border: 1px solid var(--vs-border);
  border-radius: 8px; padding: 6px 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}
.dsh-vs-btn:hover:not(:disabled) { background: var(--vs-hover); }
.dsh-vs-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dsh-vs-btn-sm { font-size: 12px; padding: 4px 9px; border-radius: 7px; }
.dsh-vs-btn-primary { background: var(--vs-primary); border-color: var(--vs-primary); color: var(--vs-on-primary); }
.dsh-vs-btn-primary:hover:not(:disabled) { background: var(--vs-primary-hover); border-color: var(--vs-primary-hover); }
.dsh-vs-btn-danger { color: var(--vs-danger); border-color: color-mix(in srgb, var(--vs-danger) 40%, transparent); }
.dsh-vs-badge {
  display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600;
  padding: 2px 8px; border-radius: 999px; border: 1px solid var(--vs-border-soft);
  background: var(--vs-platform); color: var(--vs-muted);
}
.dsh-vs-badge.is-ok { color: var(--vs-success); border-color: color-mix(in srgb, var(--vs-success) 38%, transparent); }
.dsh-vs-badge.is-warn { color: var(--vs-warn); border-color: color-mix(in srgb, var(--vs-warn) 38%, transparent); }
.dsh-vs-badge.is-err { color: var(--vs-danger); border-color: color-mix(in srgb, var(--vs-danger) 38%, transparent); }
.dsh-vs-switch { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--vs-ink); cursor: pointer; user-select: none; }
.dsh-vs-switch input { width: 15px; height: 15px; accent-color: var(--vs-primary); cursor: pointer; }
.dsh-vs-recorder {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 14px; border-radius: 10px; border: 1.5px dashed var(--vs-border);
  background: var(--vs-platform); cursor: pointer; transition: all 0.15s ease; min-height: 44px;
}
.dsh-vs-recorder:hover { border-color: var(--vs-primary); }
.dsh-vs-recorder.is-recording { border-style: solid; border-color: var(--vs-primary); background: color-mix(in srgb, var(--vs-primary) 12%, transparent); }
.dsh-vs-keycap {
  font-family: var(--vs-mono); font-size: 12px; font-weight: 600; padding: 3px 9px;
  border-radius: 6px; background: var(--vs-card); border: 1px solid var(--vs-border); color: var(--vs-ink);
}
.dsh-vs-banner {
  padding: 10px 13px; border-radius: 9px; font-size: 12.5px; line-height: 1.5;
  border: 1px solid var(--vs-border-soft); background: var(--vs-platform); color: var(--vs-muted);
}
.dsh-vs-banner.is-ok { border-color: color-mix(in srgb, var(--vs-success) 38%, transparent); color: var(--vs-ink); }
.dsh-vs-banner.is-err { border-color: color-mix(in srgb, var(--vs-danger) 42%, transparent); color: var(--vs-danger); }
.dsh-vs-provider-item {
  display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 10px 12px; border-radius: 9px; border: 1px solid var(--vs-border-soft); background: var(--vs-platform);
}
.dsh-vs-details { border-top: 1px solid var(--vs-border-soft); padding-top: 10px; }
.dsh-vs-details summary { font-size: 12.5px; font-weight: 500; color: var(--vs-muted); cursor: pointer; user-select: none; }
.dsh-vs-details[open] summary { margin-bottom: 10px; color: var(--vs-ink); }
.dsh-vs-toast-host {
  position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%);
  z-index: 99999; pointer-events: none;
  padding: 7px 14px; border-radius: 999px; font-size: 12.5px; font-weight: 500;
  color: var(--dsw-alias-label-primary, #f3f4f6);
  background: var(--dsw-alias-bg-layer-3, rgba(24, 24, 27, 0.92));
  border: 1px solid var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.16));
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
  backdrop-filter: blur(8px);
  max-width: 82vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dsh-vs-player-pill {
  position: fixed; right: 22px; bottom: 24px; z-index: 99998;
  display: inline-flex; align-items: center; gap: 8px;
  padding: 7px 12px; border-radius: 999px; font-size: 12.5px;
  color: var(--dsw-alias-label-primary, #f3f4f6);
  background: var(--dsw-alias-bg-layer-3, rgba(24, 24, 27, 0.94));
  border: 1px solid var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.18));
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
  backdrop-filter: blur(8px);
}
.dsh-vs-pill-btn {
  appearance: none; font: inherit; font-size: 11.5px; font-weight: 500;
  padding: 3px 9px; border-radius: 999px; cursor: pointer;
  color: var(--dsw-alias-label-primary, #f3f4f6);
  background: rgba(128, 128, 128, 0.2); border: 1px solid rgba(128, 128, 128, 0.35);
}
.dsh-vs-pill-btn:hover { background: rgba(128, 128, 128, 0.32); }
.dsh-vs-fence-chip {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 4px 10px; border-radius: 999px; font-size: 12px; margin: 4px 0;
  color: var(--dsw-alias-label-secondary, #9ca3af);
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.1));
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.2));
  cursor: pointer;
}
.dsh-vs-hint { font-size: 11.5px; color: var(--vs-dim); line-height: 1.45; }
.dsh-vs-mono { font-family: var(--vs-mono); }
.dsh-vs-footer-bar { display: flex; justify-content: flex-end; align-items: center; gap: 10px; padding-top: 4px; }
`;

    function getEventModifiers(event) {
      const mods = [];
      if (event.ctrlKey) mods.push("control");
      if (event.altKey) mods.push("alt");
      if (event.shiftKey) mods.push("shift");
      if (event.metaKey) mods.push("meta");
      return mods;
    }

    function sameModifiers(a, b) {
      const listA = Array.isArray(a) ? [...a].sort() : [];
      const listB = Array.isArray(b) ? [...b].sort() : [];
      if (listA.length !== listB.length) return false;
      for (let i = 0; i < listA.length; i += 1) {
        if (listA[i] !== listB[i]) return false;
      }
      return true;
    }

    function matchesTrigger(trigger, event, eventKind) {
      if (!trigger || !event) return false;
      if (trigger.kind !== eventKind) return false;
      const eventMods = getEventModifiers(event);
      if (!sameModifiers(trigger.modifiers || [], eventMods)) return false;
      if (trigger.kind === "keyboard") {
        return typeof event.code === "string" && event.code === trigger.code;
      }
      if (trigger.kind === "mouse") {
        return Number(event.button) === Number(trigger.button);
      }
      return false;
    }

    function formatKeyCode(code) {
      if (!code || typeof code !== "string") return "";
      if (CODE_LABELS[code]) return CODE_LABELS[code];
      if (/^Key[A-Z]$/.test(code)) return code.slice(3);
      if (/^Digit[0-9]$/.test(code)) return code.slice(5);
      return code;
    }

    function formatTrigger(trigger, lang = "zh") {
      if (!trigger) return lang === "zh" ? "未绑定" : "Unbound";
      const modLabels = (Array.isArray(trigger.modifiers) ? trigger.modifiers : [])
        .filter((m) => MODIFIER_ORDER.includes(m))
        .map((m) => {
          if (m === "control") return "Ctrl";
          if (m === "alt") return "Alt";
          if (m === "shift") return "Shift";
          if (m === "meta") return "Meta";
          return m;
        });
      if (trigger.kind === "mouse") {
        const names = lang === "zh" ? MOUSE_BUTTON_NAMES_ZH : MOUSE_BUTTON_NAMES_EN;
        const btnName = names[trigger.button] || `Mouse ${trigger.button}`;
        return [...modLabels, btnName].join(" + ");
      }
      if (trigger.kind === "keyboard") {
        return [...modLabels, formatKeyCode(trigger.code)].join(" + ");
      }
      return lang === "zh" ? "未绑定" : "Unbound";
    }

    function isInsideDialog(el) {
      if (!el || typeof el.closest !== "function") return false;
      return Boolean(el.closest('[role="dialog"]'));
    }

    function isEditableTarget(el) {
      if (!el) return false;
      const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (el.isContentEditable) return true;
      if (typeof el.closest === "function") {
        return Boolean(el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
      }
      return false;
    }

    function isModalOpen(doc) {
      if (!doc || typeof doc.querySelector !== "function") return false;
      return Boolean(doc.querySelector('[role="dialog"][aria-modal="true"]'));
    }

    function isVisibleElement(el) {
      if (!el) return false;
      if (el.disabled) return false;
      if (typeof el.getBoundingClientRect === "function") {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
      }
      return true;
    }

    function findVoiceInputAction(doc) {
      if (!doc || typeof doc.querySelectorAll !== "function") return null;

      const rows = Array.from(doc.querySelectorAll("[data-voice-activity]"));
      const activeRow = rows.find((row) => !isInsideDialog(row));
      if (activeRow) {
        const phase = typeof activeRow.getAttribute === "function"
          ? activeRow.getAttribute("data-voice-activity")
          : "";
        if (phase === "recording") {
          const buttons = Array.from(activeRow.querySelectorAll("button")).filter((b) => !b.disabled);
          const stopBtn = buttons.find((b) => VOICE_STOP_LABELS.has(b.getAttribute?.("aria-label") || ""));
          const fallbackStop = buttons.length > 0 ? buttons[buttons.length - 1] : null;
          if (stopBtn || fallbackStop) {
            return { kind: "stop", element: stopBtn || fallbackStop };
          }
        }
        if (phase === "feedback") {
          const buttons = Array.from(activeRow.querySelectorAll("button")).filter((b) => !b.disabled);
          const insertBtn = buttons.find((b) => VOICE_INSERT_LABELS.has((b.textContent || "").trim()));
          if (insertBtn) return { kind: "insert", element: insertBtn };
          const retryBtn = buttons.length > 0 ? buttons[buttons.length - 1] : null;
          if (retryBtn) return { kind: "retry", element: retryBtn };
        }
        if (phase === "requesting" || phase === "transcribing") {
          return { kind: "busy", element: null, phase };
        }
      }

      const allButtons = Array.from(doc.querySelectorAll("button"));
      for (const btn of allButtons) {
        if (isInsideDialog(btn) || btn.disabled) continue;
        const label = btn.getAttribute?.("aria-label") || "";
        if (VOICE_START_LABELS.has(label) && isVisibleElement(btn)) {
          return { kind: "start", element: btn };
        }
      }
      return null;
    }

    function focusComposerEditable(doc) {
      if (!doc || typeof doc.querySelectorAll !== "function") return;
      const candidates = Array.from(
        doc.querySelectorAll('textarea, [contenteditable="true"]'),
      ).filter((el) => !isInsideDialog(el) && isVisibleElement(el));
      const target = candidates[candidates.length - 1];
      if (target && typeof target.focus === "function") {
        try {
          target.focus();
        } catch {
          // ignore
        }
      }
    }

    function createStore(initial) {
      let value = initial;
      const listeners = new Set();
      return {
        get: () => value,
        set: (next) => {
          value = typeof next === "function" ? next(value) : next;
          for (const listener of listeners) listener(value);
        },
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    }

    function useStore(store) {
      const [val, setVal] = useState(() => store.get());
      useEffect(() => {
        setVal(store.get());
        return store.subscribe(setVal);
      }, [store]);
      return val;
    }

    function isZhLocale(ctx) {
      try {
        const loc = ctx?.get?.("locale");
        const pref = loc?.preference || loc?.current || loc?.get?.() || "";
        if (typeof pref === "string" && pref.toLowerCase().startsWith("en")) return false;
      } catch {
        // default zh
      }
      return true;
    }

    async function fetchJson(url, options) {
      const res = await fetch(url, { cache: "no-store", ...options });
      const data = await res.json();
      return { status: res.status, ok: res.ok, data };
    }

    function formatBytes(bytes) {
      const n = Number(bytes) || 0;
      if (n <= 0) return "0 B";
      if (n < 1024) return `${n} B`;
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
      if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
      return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }

    function decodePcmToBuffer(audioCtx, pcmBase64, sampleRate) {
      const binary = atob(pcmBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const sampleCount = bytes.byteLength >> 1;
      if (sampleCount === 0) return null;
      const buffer = audioCtx.createBuffer(1, sampleCount, sampleRate || 24000);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i += 1) {
        channel[i] = view.getInt16(i * 2, true) / 32768;
      }
      return buffer;
    }

    function playPcmBase64(pcmBase64, sampleRate) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error("当前环境不支持 Web Audio 播放");
      const audioCtx = new AudioCtx();
      const buffer = decodePcmToBuffer(audioCtx, pcmBase64, sampleRate);
      if (!buffer) {
        void audioCtx.close();
        return null;
      }
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(audioCtx.destination);
      source.start();
      source.addEventListener("ended", () => {
        try {
          void audioCtx.close();
        } catch {
          // ignore
        }
      }, { once: true });
      return () => {
        try {
          source.stop();
        } catch {
          // ignore
        }
        try {
          void audioCtx.close();
        } catch {
          // ignore
        }
      };
    }

    function VoiceSuiteIcon({ size = 16 }) {
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.9,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          style: { display: "block", flexShrink: 0 },
        },
        h("rect", { x: 9, y: 3, width: 6, height: 11, rx: 3 }),
        h("path", { d: "M5 10v1a7 7 0 0 0 14 0v-1" }),
        h("path", { d: "M12 18v3M8.5 21h7" }),
      );
    }

    function OverlayHost({ toastStore, playerStore, stopPlayback, releaseServer }) {
      const toast = useStore(toastStore);
      const player = useStore(playerStore);

      return h(
        React.Fragment,
        null,
        toast && toast.text &&
          h("div", { className: "dsh-vs-toast-host", role: "status", "aria-live": "polite" }, toast.text),
        player && player.active &&
          h(
            "div",
            { className: "dsh-vs-player-pill", role: "status" },
            h(
              "span",
              null,
              player.status === "loading"
                ? `准备朗读 ${player.currentIndex + 1}/${player.totalSegments}…`
                : `自动朗读 ${player.currentIndex + 1}/${player.totalSegments}`,
            ),
            h("button", { type: "button", className: "dsh-vs-pill-btn", onClick: stopPlayback }, "停止"),
            h("button", { type: "button", className: "dsh-vs-pill-btn", onClick: releaseServer }, "释放"),
          ),
      );
    }

    function ShortcutRecorder({ trigger, onChange, setRecordingFlag }) {
      const [recording, setRecording] = useState(false);
      const boxRef = useRef(null);

      useEffect(() => {
        setRecordingFlag(recording);
        return () => setRecordingFlag(false);
      }, [recording, setRecordingFlag]);

      useEffect(() => {
        if (!recording) return undefined;

        const onKeyDown = (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
            setRecording(false);
            return;
          }
          if (MODIFIER_KEY_CODES.has(e.code)) return;
          onChange({ kind: "keyboard", code: e.code, modifiers: getEventModifiers(e) });
          setRecording(false);
        };

        const onMouseDown = (e) => {
          if (e.button === 0) {
            if (boxRef.current && boxRef.current.contains(e.target)) {
              e.preventDefault();
              e.stopPropagation();
            }
            setRecording(false);
            return;
          }
          if (e.button >= 1 && e.button <= 4) {
            e.preventDefault();
            e.stopPropagation();
            onChange({ kind: "mouse", button: e.button, modifiers: getEventModifiers(e) });
            setRecording(false);
          }
        };

        const onMouseUpOrAux = (e) => {
          if (e.button >= 1 && e.button <= 4) {
            e.preventDefault();
            e.stopPropagation();
          }
        };

        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("mousedown", onMouseDown, true);
        window.addEventListener("mouseup", onMouseUpOrAux, true);
        window.addEventListener("auxclick", onMouseUpOrAux, true);
        return () => {
          window.removeEventListener("keydown", onKeyDown, true);
          window.removeEventListener("mousedown", onMouseDown, true);
          window.removeEventListener("mouseup", onMouseUpOrAux, true);
          window.removeEventListener("auxclick", onMouseUpOrAux, true);
        };
      }, [recording, onChange]);

      return h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "8px" } },
        h(
          "div",
          {
            ref: boxRef,
            className: "dsh-vs-recorder" + (recording ? " is-recording" : ""),
            role: "button",
            tabIndex: 0,
            onClick: () => setRecording((r) => !r),
            onKeyDown: (e) => {
              if (!recording && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                setRecording(true);
              }
            },
          },
          h(
            "span",
            { style: { fontSize: "13px", color: recording ? "var(--vs-ink)" : "var(--vs-muted)" } },
            recording
              ? "请按下任意键盘按键/组合键，或鼠标侧键 / 中键（Esc 取消）…"
              : "点击此处录制快捷键（支持鼠标后退/前进侧键）",
          ),
          h("span", { className: "dsh-vs-keycap" }, recording ? "录制中…" : formatTrigger(trigger, "zh")),
        ),
        h(
          "div",
          { className: "dsh-vs-row" },
          h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm dsh-vs-btn-danger", onClick: () => onChange(null) }, "清除"),
        ),
      );
    }

    function VoiceSuiteSettings({ stateStore, setRecordingFlag, reloadState, saveConfigPatch, showToast, releaseServer }) {
      const appState = useStore(stateStore);
      const [tab, setTab] = useState("shortcuts");
      const [draft, setDraft] = useState(() => (appState.data ? appState.data.config : null));
      const [busy, setBusy] = useState(false);
      const [banner, setBanner] = useState(null);
      const [limitDuration, setLimitDuration] = useState(120);
      const [limitBytesMb, setLimitBytesMb] = useState(4);
      const [segmentSeconds, setSegmentSeconds] = useState(30);
      const [dispatchBelowSeconds, setDispatchBelowSeconds] = useState(15);
      const [testText, setTestText] = useState("你好，这是本地语音合成的测试试听。");
      const [testStatus, setTestStatus] = useState(null);
      const stopAudioRef = useRef(null);

      useEffect(() => {
        if (!appState.data) {
          void reloadState();
          return;
        }
        setDraft(appState.data.config);
        const limits = appState.data.sttStatus?.limits;
        if (limits) {
          setLimitDuration(limits.apiMaxDurationSeconds || 120);
          setLimitBytesMb(Math.max(1, Math.round((limits.apiMaxAudioBytes || 4194304) / (1024 * 1024))));
        }
        const ra = appState.data.ttsStatus?.readAloud;
        if (ra) {
          setSegmentSeconds(ra.segmentSeconds || 30);
          setDispatchBelowSeconds(ra.dispatchBelowSeconds || 15);
        }
      }, [appState.data, reloadState]);

      useEffect(() => () => {
        if (stopAudioRef.current) stopAudioRef.current();
      }, []);

      const updateShortcut = useCallback((key, patch) => {
        setDraft((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            shortcuts: {
              ...prev.shortcuts,
              [key]: { ...prev.shortcuts[key], ...patch },
            },
          };
        });
      }, []);

      const updateTts = useCallback((patch) => {
        setDraft((prev) => (prev ? { ...prev, tts: { ...prev.tts, ...patch } } : prev));
      }, []);

      const updateTtsSub = useCallback((section, patch) => {
        setDraft((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            tts: {
              ...prev.tts,
              [section]: { ...prev.tts[section], ...patch },
            },
          };
        });
      }, []);

      const updateSttCustom = useCallback((patch) => {
        setDraft((prev) => {
          if (!prev) return prev;
          const prevStt = prev.stt || {};
          return {
            ...prev,
            stt: {
              ...prevStt,
              custom: { ...(prevStt.custom || {}), ...patch },
            },
          };
        });
      }, []);

      const updateSttCustomLifecycle = useCallback((patch) => {
        setDraft((prev) => {
          if (!prev) return prev;
          const prevStt = prev.stt || {};
          const prevCustom = prevStt.custom || {};
          return {
            ...prev,
            stt: {
              ...prevStt,
              custom: {
                ...prevCustom,
                lifecycle: { ...(prevCustom.lifecycle || {}), ...patch },
              },
            },
          };
        });
      }, []);

      const handleSave = async () => {
        if (!draft) return;
        setBusy(true);
        setBanner(null);
        try {
          const ok = await saveConfigPatch(draft);
          if (ok) {
            setBanner({ kind: "ok", text: "配置已保存并立即生效。" });
            showToast("语音增强配置已保存");
          }
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleTakeover = async (mode) => {
        setBusy(true);
        setBanner(null);
        try {
          if (mode === "local" && draft) {
            await saveConfigPatch({ tts: draft.tts });
          }
          const res = await fetchJson("/dsh-voice-suite/tts/takeover", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ mode }),
          });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "切换失败" });
            return;
          }
          await reloadState();
          setBanner({
            kind: "ok",
            text: mode === "local" ? "已接管官方朗读为本地 TTS。" : "已恢复官方 DeepSeek 云端朗读。",
          });
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleSaveReadAloudPacing = async () => {
        setBusy(true);
        setBanner(null);
        try {
          const res = await fetchJson("/dsh-voice-suite/tts/read-aloud-config", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              segmentSeconds: Number(segmentSeconds),
              dispatchBelowSeconds: Number(dispatchBelowSeconds),
            }),
          });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "保存失败" });
            return;
          }
          await reloadState();
          setBanner({ kind: "ok", text: "官方朗读分段参数已保存。" });
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleServerAction = async (action) => {
        setBusy(true);
        setBanner(null);
        try {
          if (draft) await saveConfigPatch({ tts: { lifecycle: draft.tts.lifecycle } });
          const res = await fetchJson(`/dsh-voice-suite/tts/server/${action}`, { method: "POST" });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "操作失败" });
            return;
          }
          await reloadState();
          setBanner({
            kind: "ok",
            text: action === "start" ? "本地 TTS 后台服务已就绪。" : "本地 TTS 后台服务已释放。",
          });
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleCacheAction = async (action) => {
        setBusy(true);
        setBanner(null);
        try {
          if (draft) await saveConfigPatch({ tts: { cache: draft.tts.cache } });
          const res = await fetchJson(`/dsh-voice-suite/tts/cache/${action}`, { method: "POST" });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "缓存操作失败" });
            return;
          }
          await reloadState();
          if (action === "open") {
            setBanner({ kind: "ok", text: `已打开缓存目录：${res.data.cacheStatus?.dir || ""}` });
          } else {
            setBanner({
              kind: "ok",
              text: `已清理 ${res.data.deletedCount || 0} 个缓存文件，释放 ${formatBytes(res.data.freedBytes || 0)}。`,
            });
          }
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleApplyAutoSpeak = async () => {
        if (!draft) return;
        setBusy(true);
        setBanner(null);
        try {
          const ok = await saveConfigPatch({ tts: { autoSpeak: draft.tts.autoSpeak } });
          if (ok) {
            const on = Boolean(draft.tts.autoSpeak?.enabled);
            setBanner({
              kind: "ok",
              text: on
                ? `已开启 AI 标签自动朗读（<${draft.tts.autoSpeak.tagName || "tts"}>）。`
                : "已关闭 AI 标签自动朗读（零 Token 开销）。",
            });
            showToast(on ? "已开启标签自动朗读" : "已关闭标签自动朗读");
          }
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleTestTts = async () => {
        if (!draft) return;
        if (stopAudioRef.current) {
          stopAudioRef.current();
          stopAudioRef.current = null;
        }
        setBusy(true);
        setTestStatus({ kind: "pending", text: "正在合成试听…" });
        try {
          await saveConfigPatch({ tts: draft.tts });
          const res = await fetchJson("/dsh-voice-suite/tts/test", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text: testText, ttsConfig: draft.tts }),
          });
          if (!res.data?.ok) {
            setTestStatus({ kind: "err", text: res.data?.error || "合成失败" });
            return;
          }
          stopAudioRef.current = playPcmBase64(res.data.pcmBase64, res.data.sampleRate);
          setTestStatus({
            kind: "ok",
            text: `播放中 · ${(res.data.durationMs / 1000).toFixed(2)}s · 耗时 ${res.data.elapsedMs}ms · ${res.data.sampleRate}Hz`,
          });
          await reloadState();
        } catch (err) {
          setTestStatus({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleSttConfigure = async (patch) => {
        setBusy(true);
        setBanner(null);
        try {
          const res = await fetchJson("/dsh-voice-suite/stt/configure", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(patch),
          });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "更新语音识别设置失败" });
            return;
          }
          await reloadState();
          setBanner({ kind: "ok", text: "语音识别设置已更新。" });
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleSttTakeover = async (mode) => {
        setBusy(true);
        setBanner(null);
        try {
          const res = await fetchJson("/dsh-voice-suite/stt/takeover", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              mode,
              ...(mode === "custom" ? { custom: draft?.stt?.custom || {} } : {}),
            }),
          });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "切换语音识别服务失败" });
            return;
          }
          await reloadState();
          setBanner({
            kind: "ok",
            text: mode === "custom"
              ? "已启用并切换至自定义本地 STT 服务。"
              : "已恢复官方默认语音识别服务。",
          });
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleSttServerAction = async (action) => {
        setBusy(true);
        setBanner(null);
        try {
          if (draft?.stt?.custom) await saveConfigPatch({ stt: { custom: draft.stt.custom } });
          const res = await fetchJson(`/dsh-voice-suite/stt/server/${action}`, { method: "POST" });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "操作失败" });
            return;
          }
          await reloadState();
          setBanner({
            kind: "ok",
            text: action === "start" ? "本地 STT 后台服务已就绪。" : "本地 STT 后台服务已释放。",
          });
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const handleSaveLimits = async () => {
        setBusy(true);
        setBanner(null);
        try {
          const res = await fetchJson("/dsh-voice-suite/stt/limits", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              maxDurationSeconds: Number(limitDuration),
              maxAudioBytes: Math.round(Number(limitBytesMb) * 1024 * 1024),
            }),
          });
          if (!res.data?.ok) {
            setBanner({ kind: "err", text: res.data?.error || "保存音频限制失败" });
            return;
          }
          await reloadState();
          setBanner({ kind: "ok", text: "音频时长/大小上限已保存。" });
        } catch (err) {
          setBanner({ kind: "err", text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      if (!draft) {
        return h(
          "div",
          { className: "dsh-vs" },
          h("div", { className: "dsh-vs-header" }, h("h2", { className: "dsh-vs-title" }, "语音增强")),
          h(
            "div",
            { className: "dsh-vs-banner" },
            appState.error ? `加载状态失败：${appState.error}` : "正在加载语音增强配置…",
          ),
          h("button", { type: "button", className: "dsh-vs-btn", onClick: () => void reloadState() }, "重试加载"),
        );
      }

      const data = appState.data;
      const ttsStatus = data?.ttsStatus || {};
      const lcStatus = data?.lifecycleStatus || {};
      const cacheStatus = data?.cacheStatus || {};
      const asStatus = data?.autoSpeakStatus || {};
      const sttStatus = data?.sttStatus || {};
      const tts = draft.tts;
      const lc = tts.lifecycle || {};
      const cache = tts.cache || { enabled: true, dir: "" };
      const autoSpeak = tts.autoSpeak || { enabled: false, tagName: "tts", autoPlay: true, hideFenceInChat: true, prompt: "" };

      const lifecycleLabel = lcStatus.state === "running"
        ? "运行中"
        : lcStatus.state === "starting"
          ? "启动中…"
          : lcStatus.state === "stopping"
            ? "释放中…"
            : "已释放";

      const renderShortcutsTab = () =>
        h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "dsh-vs-banner" },
            "仅用于唤醒官方「语音输入（语音转文字）」，在 DSH 当前窗口聚焦时生效。",
          ),
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h(
                "div",
                null,
                h("h3", { className: "dsh-vs-card-title" }, "语音输入快捷键"),
                h("p", { className: "dsh-vs-card-desc" }, "唤醒或停止官方语音输入插件的麦克风录音"),
              ),
              h(
                "label",
                { className: "dsh-vs-switch" },
                h("input", {
                  type: "checkbox",
                  checked: Boolean(draft.shortcuts.voiceInput.enabled),
                  onChange: (e) => updateShortcut("voiceInput", { enabled: e.target.checked }),
                }),
                "启用",
              ),
            ),
            h(ShortcutRecorder, {
              trigger: draft.shortcuts.voiceInput.trigger,
              onChange: (trigger) => updateShortcut("voiceInput", { trigger }),
              setRecordingFlag,
            }),
            h(
              "div",
              { className: "dsh-vs-grid" },
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "触发模式"),
                h(
                  "select",
                  {
                    className: "dsh-vs-select",
                    value: draft.shortcuts.voiceInput.mode,
                    onChange: (e) => updateShortcut("voiceInput", { mode: e.target.value }),
                  },
                  h("option", { value: "toggle" }, "点按切换"),
                  h("option", { value: "hold" }, "按住说话"),
                ),
              ),
              draft.shortcuts.voiceInput.mode === "hold" &&
                h(
                  "div",
                  { className: "dsh-vs-field" },
                  h("label", { className: "dsh-vs-label" }, "最短按住时间 (ms)"),
                  h("input", {
                    type: "number",
                    min: 50,
                    max: 2000,
                    className: "dsh-vs-input",
                    value: draft.shortcuts.voiceInput.holdMinMs,
                    onChange: (e) => updateShortcut("voiceInput", { holdMinMs: Number(e.target.value) }),
                  }),
                ),
            ),
            h(
              "div",
              { className: "dsh-vs-row" },
              h(
                "label",
                { className: "dsh-vs-switch" },
                h("input", {
                  type: "checkbox",
                  checked: Boolean(draft.shortcuts.voiceInput.allowInEditable),
                  onChange: (e) => updateShortcut("voiceInput", { allowInEditable: e.target.checked }),
                }),
                "输入框聚焦时也生效",
              ),
              h(
                "label",
                { className: "dsh-vs-switch" },
                h("input", {
                  type: "checkbox",
                  checked: Boolean(draft.shortcuts.voiceInput.preventMouseNavigation),
                  onChange: (e) => updateShortcut("voiceInput", { preventMouseNavigation: e.target.checked }),
                }),
                "阻止侧键前进/后退",
              ),
              h(
                "label",
                { className: "dsh-vs-switch" },
                h("input", {
                  type: "checkbox",
                  checked: Boolean(draft.shortcuts.voiceInput.autoFocusInputAfterInsert),
                  onChange: (e) => updateShortcut("voiceInput", { autoFocusInputAfterInsert: e.target.checked }),
                }),
                "转写后聚焦输入框",
              ),
              h(
                "label",
                { className: "dsh-vs-switch" },
                h("input", {
                  type: "checkbox",
                  checked: Boolean(draft.shortcuts.voiceInput.showToast),
                  onChange: (e) => updateShortcut("voiceInput", { showToast: e.target.checked }),
                }),
                "显示提示",
              ),
            ),
          ),
        );

      const renderSttTab = () => {
        const providers = Array.isArray(sttStatus.providers) ? sttStatus.providers : [];
        const selection = sttStatus.selection || {};
        const customStt = draft?.stt?.custom || {};
        const allLanguages = Array.from(
          new Set(["auto", "zh", "en", "yue", "ja", "ko", ...providers.flatMap((p) => p.languages || [])]),
        );

        return h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h(
                "div",
                null,
                h("h3", { className: "dsh-vs-card-title" }, "官方语音转文字状态"),
                h(
                  "p",
                  { className: "dsh-vs-card-desc" },
                  `当前识别服务：${selection.providerId || "未检测到"}${selection.mode === "auto" ? "（官方默认）" : ""}`,
                ),
              ),
              h(
                "span",
                { className: "dsh-vs-badge " + (sttStatus.servicePresent ? "is-ok" : "is-warn") },
                sttStatus.servicePresent ? (sttStatus.isCustomSelected ? "使用自定义 STT" : "使用官方服务") : "未检测到",
              ),
            ),
            providers.map((p) =>
              h(
                "div",
                { key: p.id, className: "dsh-vs-provider-item" },
                h(
                  "div",
                  { className: "dsh-vs-row" },
                  h("strong", { style: { fontSize: "13px" } }, p.name || p.id),
                  h("span", { className: "dsh-vs-badge" }, p.isCustom ? "自定义" : (p.location === "host-local" ? "官方本地" : "官方云端")),
                  selection.providerId === p.id && h("span", { className: "dsh-vs-badge is-ok" }, "当前默认"),
                ),
                selection.providerId !== p.id &&
                  h(
                    "button",
                    { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", disabled: busy, onClick: () => void handleSttConfigure({ providerId: p.id }) },
                    "设为默认",
                  ),
              ),
            ),
            sttStatus.servicePresent &&
              h(
                "div",
                { className: "dsh-vs-grid" },
                h(
                  "div",
                  { className: "dsh-vs-field" },
                  h("label", { className: "dsh-vs-label" }, "识别语言"),
                  h(
                    "select",
                    {
                      className: "dsh-vs-select",
                      value: selection.language || "auto",
                      disabled: busy,
                      onChange: (e) => void handleSttConfigure({ language: e.target.value }),
                    },
                    allLanguages.map((lang) => h("option", { key: lang, value: lang }, lang)),
                  ),
                ),
              ),
          ),
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h(
                "div",
                null,
                h("h3", { className: "dsh-vs-card-title" }, "自定义 STT 接口（本地 / 兼容 OpenAI）"),
                h(
                  "p",
                  { className: "dsh-vs-card-desc" },
                  "填写请求链接与请求参数 JSON，也可随时切换回官方默认识别服务。",
                ),
              ),
              h(
                "span",
                { className: "dsh-vs-badge " + (sttStatus.isCustomSelected ? "is-ok" : "is-warn") },
                sttStatus.isCustomSelected ? "已接管识别" : (customStt.enabled ? "已登记未选用" : "未启用"),
              ),
            ),
            h(
              "div",
              { className: "dsh-vs-row" },
              h(
                "button",
                { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm dsh-vs-btn-primary", disabled: busy || !sttStatus.servicePresent, onClick: () => void handleSttTakeover("custom") },
                "启用自定义 STT",
              ),
              h(
                "button",
                { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", disabled: busy || !sttStatus.servicePresent, onClick: () => void handleSttTakeover("official") },
                "恢复官方默认",
              ),
            ),
            h(
              "label",
              { className: "dsh-vs-switch" },
              h("input", {
                type: "checkbox",
                checked: Boolean(customStt.enabled),
                onChange: (e) => updateSttCustom({ enabled: e.target.checked }),
              }),
              "向官方语音转文字服务注册此自定义 STT Provider",
            ),
            h(
              "div",
              { className: "dsh-vs-field" },
              h("label", { className: "dsh-vs-label" }, "请求链接 (POST)"),
              h("input", {
                type: "text",
                className: "dsh-vs-input dsh-vs-mono",
                value: customStt.endpointUrl || "",
                placeholder: "http://127.0.0.1:8080/v1/audio/transcriptions",
                onChange: (e) => updateSttCustom({ endpointUrl: e.target.value }),
              }),
            ),
            h(
              "div",
              { className: "dsh-vs-field" },
              h("label", { className: "dsh-vs-label" }, "请求参数 / 命令 JSON（默认按 OpenAI multipart 上传 WAV；包含 {{audio_base64}} 时自动改用 JSON POST；可选 {{language}}）"),
              h("textarea", {
                className: "dsh-vs-textarea",
                value: customStt.requestBodyJson || "",
                onChange: (e) => updateSttCustom({ requestBodyJson: e.target.value }),
              }),
            ),
            h(
              "details",
              { className: "dsh-vs-details" },
              h("summary", null, "高级参数（显示名称 / 请求头 / 字段名 / 返回文本路径 / 超时）"),
              h(
                "div",
                { style: { display: "flex", flexDirection: "column", gap: "10px" } },
                h(
                  "div",
                  { className: "dsh-vs-grid" },
                  h(
                    "div",
                    { className: "dsh-vs-field" },
                    h("label", { className: "dsh-vs-label" }, "显示名称"),
                    h("input", {
                      type: "text",
                      className: "dsh-vs-input",
                      value: customStt.displayName || "",
                      onChange: (e) => updateSttCustom({ displayName: e.target.value }),
                    }),
                  ),
                  h(
                    "div",
                    { className: "dsh-vs-field" },
                    h("label", { className: "dsh-vs-label" }, "音频表单字段名"),
                    h("input", {
                      type: "text",
                      className: "dsh-vs-input dsh-vs-mono",
                      value: customStt.fileField || "file",
                      onChange: (e) => updateSttCustom({ fileField: e.target.value }),
                    }),
                  ),
                  h(
                    "div",
                    { className: "dsh-vs-field" },
                    h("label", { className: "dsh-vs-label" }, "返回文本 JSON 路径"),
                    h("input", {
                      type: "text",
                      className: "dsh-vs-input dsh-vs-mono",
                      value: customStt.textPath || "text",
                      placeholder: "text",
                      onChange: (e) => updateSttCustom({ textPath: e.target.value }),
                    }),
                  ),
                ),
                h(
                  "div",
                  { className: "dsh-vs-field" },
                  h("label", { className: "dsh-vs-label" }, "请求头 JSON"),
                  h("textarea", {
                    className: "dsh-vs-textarea",
                    style: { minHeight: "56px" },
                    value: customStt.headersJson || "",
                    onChange: (e) => updateSttCustom({ headersJson: e.target.value }),
                  }),
                ),
                h(
                  "div",
                  { className: "dsh-vs-field", style: { maxWidth: "240px" } },
                  h("label", { className: "dsh-vs-label" }, "请求超时 (ms)"),
                  h("input", {
                    type: "number",
                    min: 3000,
                    max: 300000,
                    className: "dsh-vs-input",
                    value: customStt.timeoutMs || 60000,
                    onChange: (e) => updateSttCustom({ timeoutMs: Number(e.target.value) }),
                  }),
                ),
                h(
                  "div",
                  { className: "dsh-vs-grid" },
                  h(
                    "div",
                    { className: "dsh-vs-field" },
                    h("label", { className: "dsh-vs-label" }, "后台服务模式"),
                    h(
                      "select",
                      {
                        className: "dsh-vs-select",
                        value: customStt.lifecycle?.mode || "external",
                        onChange: (e) => updateSttCustomLifecycle({ mode: e.target.value }),
                      },
                      h("option", { value: "on-demand" }, "按需启动并空闲释放"),
                      h("option", { value: "resident" }, "常驻后台"),
                      h("option", { value: "external" }, "外部手动管理"),
                    ),
                  ),
                  h(
                    "div",
                    { className: "dsh-vs-field" },
                    h("label", { className: "dsh-vs-label" }, "空闲释放秒数"),
                    h("input", {
                      type: "number",
                      min: 0,
                      max: 3600,
                      className: "dsh-vs-input",
                      value: customStt.lifecycle?.idleReleaseSeconds ?? 300,
                      onChange: (e) => updateSttCustomLifecycle({ idleReleaseSeconds: Number(e.target.value) }),
                    }),
                  ),
                ),
                h(
                  "div",
                  { className: "dsh-vs-grid" },
                  h(
                    "div",
                    { className: "dsh-vs-field" },
                    h("label", { className: "dsh-vs-label" }, "启动命令（可选）"),
                    h("input", {
                      type: "text",
                      className: "dsh-vs-input dsh-vs-mono",
                      value: customStt.lifecycle?.startCommand || "",
                      onChange: (e) => updateSttCustomLifecycle({ startCommand: e.target.value }),
                    }),
                  ),
                  h(
                    "div",
                    { className: "dsh-vs-field" },
                    h("label", { className: "dsh-vs-label" }, "健康检查链接（可选）"),
                    h("input", {
                      type: "text",
                      className: "dsh-vs-input dsh-vs-mono",
                      value: customStt.lifecycle?.healthUrl || "",
                      onChange: (e) => updateSttCustomLifecycle({ healthUrl: e.target.value }),
                    }),
                  ),
                ),
                h(
                  "div",
                  { className: "dsh-vs-row" },
                  h(
                    "span",
                    { className: "dsh-vs-badge " + (data?.sttLifecycleStatus?.state === "running" ? "is-ok" : "is-warn") },
                    data?.sttLifecycleStatus?.state === "running" ? "STT 服务运行中" : "STT 服务已释放",
                  ),
                  h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", disabled: busy, onClick: () => void handleSttServerAction("start") }, "启动 STT"),
                  h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm dsh-vs-btn-danger", disabled: busy, onClick: () => void handleSttServerAction("stop") }, "释放 STT"),
                ),
              ),
            ),
          ),
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h("h3", { className: "dsh-vs-card-title" }, "音频限制"),
              h(
                "button",
                { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm dsh-vs-btn-primary", disabled: busy || !sttStatus.canEditLimits, onClick: () => void handleSaveLimits() },
                "保存限制",
              ),
            ),
            h(
              "div",
              { className: "dsh-vs-grid" },
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "最大时长（秒）"),
                h("input", { type: "number", min: 10, max: 600, className: "dsh-vs-input", value: limitDuration, onChange: (e) => setLimitDuration(Number(e.target.value)) }),
              ),
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "最大体积（MiB）"),
                h("input", { type: "number", min: 1, max: 32, className: "dsh-vs-input", value: limitBytesMb, onChange: (e) => setLimitBytesMb(Number(e.target.value)) }),
              ),
            ),
          ),
        );
      };

      const renderTtsTab = () =>
        h(
          React.Fragment,
          null,
          // Card 1: Minimal Universal HTTP TTS + Official Takeover
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h(
                "div",
                null,
                h("h3", { className: "dsh-vs-card-title" }, "TTS 接口与官方朗读联动"),
                h(
                  "p",
                  { className: "dsh-vs-card-desc" },
                  `官方 Provider：${ttsStatus.selectedProvider || "未检测到"} · ffmpeg：${data?.hasFfmpeg ? "可用" : "未检测到"}`,
                ),
              ),
              h(
                "span",
                { className: "dsh-vs-badge " + (ttsStatus.isTakenOver ? "is-ok" : "is-warn") },
                ttsStatus.isTakenOver ? "已接管官方朗读" : "未接管",
              ),
            ),
            h(
              "div",
              { className: "dsh-vs-row" },
              h(
                "button",
                { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm dsh-vs-btn-primary", disabled: busy || !ttsStatus.canTakeover, onClick: () => void handleTakeover("local") },
                "接管官方朗读",
              ),
              h(
                "button",
                { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", disabled: busy || !ttsStatus.canTakeover, onClick: () => void handleTakeover("deepseek") },
                "恢复官方云端",
              ),
            ),
            h(
              "div",
              { className: "dsh-vs-field" },
              h("label", { className: "dsh-vs-label" }, "请求链接 (POST)"),
              h("input", {
                type: "text",
                className: "dsh-vs-input dsh-vs-mono",
                value: tts.endpointUrl || "",
                placeholder: "http://127.0.0.1:8080/v1/audio/speech",
                onChange: (e) => updateTts({ endpointUrl: e.target.value }),
              }),
            ),
            h(
              "div",
              { className: "dsh-vs-field" },
              h("label", { className: "dsh-vs-label" }, "请求参数 JSON（音色、语种、模型等参数直接写在这里；{{text}} 会替换为朗读文本，省略时自动写入 input）"),
              h("textarea", {
                className: "dsh-vs-textarea",
                value: tts.requestBodyJson || "",
                onChange: (e) => updateTts({ requestBodyJson: e.target.value }),
              }),
            ),
            h(
              "div",
              { className: "dsh-vs-grid" },
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "返回音频格式"),
                h(
                  "select",
                  {
                    className: "dsh-vs-select",
                    value: tts.responseFormat || "auto",
                    onChange: (e) => updateTts({ responseFormat: e.target.value }),
                  },
                  h("option", { value: "auto" }, "auto (自动识别)"),
                  h("option", { value: "wav" }, "wav"),
                  h("option", { value: "pcm" }, "pcm"),
                  h("option", { value: "mp3" }, "mp3"),
                  h("option", { value: "ogg" }, "ogg"),
                  h("option", { value: "flac" }, "flac"),
                ),
              ),
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "采样率 (Hz)"),
                h("input", {
                  type: "number",
                  min: 8000,
                  max: 48000,
                  className: "dsh-vs-input",
                  value: tts.sampleRate || 24000,
                  onChange: (e) => updateTts({ sampleRate: Number(e.target.value) }),
                }),
              ),
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "单段最大字数"),
                h("input", {
                  type: "number",
                  min: 50,
                  max: 5000,
                  className: "dsh-vs-input",
                  value: tts.maxCharacters || 300,
                  onChange: (e) => updateTts({ maxCharacters: Number(e.target.value) }),
                }),
              ),
            ),
            h(
              "details",
              { className: "dsh-vs-details" },
              h("summary", null, "高级参数（请求头 / 超时 / 官方分段）"),
              h(
                "div",
                { style: { display: "flex", flexDirection: "column", gap: "10px" } },
                h(
                  "div",
                  { className: "dsh-vs-field" },
                  h("label", { className: "dsh-vs-label" }, "请求头 JSON"),
                  h("textarea", {
                    className: "dsh-vs-textarea",
                    style: { minHeight: "56px" },
                    value: tts.headersJson || "",
                    onChange: (e) => updateTts({ headersJson: e.target.value }),
                  }),
                ),
                h(
                  "div",
                  { className: "dsh-vs-field", style: { maxWidth: "240px" } },
                  h("label", { className: "dsh-vs-label" }, "请求超时 (ms)"),
                  h("input", {
                    type: "number",
                    min: 3000,
                    max: 300000,
                    className: "dsh-vs-input",
                    value: tts.timeoutMs || 60000,
                    onChange: (e) => updateTts({ timeoutMs: Number(e.target.value) }),
                  }),
                ),
                ttsStatus.readAloud?.canEdit &&
                  h(
                    "div",
                    { className: "dsh-vs-row" },
                    h("input", { type: "number", min: 5, max: 300, className: "dsh-vs-input", style: { width: "110px" }, value: segmentSeconds, onChange: (e) => setSegmentSeconds(Number(e.target.value)) }),
                    h("span", { className: "dsh-vs-hint" }, "分段秒"),
                    h("input", { type: "number", min: 1, max: 300, className: "dsh-vs-input", style: { width: "110px" }, value: dispatchBelowSeconds, onChange: (e) => setDispatchBelowSeconds(Number(e.target.value)) }),
                    h("span", { className: "dsh-vs-hint" }, "预取秒"),
                    h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", disabled: busy, onClick: () => void handleSaveReadAloudPacing() }, "保存官方分段"),
                  ),
              ),
            ),
            h(
              "div",
              { className: "dsh-vs-row", style: { borderTop: "1px solid var(--vs-border-soft)", paddingTop: "10px" } },
              h("input", {
                type: "text",
                className: "dsh-vs-input",
                style: { flex: 1, minWidth: "200px" },
                value: testText,
                onChange: (e) => setTestText(e.target.value),
              }),
              h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-primary dsh-vs-btn-sm", disabled: busy, onClick: () => void handleTestTts() }, "试听"),
              h(
                "button",
                {
                  type: "button",
                  className: "dsh-vs-btn dsh-vs-btn-sm",
                  onClick: () => {
                    if (stopAudioRef.current) {
                      stopAudioRef.current();
                      stopAudioRef.current = null;
                    }
                    setTestStatus(null);
                  },
                },
                "停止",
              ),
            ),
            testStatus &&
              h(
                "div",
                { className: "dsh-vs-banner" + (testStatus.kind === "ok" ? " is-ok" : testStatus.kind === "err" ? " is-err" : "") },
                testStatus.text,
              ),
          ),

          // Card 2: Background TTS Server Lifecycle & VRAM Release
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h(
                "div",
                null,
                h("h3", { className: "dsh-vs-card-title" }, "后台服务与显存释放"),
                h(
                  "p",
                  { className: "dsh-vs-card-desc" },
                  lcStatus.idleReleaseAt && lcStatus.idleReleaseAt > Date.now()
                    ? `空闲倒计时：约 ${Math.max(1, Math.ceil((lcStatus.idleReleaseAt - Date.now()) / 1000))} 秒后自动释放`
                    : "支持常驻后台或用完自动释放显存/内存",
                ),
              ),
              h(
                "div",
                { className: "dsh-vs-row" },
                h("span", { className: "dsh-vs-badge " + (lcStatus.state === "running" ? "is-ok" : "is-warn") }, lifecycleLabel),
                h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", disabled: busy, onClick: () => void handleServerAction("start") }, "启动服务"),
                h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm dsh-vs-btn-danger", disabled: busy, onClick: () => void handleServerAction("stop") }, "立即释放"),
              ),
            ),
            lcStatus.lastError && h("div", { className: "dsh-vs-banner is-err" }, lcStatus.lastError),
            h(
              "div",
              { className: "dsh-vs-grid" },
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "运行模式"),
                h(
                  "select",
                  {
                    className: "dsh-vs-select",
                    value: lc.mode || "on-demand",
                    onChange: (e) => updateTtsSub("lifecycle", { mode: e.target.value }),
                  },
                  h("option", { value: "on-demand" }, "用完自动释放（推荐）"),
                  h("option", { value: "resident" }, "常驻后台"),
                  h("option", { value: "external" }, "外部手动管理"),
                ),
              ),
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "空闲释放秒数（0=播完即释放）"),
                h("input", {
                  type: "number",
                  min: 0,
                  max: 3600,
                  className: "dsh-vs-input",
                  value: lc.idleReleaseSeconds ?? 60,
                  onChange: (e) => updateTtsSub("lifecycle", { idleReleaseSeconds: Number(e.target.value) }),
                }),
              ),
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "停止进程名（可选）"),
                h("input", {
                  type: "text",
                  className: "dsh-vs-input dsh-vs-mono",
                  value: lc.stopProcessName || "",
                  placeholder: "audiocpp_server",
                  onChange: (e) => updateTtsSub("lifecycle", { stopProcessName: e.target.value }),
                }),
              ),
            ),
            h(
              "div",
              { className: "dsh-vs-grid" },
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "启动命令"),
                h("input", {
                  type: "text",
                  className: "dsh-vs-input dsh-vs-mono",
                  value: lc.startCommand || "",
                  onChange: (e) => updateTtsSub("lifecycle", { startCommand: e.target.value }),
                }),
              ),
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "健康检查链接"),
                h("input", {
                  type: "text",
                  className: "dsh-vs-input dsh-vs-mono",
                  value: lc.healthUrl || "",
                  onChange: (e) => updateTtsSub("lifecycle", { healthUrl: e.target.value }),
                }),
              ),
            ),
          ),

          // Card 3: Local Audio Cache
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h(
                "div",
                null,
                h("h3", { className: "dsh-vs-card-title" }, "本地音频缓存"),
                h(
                  "p",
                  { className: "dsh-vs-card-desc dsh-vs-mono" },
                  `目录：${cacheStatus.dir || cacheStatus.defaultDir || ""} · ${cacheStatus.fileCount || 0} 个文件 · ${formatBytes(cacheStatus.totalBytes || 0)}`,
                ),
              ),
              h(
                "div",
                { className: "dsh-vs-row" },
                h("span", { className: "dsh-vs-badge " + (cache.enabled !== false ? "is-ok" : "is-warn") }, cache.enabled !== false ? "已开启" : "已关闭"),
                h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", disabled: busy, onClick: () => void handleCacheAction("open") }, "打开目录"),
                h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm dsh-vs-btn-danger", disabled: busy || !(cacheStatus.fileCount > 0), onClick: () => void handleCacheAction("clear") }, "清理缓存"),
              ),
            ),
            h(
              "label",
              { className: "dsh-vs-switch" },
              h("input", {
                type: "checkbox",
                checked: cache.enabled !== false,
                onChange: (e) => updateTtsSub("cache", { enabled: e.target.checked }),
              }),
              "保存生成的音频到本地缓存目录（相同内容将直接复用缓存）",
            ),
            h(
              "div",
              { className: "dsh-vs-field" },
              h("label", { className: "dsh-vs-label" }, "自定义缓存目录（留空则使用默认目录）"),
              h("input", {
                type: "text",
                className: "dsh-vs-input dsh-vs-mono",
                value: cache.dir || "",
                placeholder: cacheStatus.defaultDir || "",
                onChange: (e) => updateTtsSub("cache", { dir: e.target.value }),
              }),
            ),
          ),

          // Card 4: Opt-in Preset-Scoped Tag-Based Auto-Speak (NO global exposure, NO tool calling)
          h(
            "div",
            { className: "dsh-vs-card" },
            h(
              "div",
              { className: "dsh-vs-card-head" },
              h(
                "div",
                null,
                h("h3", { className: "dsh-vs-card-title" }, "AI 标签自动朗读（按预设独立挂载）"),
                h(
                  "p",
                  { className: "dsh-vs-card-desc" },
                  `预设隔离模式（绝不暴露全局/子 Agent）· 非官方插件列表：${asStatus.presetPluginRegistered ? "已登记" : "未登记"} · 已挂载预设：${Array.isArray(asStatus.mountedPresets) && asStatus.mountedPresets.length > 0 ? asStatus.mountedPresets.join(", ") : "无"}`,
                ),
              ),
              h(
                "span",
                { className: "dsh-vs-badge " + (autoSpeak.enabled ? "is-ok" : "is-warn") },
                autoSpeak.enabled ? "已开启" : "已关闭",
              ),
            ),
            h(
              "label",
              { className: "dsh-vs-switch" },
              h("input", {
                type: "checkbox",
                checked: Boolean(autoSpeak.enabled),
                onChange: (e) => updateTtsSub("autoSpeak", { enabled: e.target.checked }),
              }),
              "AI 标签自动朗读（默认开启登记，仅在预设的「非官方插件」中勾选后生效，绝不向全局或子 Agent 暴露）",
            ),
            autoSpeak.enabled && !(Array.isArray(asStatus.mountedPresets) && asStatus.mountedPresets.length > 0) &&
              h(
                "div",
                { className: "dsh-vs-banner" },
                "已开启隔离模式：请前往兼容的自定义预设管理工具 →「AI 工具」→「非官方插件」勾选「AI 标签自动朗读（语音增强）」（或在自定义预设 plugins 中添加 dsh-voice-suite/autospeak-plugin），仅该预设的主对话会生效，子 Agent 不受影响。",
              ),
            h(
              "div",
              { className: "dsh-vs-grid" },
              h(
                "div",
                { className: "dsh-vs-field" },
                h("label", { className: "dsh-vs-label" }, "标签名（同时支持 <标签> 与 ```标签 代码块）"),
                h("input", {
                  type: "text",
                  className: "dsh-vs-input dsh-vs-mono",
                  value: autoSpeak.tagName || "tts",
                  onChange: (e) => updateTtsSub("autoSpeak", { tagName: e.target.value }),
                }),
              ),
              h(
                "div",
                { className: "dsh-vs-row", style: { alignItems: "flex-end", paddingBottom: "6px" } },
                h(
                  "label",
                  { className: "dsh-vs-switch" },
                  h("input", {
                    type: "checkbox",
                    checked: Boolean(autoSpeak.autoPlay),
                    onChange: (e) => updateTtsSub("autoSpeak", { autoPlay: e.target.checked }),
                  }),
                  "自动播放",
                ),
                h(
                  "label",
                  { className: "dsh-vs-switch" },
                  h("input", {
                    type: "checkbox",
                    checked: Boolean(autoSpeak.hideFenceInChat),
                    onChange: (e) => updateTtsSub("autoSpeak", { hideFenceInChat: e.target.checked }),
                  }),
                  "折叠聊天中的代码块标签",
                ),
              ),
            ),
            h(
              "div",
              { className: "dsh-vs-field" },
              h(
                "div",
                { className: "dsh-vs-row", style: { justifyContent: "space-between" } },
                h("label", { className: "dsh-vs-label" }, "给 AI 的提示词（可用 {{tag}} 占位符）"),
                h(
                  "button",
                  { type: "button", className: "dsh-vs-btn dsh-vs-btn-sm", onClick: () => updateTtsSub("autoSpeak", { prompt: data?.defaultAutoSpeakPrompt || "" }) },
                  "恢复默认提示词",
                ),
              ),
              h("textarea", {
                className: "dsh-vs-textarea",
                value: autoSpeak.prompt || "",
                onChange: (e) => updateTtsSub("autoSpeak", { prompt: e.target.value }),
              }),
            ),
            h(
              "div",
              { className: "dsh-vs-row" },
              h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-primary dsh-vs-btn-sm", disabled: busy, onClick: () => void handleApplyAutoSpeak() }, "立即应用"),
            ),
          ),
        );

      return h(
        "div",
        { className: "dsh-vs" },
        h(
          "div",
          { className: "dsh-vs-header" },
          h(
            "div",
            null,
            h("h2", { className: "dsh-vs-title" }, "语音增强"),
            h("p", { className: "dsh-vs-sub" }, "语音输入快捷键、通用本地 TTS（按需启停/自动释放显存）与 AI 标签自动朗读。"),
          ),
          h(
            "div",
            { className: "dsh-vs-row" },
            h("button", { type: "button", className: "dsh-vs-btn", disabled: busy, onClick: () => void reloadState() }, "刷新"),
            h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-primary", disabled: busy, onClick: () => void handleSave() }, "保存配置"),
          ),
        ),
        banner &&
          h("div", { className: "dsh-vs-banner" + (banner.kind === "ok" ? " is-ok" : banner.kind === "err" ? " is-err" : "") }, banner.text),
        h(
          "div",
          { className: "dsh-vs-tabs-bar" },
          h(
            "div",
            { className: "dsh-vs-tabs" },
            h("button", { type: "button", className: "dsh-vs-tab" + (tab === "shortcuts" ? " is-active" : ""), onClick: () => setTab("shortcuts") }, "快捷键控制"),
            h("button", { type: "button", className: "dsh-vs-tab" + (tab === "stt" ? " is-active" : ""), onClick: () => setTab("stt") }, "语音转文字扩展"),
            h("button", { type: "button", className: "dsh-vs-tab" + (tab === "tts" ? " is-active" : ""), onClick: () => setTab("tts") }, "本地 TTS"),
          ),
          h("span", { className: "dsh-vs-hint dsh-vs-mono" }, `v${data?.build || "0.6.1"}`),
        ),
        tab === "shortcuts" ? renderShortcutsTab() : tab === "stt" ? renderSttTab() : renderTtsTab(),
        h(
          "div",
          { className: "dsh-vs-footer-bar" },
          h("button", { type: "button", className: "dsh-vs-btn dsh-vs-btn-primary", disabled: busy, onClick: () => void handleSave() }, "保存配置"),
        ),
      );
    }

    function apply(ctx) {
      // Inject scoped stylesheet with cleanup
      ctx.effect(() => {
        if (typeof document === "undefined") return () => {};
        let styleEl = document.getElementById(STYLE_ID);
        if (!styleEl) {
          styleEl = document.createElement("style");
          styleEl.id = STYLE_ID;
          styleEl.textContent = SCOPED_CSS;
          document.head.appendChild(styleEl);
        }
        return () => {
          const el = document.getElementById(STYLE_ID);
          if (el && el.parentNode) el.parentNode.removeChild(el);
        };
      });

      const stateStore = createStore({ loading: true, data: null, error: null });
      const toastStore = createStore(null);
      const playerStore = createStore({ active: false, jobId: null, currentIndex: 0, totalSegments: 0, status: "idle" });
      let toastTimer = null;
      let isRecordingShortcut = false;
      let holdActive = null;
      let lastVoiceActivityActive = false;

      // Active auto-speak playback controller
      let activeJobAbort = null;
      let activeJobId = null;
      let activeAudioCtx = null;

      const setRecordingFlag = (flag) => {
        isRecordingShortcut = Boolean(flag);
      };

      const showToast = (text) => {
        if (!text) return;
        toastStore.set({ text, at: Date.now() });
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          toastTimer = null;
          toastStore.set(null);
        }, 2400);
      };

      const notifyJobDone = (jobId) => {
        if (!jobId) return;
        void fetch("/dsh-voice-suite/autospeak/done", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jobId }),
        }).catch(() => {});
      };

      const stopPlayback = () => {
        if (activeJobAbort) {
          activeJobAbort.abort();
          activeJobAbort = null;
        }
        if (activeAudioCtx) {
          try {
            void activeAudioCtx.close();
          } catch {
            // ignore
          }
          activeAudioCtx = null;
        }
        if (activeJobId) {
          const prevId = activeJobId;
          activeJobId = null;
          notifyJobDone(prevId);
        }
        playerStore.set({ active: false, jobId: null, currentIndex: 0, totalSegments: 0, status: "idle" });
      };

      const releaseServer = () => {
        stopPlayback();
        void fetchJson("/dsh-voice-suite/tts/server/stop", { method: "POST" })
          .then(() => {
            showToast("已释放本地 TTS 后台服务");
            void reloadState();
          })
          .catch(() => showToast("释放服务失败"));
      };

      const startSpeakJob = async (job) => {
        if (!job || !Array.isArray(job.segments) || job.segments.length === 0) return;
        stopPlayback();

        const abort = new AbortController();
        activeJobAbort = abort;
        activeJobId = job.jobId || `local-${Date.now()}`;
        const currentJobId = activeJobId;

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) {
          showToast("当前环境不支持 Web Audio 播放");
          notifyJobDone(currentJobId);
          return;
        }

        const audioCtx = new AudioCtx();
        activeAudioCtx = audioCtx;
        let nextStartTime = 0;

        const fetchSegment = (index) =>
          fetch("/dsh-voice-suite/autospeak/segment", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jobId: currentJobId, text: job.segments[index] }),
            signal: abort.signal,
          }).then((r) => r.json());

        try {
          let pendingFetch = fetchSegment(0);
          for (let i = 0; i < job.segments.length; i += 1) {
            if (abort.signal.aborted) break;
            playerStore.set({
              active: true,
              jobId: currentJobId,
              currentIndex: i,
              totalSegments: job.segments.length,
              status: "loading",
            });
            const data = await pendingFetch;
            if (abort.signal.aborted) break;
            if (!data?.ok) {
              showToast(`自动朗读失败：${data?.error || "未知错误"}`);
              break;
            }
            // Start prefetching next segment immediately in parallel
            if (i + 1 < job.segments.length) {
              pendingFetch = fetchSegment(i + 1);
            }
            const buffer = decodePcmToBuffer(audioCtx, data.pcmBase64, data.sampleRate || job.sampleRate);
            if (buffer && !abort.signal.aborted) {
              const source = audioCtx.createBufferSource();
              source.buffer = buffer;
              source.connect(audioCtx.destination);
              const startAt = Math.max(nextStartTime, audioCtx.currentTime + 0.03);
              nextStartTime = startAt + buffer.duration;
              source.start(startAt);
              playerStore.set({
                active: true,
                jobId: currentJobId,
                currentIndex: i,
                totalSegments: job.segments.length,
                status: "playing",
              });
            }
          }

          // Wait until scheduled audio finishes playing
          if (!abort.signal.aborted && nextStartTime > audioCtx.currentTime) {
            const waitMs = Math.ceil((nextStartTime - audioCtx.currentTime) * 1000) + 120;
            await new Promise((resolve) => {
              const timer = setTimeout(resolve, waitMs);
              abort.signal.addEventListener("abort", () => {
                clearTimeout(timer);
                resolve();
              }, { once: true });
            });
          }
        } catch (err) {
          if (!abort.signal.aborted) {
            showToast(`自动朗读出错：${String(err?.message || err)}`);
          }
        } finally {
          if (activeJobId === currentJobId) {
            stopPlayback();
          }
        }
      };

      const reloadState = async (retryCount = 0) => {
        try {
          const res = await fetchJson("/dsh-voice-suite/state");
          if (res.data?.ok) {
            stateStore.set({ loading: false, data: res.data, error: null });
            return res.data;
          }
          throw new Error(res.data?.error || `HTTP ${res.status}`);
        } catch (err) {
          if (retryCount < 3) {
            await new Promise((r) => setTimeout(r, 300 * (retryCount + 1)));
            return reloadState(retryCount + 1);
          }
          stateStore.set((prev) => ({ ...prev, loading: false, error: String(err?.message || err) }));
          return null;
        }
      };

      const saveConfigPatch = async (patch) => {
        const res = await fetchJson("/dsh-voice-suite/config", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (res.data?.ok) {
          stateStore.set({ loading: false, data: res.data, error: null });
          return true;
        }
        throw new Error(res.data?.error || `HTTP ${res.status}`);
      };

      // Subscribe to SSE auto-speak jobs
      ctx.effect(() => {
        if (typeof window === "undefined" || typeof EventSource === "undefined") return () => {};
        let es = null;
        try {
          es = new EventSource("/dsh-voice-suite/autospeak/events");
          es.addEventListener("speak", (event) => {
            try {
              const job = JSON.parse(event.data);
              if (job && job.autoPlay) {
                void startSpeakJob(job);
              }
            } catch {
              // ignore malformed SSE
            }
          });
        } catch {
          // ignore if EventSource unavailable
        }
        return () => {
          stopPlayback();
          if (es) {
            try {
              es.close();
            } catch {
              // ignore
            }
          }
        };
      });

      // Install in-window keyboard & mouse side-button shortcut engine (Voice Input only)
      ctx.effect(() => {
        if (typeof window === "undefined" || typeof document === "undefined") return () => {};

        void reloadState();

        const preventEvent = (e, shouldPrevent) => {
          if (!shouldPrevent) return;
          e.preventDefault();
          e.stopPropagation();
        };

        const runVoiceInputAction = (cfg, intent = "toggle") => {
          const action = findVoiceInputAction(document);
          if (!action) {
            if (cfg.showToast) showToast("未找到语音输入按钮（请确认已启用官方语音输入插件）");
            return false;
          }
          if (intent === "hold-start") {
            if (action.kind === "start" || action.kind === "retry") {
              action.element.click();
              if (cfg.showToast) showToast("语音输入：开始录音（松开停止）");
              return true;
            }
            return false;
          }
          if (intent === "hold-stop") {
            if (action.kind === "stop") {
              action.element.click();
              if (cfg.showToast) showToast("语音输入：停止并识别");
              return true;
            }
            return false;
          }
          if (action.kind === "busy") {
            if (cfg.showToast) showToast("语音输入处理中…");
            return true;
          }
          action.element.click();
          if (cfg.showToast) {
            const labelMap = {
              start: "语音输入：开始录音",
              stop: "语音输入：停止并识别",
              insert: "语音输入：插入识别文字",
              retry: "语音输入：重新录音",
            };
            showToast(labelMap[action.kind] || "已触发语音输入");
          }
          return true;
        };

        const handlePress = (e, kind) => {
          if (isRecordingShortcut || e.isComposing) return;
          if (kind === "keyboard" && (e.repeat || MODIFIER_KEY_CODES.has(e.code))) return;
          if (isModalOpen(document)) return;

          const config = stateStore.get().data?.config;
          if (!config?.shortcuts) return;

          const vi = config.shortcuts.voiceInput;
          const editable = isEditableTarget(e.target);

          if (vi?.enabled && vi.trigger && matchesTrigger(vi.trigger, e, kind)) {
            if (editable && !vi.allowInEditable) return;
            preventEvent(e, kind === "mouse" ? vi.preventMouseNavigation : true);
            if (vi.mode === "hold") {
              holdActive = { kind, trigger: vi.trigger, startedAt: Date.now() };
              runVoiceInputAction(vi, "hold-start");
            } else {
              runVoiceInputAction(vi, "toggle");
            }
          }
        };

        const handleRelease = (e, kind) => {
          if (isRecordingShortcut) return;
          const config = stateStore.get().data?.config;
          if (!config?.shortcuts) return;

          const vi = config.shortcuts.voiceInput;

          if (kind === "mouse") {
            const matchedVi = vi?.enabled && vi.trigger && matchesTrigger(vi.trigger, e, "mouse");
            if (matchedVi && vi.preventMouseNavigation) {
              preventEvent(e, true);
            }
          }

          if (holdActive && holdActive.kind === kind) {
            const matches = kind === "keyboard"
              ? e.code === holdActive.trigger.code
              : Number(e.button) === Number(holdActive.trigger.button);
            if (matches) {
              holdActive = null;
              runVoiceInputAction(vi, "hold-stop");
            }
          }
        };

        const onKeyDown = (e) => handlePress(e, "keyboard");
        const onKeyUp = (e) => handleRelease(e, "keyboard");
        const onMouseDown = (e) => handlePress(e, "mouse");
        const onMouseUp = (e) => handleRelease(e, "mouse");
        const onAuxClick = (e) => {
          if (isRecordingShortcut) return;
          const config = stateStore.get().data?.config;
          if (!config?.shortcuts) return;
          const vi = config.shortcuts.voiceInput;
          const matchedVi = vi?.enabled && vi.trigger && matchesTrigger(vi.trigger, e, "mouse");
          if (matchedVi && vi.preventMouseNavigation) {
            preventEvent(e, true);
          }
        };
        const onBlur = () => {
          holdActive = null;
        };

        let observer = null;
        if (typeof MutationObserver !== "undefined") {
          observer = new MutationObserver(() => {
            const active = Boolean(document.querySelector("[data-voice-activity]"));
            if (lastVoiceActivityActive && !active) {
              const autoFocus = stateStore.get().data?.config?.shortcuts?.voiceInput?.autoFocusInputAfterInsert;
              if (autoFocus && !isModalOpen(document)) {
                focusComposerEditable(document);
              }
            }
            lastVoiceActivityActive = active;
          });
          observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-voice-activity"] });
        }

        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("keyup", onKeyUp, true);
        window.addEventListener("mousedown", onMouseDown, true);
        window.addEventListener("mouseup", onMouseUp, true);
        window.addEventListener("auxclick", onAuxClick, true);
        window.addEventListener("blur", onBlur);

        return () => {
          if (toastTimer) {
            clearTimeout(toastTimer);
            toastTimer = null;
          }
          if (observer) observer.disconnect();
          window.removeEventListener("keydown", onKeyDown, true);
          window.removeEventListener("keyup", onKeyUp, true);
          window.removeEventListener("mousedown", onMouseDown, true);
          window.removeEventListener("mouseup", onMouseUp, true);
          window.removeEventListener("auxclick", onAuxClick, true);
          window.removeEventListener("blur", onBlur);
        };
      });

      // Settings entry
      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          {
            name: "settings.section",
            id: NAME,
            order: ORDER,
            label: () => (isZhLocale(ctx) ? "语音增强" : "Voice suite"),
          },
          () =>
            h(VoiceSuiteSettings, {
              stateStore,
              setRecordingFlag,
              reloadState,
              saveConfigPatch,
              showToast,
              releaseServer,
            }),
        ),
      );

      // Matching navigation icon
      ctx.slots.inject("settings.section.icon", () =>
        ctx.slots.register(
          { name: "settings.section.icon", id: NAME },
          (owner = {}) => h(VoiceSuiteIcon, { size: owner.size || 16 }),
        ),
      );

      // Floating toast & active auto-speak playback pill
      ctx.slots.inject("shell.overlay", () =>
        ctx.slots.register(
          { name: "shell.overlay", id: "dsh-voice-suite-toast", order: 90 },
          () => h(OverlayHost, { toastStore, playerStore, stopPlayback, releaseServer }),
        ),
      );

      // Compact replay chip for ```tts markdown fences when enabled
      ctx.slots.inject("conversation.chat.markdown.fence", () =>
        ctx.slots.register(
          { name: "conversation.chat.markdown.fence", key: "tts", id: "dsh-voice-suite/tts-fence" },
          (props = {}) => {
            const hide = stateStore.get().data?.config?.tts?.autoSpeak?.hideFenceInChat;
            const text = typeof props.code === "string"
              ? props.code.trim()
              : (typeof props.value === "string" ? props.value.trim() : "");
            if (!hide || !text) {
              return h("pre", { style: { fontSize: "12px", opacity: 0.85, whiteSpace: "pre-wrap" } }, text);
            }
            return h(
              "button",
              {
                type: "button",
                className: "dsh-vs-fence-chip",
                onClick: () => void startSpeakJob({ jobId: `replay-${Date.now()}`, segments: [text], sampleRate: stateStore.get().data?.config?.tts?.sampleRate || 24000, autoPlay: true }),
              },
              "🔊 语音片段 · 点击重播",
            );
          },
        ),
      );
    }

    exports.name = NAME;
    exports.inject = INJECT;
    exports.ORDER = ORDER;
    exports.apply = apply;
    exports.matchesTrigger = matchesTrigger;
    exports.formatTrigger = formatTrigger;
    exports.findVoiceInputAction = findVoiceInputAction;
    return module.exports;
  },
});
