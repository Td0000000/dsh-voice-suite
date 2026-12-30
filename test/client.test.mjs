import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

function loadClientModule() {
  const clientPath = path.resolve(import.meta.dirname, "../client.js");
  const code = fs.readFileSync(clientPath, "utf8");

  let loadedEntry = null;
  const mockReact = {
    Fragment: Symbol("Fragment"),
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => [typeof init === "function" ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (init) => ({ current: init }),
  };

  const listeners = new Map();
  const mockWindow = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
  };

  const mockDocument = {
    documentElement: {},
    head: { appendChild() {} },
    getElementById: () => null,
    createElement: () => ({ id: "", textContent: "", parentNode: { removeChild() {} } }),
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  const sandbox = {
    window: mockWindow,
    document: mockDocument,
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        build: "0.4.0",
        config: {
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
          tts: {
            voices: ["zh", "en_us"],
            lifecycle: { mode: "on-demand", idleReleaseSeconds: 60 },
            autoSpeak: { enabled: false, tagName: "tts", autoPlay: true, hideFenceInChat: true, prompt: "" },
          },
        },
        ttsStatus: {},
        lifecycleStatus: {},
        autoSpeakStatus: {},
        sttStatus: {},
      }),
    }),
    setTimeout,
    clearTimeout,
    console,
    Date,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Symbol,
    Promise,
    Error,
    JSON,
    Math,
  };

  sandbox.window.__ModuleLoader__ = {
    load(entry) {
      loadedEntry = entry;
    },
  };

  vm.runInNewContext(code, sandbox, { filename: "client.js" });
  assert.ok(loadedEntry, "client.js should register via __ModuleLoader__.load");
  assert.equal(loadedEntry.id, "dsh-voice-suite");

  const exports = loadedEntry.factory((id) => {
    if (id === "react") return mockReact;
    throw new Error(`Unexpected require: ${id}`);
  });

  return { exports, mockWindow, mockDocument };
}

test("registers settings.section at order 41 (below dsh-preset-editor order 40), icon, and toast overlay", () => {
  const { exports } = loadClientModule();
  const registrations = [];
  const cleanups = [];

  const mockCtx = {
    effect(fn) {
      const c = fn();
      if (typeof c === "function") cleanups.push(c);
    },
    get() {
      return undefined;
    },
    slots: {
      inject(_name, cb) {
        cb();
      },
      register(opts, comp) {
        registrations.push({ opts, comp });
        return () => {};
      },
    },
  };

  exports.apply(mockCtx);

  const section = registrations.find((r) => r.opts.name === "settings.section");
  assert.ok(section, "settings.section should be registered");
  assert.equal(section.opts.id, "dsh-voice-suite");
  assert.equal(section.opts.order, 41);
  assert.equal(section.opts.label(), "语音增强");

  const icon = registrations.find((r) => r.opts.name === "settings.section.icon");
  assert.ok(icon, "settings.section.icon should be registered");
  assert.equal(icon.opts.id, "dsh-voice-suite");

  const overlay = registrations.find((r) => r.opts.name === "shell.overlay");
  assert.ok(overlay, "shell.overlay toast/player should be registered");

  const fence = registrations.find((r) => r.opts.name === "conversation.chat.markdown.fence");
  assert.ok(fence, "conversation.chat.markdown.fence should be registered");
  assert.equal(fence.opts.key, "tts");

  for (const c of cleanups) c();
});

