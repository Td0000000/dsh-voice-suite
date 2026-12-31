// Background TTS server lifecycle manager: on-demand start, resident mode, and idle/manual VRAM release.
import { spawn } from "node:child_process";
import { sanitizeProcessName } from "./config.js";
import { tokenizeArgs } from "./tts-engines.js";

const MAX_OUTPUT_TAIL_BYTES = 4096;
const HEALTH_POLL_INTERVAL_MS = 400;
const HEALTH_TIMEOUT_MS = 1500;

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason || new Error("Aborted"));
    };
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

function runCommandQuiet(command, args, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      resolve(code);
    };
    try {
      const child = spawn(command, args, {
        stdio: "ignore",
        windowsHide: true,
        shell: false,
      });
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        finish(-1);
      }, timeoutMs);
      child.once("error", () => {
        clearTimeout(timer);
        finish(-1);
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        finish(code ?? -1);
      });
    } catch {
      finish(-1);
    }
  });
}

function resolveHealthUrl(lc, fallbackEndpointUrl) {
  const configured = lc?.healthUrl?.trim();
  if (configured) return configured;
  const endpoint = typeof fallbackEndpointUrl === "string" ? fallbackEndpointUrl.trim() : "";
  if (!endpoint) return "";
  try {
    return new URL(endpoint).origin;
  } catch {
    return "";
  }
}

