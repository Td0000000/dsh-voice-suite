# dsh-voice-suite

Standalone voice enhancement bundle for DeepSeek Harness (`0.4.x`). Open **Settings > Voice Suite** (directly below Preset Editor).

## Features

1. **Voice Input shortcuts**: in-window keyboard combos (`F1`–`F24`) and mouse side buttons (`XButton1`, `XButton2`, middle click) with toggle or push-to-talk mode.
2. **Minimal universal HTTP JSON TTS**: one endpoint URL + one JSON request body (put `voice`, `language`, `model`, etc. directly in JSON; `{{text}}` is optional and defaults to injecting `input`), with official Read Aloud takeover and inline auditioning.
3. **Background TTS lifecycle & VRAM release**: `on-demand` (auto-start + idle/immediate release), `resident`, or `external` mode, plus manual Start / Release buttons.
4. **Local audio cache management**: caches synthesized WAV files under `~/.dsh/voice-suite-cache` (customizable), skips waking the TTS server on cache hits, and offers one-click **Open folder** / **Clear cache** (only removes `dsh-tts-*.wav` files).
5. **Opt-in tag-based AI auto-speak (OFF by default)**: zero tokens when off; when on, injects a short prompt instructing concise key points, extracts `<tts>...</tts>` or ```` ```tts ```` from completed assistant replies, segments automatically, and plays seamlessly via Web Audio without any tool call.

## Build & Install

```bash
npm run lint
npm test
npm run pack
```

Install the generated `.tgz` tarball via the official DeepSeek Harness plugin CLI (e.g. `dsh plugin --profile desktop add ./dsh-voice-suite-0.4.0.tgz`).

## License

MIT
