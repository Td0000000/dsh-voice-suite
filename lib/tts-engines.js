// Universal HTTP JSON TTS engine (OpenAI-compatible or arbitrary JSON body template).
import { computeCacheKey } from "./audio-cache.js";
import { normalizeToPcmStream } from "./audio.js";

function escapeJsonStringInner(value) {
  return JSON.stringify(String(value ?? "")).slice(1, -1);
}

/**
 * Interpolate `{{text}}`, `{{voice}}`, `{{speed}}`, `{{output}}` safely.
 * - jsonMode: escapes string values for embedding inside JSON string literals.
 * - urlMode: URL-encodes values for query parameters / paths.
 */
export function interpolateTemplate(template, vars = {}, options = {}) {
  const { jsonMode = false, urlMode = false } = options;
  const source = typeof template === "string" ? template : "";
  return source.replace(/\{\{\s*(text|voice|speed|output)\s*\}\}/g, (_match, key) => {
    const raw = vars[key];
    if (key === "speed") {
      const num = Number(raw);
      return Number.isFinite(num) ? String(num) : "1";
    }
    const str = raw === undefined || raw === null ? "" : String(raw);
    if (jsonMode) return escapeJsonStringInner(str);
    if (urlMode) return encodeURIComponent(str);
    return str;
  });
}

/**
 * Split a CLI command string into argv tokens respecting single/double quotes (no shell).
 * Preserves Windows backslashes inside double quotes except `\"` and `\\`.
 */
export function tokenizeArgs(template) {
  if (typeof template !== "string") return [];
  const args = [];
  let current = "";
  let inToken = false;
  let quote = null;

  for (let i = 0; i < template.length; i += 1) {
    const ch = template[i];
    if (quote) {
      if (
        ch === "\\" &&
        quote === '"' &&
        i + 1 < template.length &&
        (template[i + 1] === '"' || template[i + 1] === "\\")
      ) {
        i += 1;
        current += template[i];
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      inToken = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        args.push(current);
        current = "";
        inToken = false;
      }
      continue;
    }
    current += ch;
    inToken = true;
  }
  if (inToken) args.push(current);
  return args;
}

function validateHttpUrl(rawUrl, label) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return `${label} 不能为空`;
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return `${label} 不是合法的 URL：${rawUrl}`;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return `${label} 仅支持 http:// 或 https:// 协议`;
  }
  return null;
}

function parseJsonObject(raw, label, { allowEmpty = true } = {}) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) {
    if (allowEmpty) return { ok: true, value: {} };
    return { ok: false, error: `${label} 不能为空` };
  }
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: `${label} 必须是 JSON 对象` };
    }
    return { ok: true, value: parsed };
  } catch (err) {
    return { ok: false, error: `${label} JSON 解析失败：${err.message}` };
  }
}

/**
 * Build a validated JSON request body string from `requestBodyJson`.
 * - If `{{text}}` (or `{{voice}}`) placeholder exists, interpolates with safe JSON escaping.
 * - If `{{text}}` is absent, parses JSON object (default `{}`) and injects `input: text`
 *   (OpenAI-compatible shorthand).
 */
