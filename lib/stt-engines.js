// Universal HTTP STT engine:
// - Default mode: OpenAI / Whisper.cpp compatible multipart/form-data uploading WAV bytes in `fileField`
//   plus any fields specified in `requestBodyJson`.
// - JSON mode: if `requestBodyJson` contains `{{audio_base64}}`, sends a JSON POST request directly.
import crypto from "node:crypto";
import { parseWavHeader } from "./audio.js";

function escapeJsonStringInner(value) {
  return JSON.stringify(String(value ?? "")).slice(1, -1);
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

export function interpolateSttTemplate(template, { language = "", audioBase64 = "" } = {}) {
  const source = typeof template === "string" ? template : "";
  return source.replace(/\{\{\s*(language|audio_base64)\s*\}\}/g, (_m, key) => {
    if (key === "audio_base64") return escapeJsonStringInner(audioBase64);
    const normalizedLang = language === "auto" ? "" : String(language ?? "");
    return escapeJsonStringInner(normalizedLang);
  });
}

export function validateSttConfig(customCfg) {
  if (!customCfg || typeof customCfg !== "object") {
    return { ok: false, message: "自定义 STT 配置缺失" };
  }
  const urlErr = validateHttpUrl(customCfg.endpointUrl, "STT 请求链接");
  if (urlErr) return { ok: false, message: urlErr };

  const hdrCheck = parseJsonObject(customCfg.headersJson, "STT 请求头 JSON", { allowEmpty: true });
  if (!hdrCheck.ok) return { ok: false, message: hdrCheck.error };

  const rawBody = typeof customCfg.requestBodyJson === "string" ? customCfg.requestBodyJson.trim() : "";
  if (rawBody) {
    const interpolated = interpolateSttTemplate(rawBody, { language: "zh", audioBase64: "AAAA" });
    const bodyCheck = parseJsonObject(interpolated, "STT 请求参数 JSON", { allowEmpty: true });
    if (!bodyCheck.ok) return { ok: false, message: bodyCheck.error };
  }

  return { ok: true };
}

export function buildMultipartBody(audioBuffer, fields = {}, fileField = "file") {
  const boundary = `dsh-stt-${crypto.randomUUID()}`;
  const chunks = [];
  const safeField = /^[A-Za-z0-9_.-]{1,40}$/.test(String(fileField || "")) ? String(fileField) : "file";

  for (const [key, value] of Object.entries(fields || {})) {
    if (value === undefined || value === null) continue;
    const strVal = typeof value === "object" ? JSON.stringify(value) : String(value);
    // Omit empty language so Whisper/OpenAI-compatible servers auto-detect.
    if (key === "language" && !strVal.trim()) continue;
    const safeKey = String(key).replace(/["\r\n]/g, "");
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${safeKey}"\r\n\r\n${strVal}\r\n`,
        "utf8",
      ),
    );
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${safeField}"; filename="recording.wav"\r\nContent-Type: audio/wav\r\n\r\n`,
      "utf8",
    ),
  );
  chunks.push(audioBuffer);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"));

  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function getByPath(obj, dotPath) {
  if (!obj || typeof obj !== "object") return undefined;
  const parts = String(dotPath || "").split(".").map((s) => s.trim()).filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

export function extractTranscriptText(rawResponse, contentType, textPath = "text") {
  const trimmed = String(rawResponse ?? "").trim();
  if (!trimmed) return "";

  const looksJson =
    String(contentType || "").toLowerCase().includes("json") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[");

  if (!looksJson) {
    return trimmed;
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return trimmed;
  }

  const candidates = [
    textPath,
    "text",
    "transcript",
    "data.text",
    "result.text",
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const val = getByPath(parsed, candidate);
    if (typeof val === "string") {
      return val.trim();
    }
  }
  return "";
}

function combineSignal(callerSignal, timeoutMs) {
  const timeout = Math.max(1000, Number(timeoutMs) || 60000);
  const timeoutSignal = AbortSignal.timeout(timeout);
  if (!callerSignal) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return timeoutSignal;
}

function estimateWavSeconds(audioBuf) {
  try {
    const hdr = parseWavHeader(audioBuf);
    if (!hdr || !hdr.sampleRate || !hdr.channels || !hdr.bitsPerSample) return 0;
    const bytesPerSec = hdr.sampleRate * hdr.channels * (hdr.bitsPerSample / 8);
    if (!bytesPerSec) return 0;
    return Number((hdr.dataSize / bytesPerSec).toFixed(3));
  } catch {
    return 0;
  }
}

export async function transcribeWithEngine(customCfg, input, callerSignal) {
  const startedAt = performance.now();
  const validation = validateSttConfig(customCfg);
  if (!validation.ok) {
    throw new Error(validation.message);
  }

  const rawAudio = input?.audio;
  const audioBuf = Buffer.isBuffer(rawAudio)
    ? rawAudio
    : rawAudio instanceof Uint8Array
      ? Buffer.from(rawAudio.buffer, rawAudio.byteOffset, rawAudio.byteLength)
      : Buffer.alloc(0);
  if (audioBuf.byteLength === 0) {
    throw new Error("录音数据为空");
  }

  const language = typeof input?.language === "string" ? input.language.trim() : "auto";
  const hdrs = parseJsonObject(customCfg.headersJson, "STT 请求头 JSON", { allowEmpty: true });
  if (!hdrs.ok) throw new Error(hdrs.error);

  const rawBody = typeof customCfg.requestBodyJson === "string" ? customCfg.requestBodyJson.trim() : "";
  const isJsonBase64Mode = /\{\{\s*audio_base64\s*\}\}/.test(rawBody);

  const headers = { ...hdrs.value };
  let body;

  if (isJsonBase64Mode) {
    const rendered = interpolateSttTemplate(rawBody, {
      language,
      audioBase64: audioBuf.toString("base64"),
    });
    const parsed = parseJsonObject(rendered, "STT 请求参数 JSON", { allowEmpty: false });
    if (!parsed.ok) throw new Error(parsed.error);
    body = JSON.stringify(parsed.value);
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }
  } else {
    let fields = {};
    if (rawBody) {
      const rendered = interpolateSttTemplate(rawBody, { language });
      const parsed = parseJsonObject(rendered, "STT 请求参数 JSON", { allowEmpty: true });
      if (!parsed.ok) throw new Error(parsed.error);
      fields = parsed.value;
    }
    const multipart = buildMultipartBody(audioBuf, fields, customCfg.fileField || "file");
    body = multipart.body;
    headers["Content-Type"] = multipart.contentType;
  }

  const signal = combineSignal(callerSignal, customCfg.timeoutMs);
  const res = await fetch(customCfg.endpointUrl, {
    method: "POST",
    headers,
    body,
    signal,
  });

  const respText = await res.text();
  if (!res.ok) {
    const detail = respText.slice(0, 300).replace(/\s+/g, " ").trim();
    throw new Error(`STT 请求失败 HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }

  const text = extractTranscriptText(
    respText,
    res.headers.get("content-type") || "",
    customCfg.textPath || "text",
  );
  return {
    text,
    audioSeconds: estimateWavSeconds(audioBuf),
    inferenceSeconds: Number(((performance.now() - startedAt) / 1000).toFixed(3)),
  };
}