test("matchesTrigger and formatTrigger handle keyboard combos, F13-F24, and mouse side buttons", () => {
  const { exports } = loadClientModule();
  const { matchesTrigger, formatTrigger } = exports;

  const sideBack = { kind: "mouse", button: 3, modifiers: [] };
  assert.equal(matchesTrigger(sideBack, { button: 3, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, "mouse"), true);
  assert.equal(matchesTrigger(sideBack, { button: 4, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, "mouse"), false);
  assert.equal(matchesTrigger(sideBack, { button: 3, ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }, "mouse"), false);
  assert.match(formatTrigger(sideBack, "zh"), /后退侧键/);

  const f13Combo = { kind: "keyboard", code: "F13", modifiers: ["control", "alt"] };
  assert.equal(matchesTrigger(f13Combo, { code: "F13", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false }, "keyboard"), true);
  assert.equal(matchesTrigger(f13Combo, { code: "F13", ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }, "keyboard"), false);
  assert.equal(formatTrigger(f13Combo, "zh"), "Ctrl + Alt + F13");
});

test("findVoiceInputAction locates official controls and ignores dialogs; readAloud shortcut is removed", () => {
  const { exports } = loadClientModule();
  const { findVoiceInputAction } = exports;
  assert.equal("findReadAloudButton" in exports, false);

  const makeButton = (attrs = {}, { insideDialog = false, disabled = false, text = "" } = {}) => ({
    disabled,
    textContent: text,
    getAttribute: (k) => attrs[k] ?? null,
    closest: (sel) => (sel === '[role="dialog"]' && insideDialog ? {} : null),
    getBoundingClientRect: () => ({ width: 24, height: 24 }),
    click() {},
  });

  // Voice input idle start button
  const micBtn = makeButton({ "aria-label": "开始录音" });
  const dialogMicBtn = makeButton({ "aria-label": "开始录音" }, { insideDialog: true });
  const idleDoc = {
    querySelectorAll(sel) {
      if (sel === "[data-voice-activity]") return [];
      if (sel === "button") return [dialogMicBtn, micBtn];
      return [];
    },
  };
  const startAction = findVoiceInputAction(idleDoc);
  assert.equal(startAction?.kind, "start");
  assert.equal(startAction?.element, micBtn);

  // Voice input recording stop button
  const stopBtn = makeButton({ "aria-label": "停止并识别" });
  const cancelBtn = makeButton({ "aria-label": "取消" });
  const recDoc = {
    querySelectorAll(sel) {
      if (sel === "[data-voice-activity]") {
        return [{
          getAttribute: (k) => (k === "data-voice-activity" ? "recording" : null),
          closest: () => null,
          querySelectorAll: () => [cancelBtn, stopBtn],
        }];
      }
      return [];
    },
  };
  const stopAction = findVoiceInputAction(recDoc);
  assert.equal(stopAction?.kind, "stop");
  assert.equal(stopAction?.element, stopBtn);
});

test("shortcut engine handles mouse side button toggle and prevents default navigation", async () => {
  const { exports, mockWindow, mockDocument } = loadClientModule();
  let clicked = 0;
  const micBtn = {
    disabled: false,
    getAttribute: (k) => (k === "aria-label" ? "开始录音" : null),
    closest: () => null,
    getBoundingClientRect: () => ({ width: 24, height: 24 }),
    click() {
      clicked += 1;
    },
  };
  mockDocument.querySelectorAll = (sel) => {
    if (sel === "button") return [micBtn];
    return [];
  };

  const cleanups = [];
  exports.apply({
    effect(fn) {
      const c = fn();
      if (typeof c === "function") cleanups.push(c);
    },
    get: () => undefined,
    slots: {
      inject: (_n, cb) => cb(),
      register: () => () => {},
    },
  });

  // Let initial fetchJson('/dsh-voice-suite/state') resolve
  await new Promise((r) => setTimeout(r, 20));

  let preventedDown = false;
  mockWindow.dispatch("mousedown", {
    button: 3,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    isComposing: false,
    target: { tagName: "DIV" },
    preventDefault() { preventedDown = true; },
    stopPropagation() {},
  });
  assert.equal(preventedDown, true);
  assert.equal(clicked, 1);

  let preventedAux = false;
  mockWindow.dispatch("auxclick", {
    button: 3,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    preventDefault() { preventedAux = true; },
    stopPropagation() {},
  });
  assert.equal(preventedAux, true);

  for (const c of cleanups) c();
});

test("client.js removes shortcut examples and voice dropdown while adding local audio cache UI", () => {
  const clientPath = path.resolve(import.meta.dirname, "../client.js");
  const code = fs.readFileSync(clientPath, "utf8");
  assert.doesNotMatch(code, /Alt \+ Space/);
  assert.doesNotMatch(code, /"F9"/);
  assert.doesNotMatch(code, /handleOfficialVoiceChange/);
  assert.doesNotMatch(code, /音色列表（逗号或换行分隔）/);
  assert.match(code, /本地音频缓存/);
  assert.match(code, /打开目录/);
  assert.match(code, /清理缓存/);
});