export function buildHttpRequestBody(requestBodyJson, { text = "", voice = "" } = {}) {
  const raw = typeof requestBodyJson === "string" ? requestBodyJson.trim() : "";
  if (!raw) {
    return JSON.stringify({ input: String(text) });
  }

  const hasTextToken = /\{\{\s*text\s*\}\}/.test(raw);
  const hasVoiceToken = /\{\{\s*voice\s*\}\}/.test(raw);

  if (hasTextToken || hasVoiceToken) {
    const interpolated = interpolateTemplate(raw, { text, voice }, { jsonMode: true });
    let parsed;
    try {
      parsed = JSON.parse(interpolated);
    } catch (err) {
      throw new Error(`请求参数 JSON 格式错误：${err.message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("请求参数 JSON 必须是对象");
    }
    if (!hasTextToken && parsed.input === undefined) {
      parsed.input = String(text);
    }
    return JSON.stringify(parsed);
  }

  const check = parseJsonObject(raw, "请求参数 JSON", { allowEmpty: true });
  if (!check.ok) throw new Error(check.error);
  const payload = { ...check.value, input: String(text) };
  return JSON.stringify(payload);
}

export function computeSynthesisCacheKey(ttsConfig, input) {
  const voice = String(input?.voice || ttsConfig?.voices?.[0] || "");
  const requestBody = buildHttpRequestBody(ttsConfig?.requestBodyJson, {
    text: String(input?.text ?? ""),
    voice,
  });
  return computeCacheKey({
    endpointUrl: ttsConfig?.endpointUrl,
    requestBody,
    sampleRate: ttsConfig?.sampleRate || 24000,
    responseFormat: ttsConfig?.responseFormat || "auto",
  });
}

export function validateEngineConfig(ttsConfig) {
  if (!ttsConfig || typeof ttsConfig !== "object") {
    return { ok: false, message: "TTS 配置缺失" };
  }
  const urlErr = validateHttpUrl(ttsConfig.endpointUrl, "请求链接");
  if (urlErr) return { ok: false, message: urlErr };

  const hdrCheck = parseJsonObject(ttsConfig.headersJson, "请求头 JSON", { allowEmpty: true });
  if (!hdrCheck.ok) return { ok: false, message: hdrCheck.error };

  try {
    buildHttpRequestBody(ttsConfig.requestBodyJson, { text: "test", voice: "default" });
  } catch (err) {
    return { ok: false, message: err.message };
  }

  return { ok: true };
}

function combineSignal(callerSignal, timeoutMs) {
  const timeout = Math.max(1000, Number(timeoutMs) || 60000);
  const timeoutSignal = AbortSignal.timeout(timeout);
  if (!callerSignal) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort(callerSignal.reason || timeoutSignal.reason);
  if (callerSignal.aborted || timeoutSignal.aborted) {
    onAbort();
  } else {
    callerSignal.addEventListener("abort", onAbort, { once: true });
    timeoutSignal.addEventListener("abort", onAbort, { once: true });
  }
  return controller.signal;
}

async function readErrorDetail(res) {
  try {
    const text = await res.text();
    return text.slice(0, 300).replace(/\s+/g, " ").trim();
  } catch {
    return "";
  }
}

/**
 * Synthesize text to mono s16le PCM chunks at `ttsConfig.sampleRate`.
 */
export async function* synthesizeWithEngine(ttsConfig, input, callerSignal) {
  const text = String(input?.text ?? "");
  if (!text.trim()) return;

  const urlErr = validateHttpUrl(ttsConfig.endpointUrl, "请求链接");
  if (urlErr) throw new Error(urlErr);

  const hdrs = parseJsonObject(ttsConfig.headersJson, "请求头 JSON", { allowEmpty: true });
  if (!hdrs.ok) throw new Error(hdrs.error);

  const voice = String(input?.voice || ttsConfig.voices?.[0] || "");
  const body = buildHttpRequestBody(ttsConfig.requestBodyJson, { text, voice });
  const headers = { ...hdrs.value };
  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
  if (!hasContentType) {
    headers["Content-Type"] = "application/json";
  }

  const signal = combineSignal(callerSignal, ttsConfig.timeoutMs);
  const res = await fetch(ttsConfig.endpointUrl, {
    method: "POST",
    headers,
    body,
    signal,
  });

  if (!res.ok) {
    const detail = await readErrorDetail(res);
    throw new Error(`TTS 请求失败 HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (contentType.startsWith("application/json")) {
    const detail = await readErrorDetail(res);
    throw new Error(`TTS 返回 JSON 错误而非音频${detail ? `: ${detail}` : ""}`);
  }

  if (!res.body) {
    throw new Error("TTS 响应体为空");
  }

  yield* normalizeToPcmStream(
    res.body,
    {
      format: ttsConfig.responseFormat || "auto",
      targetSampleRate: ttsConfig.sampleRate,
    },
    signal,
  );
}
