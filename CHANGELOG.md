# Changelog

All notable changes to `dsh-voice-suite` are documented in this file.

## [0.6.2] - 2027-01-01

### Changed
- Removed the redundant global `autoSpeak.enabled` toggle. Because AI tag auto-speak is packaged as a standalone preset-scoped plugin (`dsh-voice-suite/autospeak-plugin`), it is now always listed under **「非官方插件」** and checking it inside a preset immediately activates tag prompt injection and playback for that preset's main conversation (still strictly isolated from global presets and subagents).

## [0.6.1] - 2026-12-31

### Added
- Optional background server lifecycle (`on-demand` auto-start & idle release / `resident` / `external`) for custom HTTP STT providers, reusing `createServerLifecycle()` from `lib/tts-lifecycle.js`, with `/dsh-voice-suite/stt/server/start` and `/dsh-voice-suite/stt/server/stop` routes and compact controls inside STT advanced settings.

## [0.6.0] - 2026-12-31

### Added
- **Custom HTTP STT backend (`lib/stt-engines.js`)**: register your own local or OpenAI-compatible Speech-to-Text endpoint directly with DSH's official `ctx.speechToText`, with one-click switching between custom STT and official default providers.
  - Supports OpenAI / Whisper.cpp `multipart/form-data` WAV uploads by default, and automatic JSON POST when `{{audio_base64}}` is present in the JSON request body.
  - Adds minimalist **POST URL + JSON request body** UI and collapsed advanced fields (display name, headers JSON, file field, JSON text path, timeout).

### Changed
- **AI tag auto-speak defaults to enabled in registry mode**: `defaultConfig().tts.autoSpeak.enabled` is now `true`, so it is immediately listed under **「非官方插件」** — while still taking effect **only inside presets that explicitly select it** (zero global or subagent exposure).

## [0.5.0] - 2026-12-31

### Changed (Breaking Isolation Improvement)
- **Strict preset-only isolation for AI tag auto-speak**: removed global `systemPrompt.section()` injection and global `session/event` listening from `lib/tag-autospeak.js`. Even when enabled in Settings, tag auto-speak is **never exposed globally** and **never affects subagents** (even subagents inheriting the same preset).
- Added standalone preset-scoped plugin entry `dsh-voice-suite/autospeak-plugin` (`lib/autospeak-plugin.js`) and shared in-process hub (`lib/autospeak-hub.js`).
- When enabled, registers `dsh-voice-suite-autospeak` in the open `Symbol.for("dsh.presetPlugins")` registry so preset editors list it under **「非官方插件」** for per-preset opt-in.
- Updated Settings UI to show preset-isolation status and live mounted preset IDs.
- Clarified in README and package/locale descriptions that `dsh-voice-suite` explicitly depends on and extends DSH's two official voice bundles (`@deepseek-ai/dsh-experimental-voice-input-bundle` and `@deepseek-ai/dsh-read-aloud-bundle`).

## [0.4.1] - 2026-12-31

### Changed
- Rewrote `README.md`, `README.en.md`, and `locale/*.json` descriptions to follow official DSH plugin publishing standards and removed non-generic ordering wording.
- Added detailed documentation explaining how this plugin builds on DSH's two official bundles (`@deepseek-ai/dsh-experimental-voice-input-bundle` and `@deepseek-ai/dsh-read-aloud-bundle`) and highlighting that users should disable the official **DeepSeek 云端合成** (`text-to-speech-deepseek` / `@deepseek-ai/dsh-text-to-speech-deepseek`) toggle when using local TTS.
- Added `assets/banner.svg` for the GitHub repository page, `docs/DETAIL.md`, `docs/DETAIL.zh.md`, and self-contained text-free `docs/preview.svg` for DSH Plugin Manager details.
- Completed `package.json` publishing metadata (`author`, `repository`, `homepage`, `bugs`, `files`) and updated `tools/pack.mjs` verification checks.

## [0.4.0] - 2026-12-31

### Added
- Local audio cache module (`lib/audio-cache.js`) with default directory `~/.dsh/voice-suite-cache`, customizable folder path, cache-hit reuse (skipping TTS server wake), one-click **Open folder**, and safe **Clear cache** (only removes `dsh-tts-*.wav`).

### Changed
- Removed the manual voice dropdown and voice-list input from Settings UI; voices, languages, and models are now passed directly inside the JSON request body.
- Simplified the shortcut recorder by removing preset example buttons and keeping only the **Clear** button.
- Cleaned built-in default configuration to remove machine-specific paths.

## [0.3.1] - 2026-12-30

### Changed
- Refined the default tag-based auto-speak prompt so AI outputs 1–3 concise spoken sentences focusing on key points instead of repeating the full response.

## [0.3.0] - 2026-12-30

### Added
- Replaced AI tool-call TTS (`local_tts`) with opt-in tag-based auto-speak (`<tts>...</tts>` / ```` ```tts ````), disabled by default with zero prompt token overhead.
- Added background TTS server lifecycle management (`on-demand` auto-start & idle/immediate VRAM release, `resident`, `external`) with manual Start/Release buttons.

### Changed
- Simplified TTS configuration UI to a single endpoint URL plus a universal JSON request body supporting OpenAI-compatible and arbitrary local HTTP TTS servers.

## [0.2.0] - 2026-12-30

### Added
- Universal HTTP JSON TTS bridge registering with official `ctx.textToSpeech`, official Read Aloud takeover, inline auditioning, and `ffmpeg` fallback resampling.
- Automatic disk reload (`fs.watch` + reload on `GET /dsh-voice-suite/state`).

## [0.1.0] - 2026-12-30

### Added
- Initial release with in-window Voice Input keyboard/mouse side-button shortcuts and official Speech-to-Text settings extension (`Settings > Voice suite`).
