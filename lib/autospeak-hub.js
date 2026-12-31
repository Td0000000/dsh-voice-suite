// Shared in-process bridge for preset-scoped auto-speak and open third-party preset plugin registry.
import { loadConfig } from "./config.js";

export const PRESET_PLUGINS_SYMBOL = Symbol.for("dsh.presetPlugins");

function notifyListeners(listeners) {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // keep notifying remaining listeners
    }
  }
}

export function getPresetPluginRegistry() {
  const existing = globalThis[PRESET_PLUGINS_SYMBOL];
  if (existing && typeof existing === "object" && existing.entries instanceof Map) {
    return existing;
  }
  const entries = new Map();
  const listeners = new Set();
  const registry = {
    version: 1,
    entries,
    listeners,
    register(desc) {
      if (!desc || typeof desc !== "object") {
        throw new TypeError("preset plugin descriptor must be an object");
      }
      const id = typeof desc.id === "string" ? desc.id.trim() : "";
      if (!id) {
        throw new TypeError("preset plugin descriptor requires a nonempty string id");
      }
      entries.set(id, desc);
      notifyListeners(listeners);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (entries.get(id) === desc) {
          entries.delete(id);
          notifyListeners(listeners);
        }
      };
    },
    unregister(id) {
      if (entries.delete(id)) {
        notifyListeners(listeners);
        return true;
      }
      return false;
    },
    list() {
      return [...entries.values()];
    },
    subscribe(fn) {
      if (typeof fn !== "function") return () => {};
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
  globalThis[PRESET_PLUGINS_SYMBOL] = registry;
  return registry;
}

// In-process host bridge shared between lib/tag-autospeak.js and lib/autospeak-plugin.js
let hostBridge = null;
const mountedResolvers = new Set();

export function setHostBridge(bridge) {
  hostBridge = bridge && typeof bridge === "object" ? bridge : null;
  const active = hostBridge;
  return () => {
    if (hostBridge === active) {
      hostBridge = null;
    }
  };
}

export function getEffectiveConfig() {
  if (hostBridge && typeof hostBridge.getConfig === "function") {
    return hostBridge.getConfig();
  }
  return loadConfig();
}

export function dispatchSessionEvent(session, event, meta = {}) {
  if (hostBridge && typeof hostBridge.dispatchAutoSpeak === "function") {
    return hostBridge.dispatchAutoSpeak(session, event, meta);
  }
  return false;
}

export function registerMountedPreset(resolveIdFn) {
  if (typeof resolveIdFn !== "function") return () => {};
  mountedResolvers.add(resolveIdFn);
  return () => {
    mountedResolvers.delete(resolveIdFn);
  };
}

export function listMountedPresets() {
  const ids = new Set();
  for (const resolver of mountedResolvers) {
    try {
      const id = resolver();
      if (typeof id === "string" && id.trim()) {
        ids.add(id.trim());
      }
    } catch {
      // ignore single resolver failure
    }
  }
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