export function createServerLifecycle(ctx, getLifecycleConfig, getFallbackEndpointUrl = () => "") {
  const readLifecycle = () => {
    const raw = getLifecycleConfig?.();
    return raw && typeof raw === "object" ? raw : {};
  };
  let state = "stopped"; // 'stopped' | 'starting' | 'running' | 'stopping'
  let healthy = false;
  let child = null;
  let managedPid = null;
  let activeJobs = 0;
  let startPromise = null;
  let idleTimer = null;
  let idleReleaseAt = null;
  let lastError = null;
  let outputTail = "";
  let disposed = false;

  const clearIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    idleReleaseAt = null;
  };

  const appendTail = (chunk) => {
    const str = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    outputTail = (outputTail + str).slice(-MAX_OUTPUT_TAIL_BYTES);
  };

  const checkHealth = async (callerSignal) => {
    const url = resolveHealthUrl(readLifecycle(), getFallbackEndpointUrl?.());
    if (!url) return false;
    const timeoutSignal = AbortSignal.timeout(HEALTH_TIMEOUT_MS);
    const signal = callerSignal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([callerSignal, timeoutSignal])
      : timeoutSignal;
    try {
      const res = await fetch(url, { method: "GET", signal });
      const ok = res.ok;
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      return ok;
    } catch {
      return false;
    }
  };

  const refreshHealth = async () => {
    if (state === "starting" || state === "stopping") return getStatus();
    const ok = await checkHealth();
    healthy = ok;
    if (ok) {
      state = "running";
    } else if (!child || child.exitCode !== null) {
      state = "stopped";
      child = null;
      managedPid = null;
    }
    return getStatus();
  };

  const getStatus = () => {
    const lc = readLifecycle();
    return {
      mode: lc.mode || "on-demand",
      state,
      healthy,
      managedPid,
      activeJobs,
      idleReleaseAt,
      idleReleaseSeconds: Number(lc.idleReleaseSeconds ?? 60),
      lastError,
      lastOutputTail: outputTail ? outputTail.slice(-600) : "",
    };
  };

  const stop = async () => {
    clearIdleTimer();
    const lc = readLifecycle();
    const pidToKill = managedPid;
    const procName = sanitizeProcessName(lc.stopProcessName);

    state = "stopping";
    lastError = null;

    if (pidToKill !== null) {
      if (process.platform === "win32") {
        await runCommandQuiet("taskkill", ["/PID", String(pidToKill), "/T", "/F"]);
      } else {
        try {
          process.kill(pidToKill, "SIGTERM");
        } catch {
          // ignore
        }
        await wait(300).catch(() => {});
        try {
          process.kill(pidToKill, "SIGKILL");
        } catch {
          // ignore
        }
      }
    }

    if (process.platform === "win32" && procName) {
      await runCommandQuiet("taskkill", ["/IM", `${procName}.exe`, "/F"]);
    }

    if (child && child.exitCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }

    child = null;
    managedPid = null;
    // Brief settle then confirm health state
    await wait(200).catch(() => {});
    healthy = await checkHealth();
    state = healthy ? "running" : "stopped";
    return getStatus();
  };

  const start = async (callerSignal) => {
    clearIdleTimer();
    if (await checkHealth(callerSignal)) {
      healthy = true;
      state = "running";
      lastError = null;
      return getStatus();
    }

    if (startPromise) {
      return startPromise;
    }

    const runStart = async () => {
      const lc = readLifecycle();
      const cmdLine = typeof lc.startCommand === "string" ? lc.startCommand.trim() : "";
      if (!cmdLine) {
        throw new Error("未配置后台服务启动命令，请先在设置中填写或手动启动服务");
      }
      const tokens = tokenizeArgs(cmdLine);
      if (tokens.length === 0) {
        throw new Error("启动命令无效");
      }

      const [bin, ...args] = tokens;
      state = "starting";
      healthy = false;
      lastError = null;
      outputTail = "";

      let spawned;
      try {
        spawned = spawn(bin, args, {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
          shell: false,
        });
      } catch (err) {
        state = "stopped";
        lastError = `启动命令失败：${err.message}`;
        throw new Error(lastError);
      }

      child = spawned;
      managedPid = spawned.pid ?? null;

      spawned.stdout?.on("data", appendTail);
      spawned.stderr?.on("data", appendTail);

      let earlyExit = null;
      let spawnErr = null;
      spawned.once("error", (err) => {
        spawnErr = err;
      });
      spawned.once("close", (code) => {
        earlyExit = code ?? -1;
        if (child === spawned) {
          child = null;
          managedPid = null;
          if (state === "running") {
            state = "stopped";
            healthy = false;
          }
        }
      });

      const timeoutMs = Math.max(5, Number(lc.startupTimeoutSec) || 30) * 1000;
      const deadline = Date.now() + timeoutMs;

      while (Date.now() < deadline) {
        if (callerSignal?.aborted) {
          throw callerSignal.reason || new Error("启动已取消");
        }
        if (spawnErr) {
          state = "stopped";
          lastError = `启动失败：${spawnErr.message}`;
          throw new Error(lastError);
        }
        if (await checkHealth(callerSignal)) {
          healthy = true;
          state = "running";
          lastError = null;
          return getStatus();
        }
        if (earlyExit !== null) {
          // Process exited quickly; wait briefly once in case it spawned a detached child.
          await wait(500, callerSignal).catch(() => {});
          if (await checkHealth(callerSignal)) {
            healthy = true;
            state = "running";
            lastError = null;
            return getStatus();
          }
          state = "stopped";
          const tail = outputTail.trim().slice(-240);
          lastError = `TTS 服务启动进程提前退出 (code=${earlyExit})${tail ? `: ${tail}` : ""}`;
          throw new Error(lastError);
        }
        await wait(HEALTH_POLL_INTERVAL_MS, callerSignal);
      }

      state = "stopped";
      lastError = `等待 TTS 服务就绪超时（${Math.round(timeoutMs / 1000)}s）`;
      throw new Error(lastError);
    };

    startPromise = runStart().finally(() => {
      startPromise = null;
    });
    return startPromise;
  };

  const scheduleIdleReleaseIfNeeded = () => {
    clearIdleTimer();
    if (disposed || activeJobs > 0) return;
    const lc = readLifecycle();
    if (lc.mode !== "on-demand") return;

    const delaySec = Math.max(0, Number(lc.idleReleaseSeconds ?? 60));
    if (delaySec === 0) {
      void stop().catch(() => {});
      return;
    }

    idleReleaseAt = Date.now() + delaySec * 1000;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      idleReleaseAt = null;
      if (activeJobs === 0 && !disposed) {
        void stop().catch(() => {});
      }
    }, delaySec * 1000);
  };

  /**
   * Acquire a usage lease before synthesis.
   * Automatically starts the server when mode !== 'external'.
   */
  const acquireLease = async (callerSignal) => {
    activeJobs += 1;
    clearIdleTimer();
    const lc = readLifecycle();
    try {
      if (lc.mode !== "external") {
        await start(callerSignal);
      }
    } catch (err) {
      activeJobs = Math.max(0, activeJobs - 1);
      scheduleIdleReleaseIfNeeded();
      throw err;
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      activeJobs = Math.max(0, activeJobs - 1);
      scheduleIdleReleaseIfNeeded();
    };
  };

  ctx.effect(() => () => {
    disposed = true;
    clearIdleTimer();
    if (managedPid !== null) {
      void stop().catch(() => {});
    }
  });

  return {
    checkHealth,
    refreshHealth,
    start,
    stop,
    acquireLease,
    getStatus,
  };
}

export function createTtsLifecycle(ctx, getConfig) {
  return createServerLifecycle(
    ctx,
    () => getConfig()?.tts?.lifecycle,
    () => getConfig()?.tts?.endpointUrl,
  );
}
