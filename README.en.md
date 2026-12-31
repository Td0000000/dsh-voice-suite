![DSH Voice Suite](assets/banner.svg)

# dsh-voice-suite

> **Enhancement suite built on DeepSeek Harness (DSH)'s official Voice input and Read aloud bundles: keyboard/mouse side-button shortcuts, universal HTTP JSON local TTS takeover, on-demand server lifecycle & VRAM release, local audio cache management, and opt-in tag-based AI auto-speak**

[简体中文](README.md) · **English** · [Changelog](CHANGELOG.md) · [Releases](https://github.com/Td0000000/dsh-voice-suite/releases) · [MIT License](LICENSE)

[![Version](https://img.shields.io/badge/version-v0.6.2-2563eb.svg)](https://github.com/Td0000000/dsh-voice-suite/releases/tag/v0.6.2)
[![DSH Support](https://img.shields.io/badge/DSH-0.4.0--alpha.1%2B-0f766e.svg)](#host-compatibility)
[![License: MIT](https://img.shields.io/badge/license-MIT-4f7cff.svg)](LICENSE)
[![DSH Web Plugin](https://img.shields.io/badge/DSH-Official%20Standard%20Plugin-8a5cff.svg)](#installation)

`dsh-voice-suite` is a community-maintained DeepSeek Harness (DSH) plugin built strictly to the official DSH plugin manifest, detail page, and packaging specification (`dsh.manifestVersion: 1`, `cordis.patch.yml`, `locale/*.json`, `docs/DETAIL*.md`, `icon.svg`, and standard npm `package/` tarball layout). It is not an official DeepSeek AI product.

After installation, open **Settings → Voice suite**.

---

## Depends on & Extends Two Official DSH Bundles

This plugin does not ship speech models or weights. It **explicitly depends on and extends two official DSH voice bundles**:

| Required Official Bundle | Included Official Plugins | What `dsh-voice-suite` Adds |
| :--- | :--- | :--- |
| **Voice input (Speech-to-Text)**<br>`@deepseek-ai/dsh-experimental-voice-input-bundle` | `dsh-experimental-speech-to-text`, `dsh-experimental-speech-to-text-sensevoice`, `dsh-experimental-client-ui-voice-input`, `dsh-experimental-api-speech-to-text` | In-window **keyboard & mouse side-button shortcuts** (toggle or push-to-talk, navigation suppression), plus centralized controls for default provider, language, and audio duration/size limits. |
| **Read aloud (Text-to-Speech)**<br>`@deepseek-ai/dsh-read-aloud-bundle` | `dsh-text-to-speech`, `dsh-read-aloud`, `dsh-client-ui-read-aloud`, `dsh-text-to-speech-deepseek` | Registers a **universal HTTP JSON local TTS provider** with official `textToSpeech` to take over read-aloud, plus **on-demand server start & idle VRAM/RAM release**, **local WAV cache**, and **opt-in tag-based AI auto-speak**. |

> [!IMPORTANT]
> **Disable the official DeepSeek cloud synthesis toggle when using local TTS!**
>
> Open **Settings → Plugins**, find **DeepSeek cloud synthesis** (`text-to-speech-deepseek` / `@deepseek-ai/dsh-text-to-speech-deepseek`) under the official Read aloud bundle, and **turn it OFF**.
> Turning it off guarantees read-aloud requests never go to DeepSeek's cloud `/v1/tools/tts` endpoint and avoids unintended cloud traffic or per-character billing.

> [!NOTE]
> Local TTS requires your own HTTP POST JSON speech server (OpenAI `/v1/audio/speech`-compatible or any custom local TTS server). Keep the two official voice bundles enabled for the features you intend to enhance.

---

## Key Features

### 1. Voice Input Shortcuts (Speech-to-Text)
- Supports keyboard combos, `F1`–`F24`, middle click, mouse back (`XButton1`), and mouse forward (`XButton2`).
- Minimal shortcut recorder with only a **Clear** button (no preset example clutter).
- Supports **toggle** and **push-to-talk** modes, optional editable-field activation, mouse navigation prevention, auto-focus after transcript insertion, and lightweight status toasts.

### 2. Speech-to-Text Controls & Custom STT Endpoint
- Switch default recognition providers (official SenseVoice, DeepSeek cloud, or your custom local STT) and language (`auto`, `zh`, `en`, `yue`, `ja`, `ko`, etc.).
- **Custom STT endpoint (local / OpenAI-compatible)**: enter a **POST URL** and a **JSON request body**, with one-click **Enable custom STT** / **Restore official default**:
  - Defaults to OpenAI / Whisper.cpp `multipart/form-data` WAV upload (omitting empty `language` on `"auto"` so servers auto-detect).
  - Automatically switches to JSON POST when `{{audio_base64}}` is present; advanced options cover display name, headers JSON, file field name, JSON text extraction path, and timeout.
- Edit official `api-speech-to-text` and `speech-to-text-sensevoice` limits (`maxDurationSeconds`, `maxAudioBytes`) via `configEditor`.

### 3. Universal HTTP JSON Local TTS & Official Read-Aloud Takeover
- **Minimalist setup**: one **POST endpoint URL** and one **JSON request body**.
  - Put `voice`, `language`, `model`, `speed`, etc. directly in JSON so any local TTS backend handles them natively (no rigid UI voice dropdown).
  - Supports `{{text}}` placeholder with safe JSON escaping; when omitted, injects `input` automatically (OpenAI-compatible shorthand).
- **Audio normalization**: supports `auto`, `wav`, `pcm`, `mp3`, `ogg`, and `flac`; zero-copy fast path for matching mono s16le WAV, and streaming `ffmpeg` resampling when needed.
- One-click takeover / restore official cloud provider, inline auditioning, and advanced settings for request headers, timeout, and official `read-aloud` segment/prefetch pacing.

### 4. Background TTS Lifecycle & VRAM/RAM Release
- **`on-demand` (recommended)**: auto-starts the local TTS server before synthesis, polls health check, and releases it after configurable idle seconds (`0` = release immediately after playback).
- **`resident`**: keeps the server warm after first start.
- **`external`**: lets you manage an external server manually.
- Includes manual **Start** / **Release** buttons; on Windows, shuts down the spawned PID tree cleanly with `taskkill /PID <pid> /T /F` (process-name kill is optional and empty by default).

### 5. Local Audio Cache Management
- Defaults to `~/.dsh/voice-suite-cache` (customizable in Settings), displaying active directory, file count, and total size.
- Cache hits replay directly without waking the local TTS server.
- One-click **Open folder** and safe **Clear cache** (deletes only `dsh-tts-*.wav` files generated by this plugin, leaving unrelated files untouched).

### 6. Strictly Preset-Scoped AI Tag Auto-Speak (Never Global, Never Subagents)
- **Zero global exposure**: even when enabled in **Settings → Voice suite**, this plugin **never registers a global system prompt section and never listens globally to session events**.
- **Per-preset opt-in under Non-official plugins**: always registered in the open `Symbol.for("dsh.presetPlugins")` registry as **AI tag auto-speak (Voice suite)** with **no separate global toggle**. Checking it in a preset directly activates `<tts>` instructions and playback for that preset's main conversation.
- **Strict subagent isolation**: delegated subagents (`origin === "subagent"` or `parentSession` set) and `subagentOnly` presets never receive `<tts>` instructions and never trigger speech playback, even if they inherit the same preset.
- **Manual mounting supported**: can also be added directly to any custom DSH preset's `plugins` list as `dsh-voice-suite/autospeak-plugin` with `config: { presetId: "<your-preset-id>" }`.
- **Concise prompt & replay chips**: instructs AI for 1–3 concise spoken sentences covering key points only; folds ```` ```tts ```` fences into replay chips and shows a floating **Stop / Release** pill during playback.

---

## Switches & Overhead Overview

| Feature / Switch | Owner | Default | Extra Requests / Prompt Tokens |
| :--- | :--- | :--- | :--- |
| **DeepSeek cloud synthesis** (`text-to-speech-deepseek`) | Official Read aloud | On (official) | **Turn OFF for local TTS** to avoid cloud requests & billing |
| **Local TTS takeover** | `dsh-voice-suite` | On | Local endpoint only; zero requests on cache hits |
| **AI tag auto-speak** | `dsh-voice-suite/autospeak-plugin` | **Per-preset** | **No global toggle, never global**; takes effect strictly when checked under Non-official plugins inside a main preset (zero tokens for subagents) |
| **Voice input shortcuts** | `dsh-voice-suite` | On | Triggers official microphone button inside DSH window only |

---

## Installation

After installing, restart or reload DeepSeek Harness and open **Settings → Voice suite**.

### Option 1: Ask Your DSH Agent
```text
Please install Td0000000/dsh-voice-suite (v0.6.2) into my current DSH profile
using github:Td0000000/dsh-voice-suite (or dsh-voice-suite-0.6.2.tgz from the Release),
and let me know when application=applied so I can restart DeepSeek Harness.
```

### Option 2: Official `dsh plugin` CLI
```powershell
# Install directly from GitHub
dsh plugin --profile desktop add github:Td0000000/dsh-voice-suite

# Or install the pre-packed tarball locally
dsh plugin --profile desktop add "file:C:/path/to/dsh-voice-suite-0.6.2.tgz"
```

### Option 3: Offline Bundle / GitHub Release (Official DSH Tarball Layout)
Both the repository root and [GitHub Releases v0.6.2](https://github.com/Td0000000/dsh-voice-suite/releases/tag/v0.6.2) provide the verified npm-format tarball [dsh-voice-suite-0.6.2.tgz](dsh-voice-suite-0.6.2.tgz) (top-level `package/` with `package.json`, `cordis.patch.yml`, `locale/*.json`, `docs/DETAIL*.md`, `docs/preview.svg`, `assets/banner.svg`, `icon.svg`, `lib/*.js`, and `client.js`). Install via **Settings → Plugins → Add plugin** or `plugin_manager` (`install_bundle`).

---

## Host Compatibility

| Plugin Version | `engines.dsh` | `@deepseek-ai/cordis` | Verified Target |
| :--- | :--- | :--- | :--- |
| **`0.6.2`** (current) | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` (Cordis `4.3.1-alpha.1`) |
| `0.6.1` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` (Cordis `4.3.1-alpha.1`) |
| `0.6.0` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` (Cordis `4.3.1-alpha.1`) |
| `0.5.0` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` (Cordis `4.3.1-alpha.1`) |
| `0.4.1` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` (Cordis `4.3.1-alpha.1`) |
| `0.4.0` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` |
| `0.3.x` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` |

---

## Data & Cache Paths

- Config file: `$DSH_HOME/voice-suite.json` (atomic writes with live reload).
- Default audio cache: `$DSH_HOME/voice-suite-cache` (customizable in Settings).

---

## Development & Verification

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run pack
```

---

## License

Licensed under the [MIT License](LICENSE). See [CHANGELOG.md](CHANGELOG.md) for release notes.
