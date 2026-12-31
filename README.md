![DSH Voice Suite](assets/banner.svg)

# dsh-voice-suite（语音增强）

> **为 DeepSeek Harness（DSH）官方「语音输入」与「语音朗读」两个插件提供快捷键唤醒、通用本地 HTTP JSON TTS 接管、后台服务按需启停与显存释放、本地音频缓存管理，以及可选的 AI 标签自动朗读**

**简体中文** · [English](README.en.md) · [更新日志](CHANGELOG.md) · [Releases](https://github.com/Td0000000/dsh-voice-suite/releases) · [MIT License](LICENSE)

[![Version](https://img.shields.io/badge/version-v0.6.2-2563eb.svg)](https://github.com/Td0000000/dsh-voice-suite/releases/tag/v0.6.2)
[![DSH Support](https://img.shields.io/badge/DSH-0.4.0--alpha.1%2B-0f766e.svg)](#宿主版本兼容)
[![License: MIT](https://img.shields.io/badge/license-MIT-4f7cff.svg)](LICENSE)
[![DSH Web Plugin](https://img.shields.io/badge/DSH-Official%20Standard%20Plugin-8a5cff.svg)](#安装方式)

`dsh-voice-suite` 是面向 DeepSeek Harness（DSH）的社区维护插件，严格按照 DSH 官方插件规范（`dsh.manifestVersion: 1`、`cordis.patch.yml`、`locale/*.json`、`docs/DETAIL*.md`、`icon.svg` 与标准 npm `package/` 打包布局）构建，并非 DeepSeek AI 官方产品。

安装后入口位于 **设置 → 语音增强**。

---

## 依赖并基于两个官方插件（必读）

本插件本身不包含语音识别或语音合成模型权重，而是 **显式依赖 DSH 官方提供的两个语音插件，并作为它们的增强与拓展套件** 工作：

| 依赖的官方插件（Bundle） | 官方包含的组件 | 本插件拓展了什么 |
| :--- | :--- | :--- |
| **语音输入（语音转文字）**<br>`@deepseek-ai/dsh-experimental-voice-input-bundle` | `语音识别`（`dsh-experimental-speech-to-text`）、`SenseVoice 本地识别`（`dsh-experimental-speech-to-text-sensevoice`）、`录音输入`（`dsh-experimental-client-ui-voice-input`）、`语音转写接口`（`dsh-experimental-api-speech-to-text`） | 绑定窗口内 **键盘 / 鼠标侧键快捷键**（点按切换或按住说话，阻止侧键前进/后退）；在设置页集中管理默认识别服务、识别语言以及最大录音时长/体积上限。 |
| **语音朗读（文字转语音）**<br>`@deepseek-ai/dsh-read-aloud-bundle` | `语音合成`（`dsh-text-to-speech`）、`朗读服务`（`dsh-read-aloud`）、`朗读按钮`（`dsh-client-ui-read-aloud`）、`DeepSeek 云端合成`（`dsh-text-to-speech-deepseek`） | 向官方 `textToSpeech` 注册 **通用 HTTP JSON 本地 TTS Provider** 并一键接管官方朗读后端；提供 **按需启动与空闲释放显存/内存**、**本地 WAV 音频缓存** 与可选的 **AI 标签自动朗读**。 |

> [!IMPORTANT]
> **使用本地文字转语音（TTS）时，请务必关闭官方的云端合成开关！**
>
> 请前往 **设置 → 插件**，在官方「语音朗读」分组下找到并 **关闭「DeepSeek 云端合成」**（插件 ID：`text-to-speech-deepseek`，包名：`@deepseek-ai/dsh-text-to-speech-deepseek`）。
> 关闭该勾选项后，官方朗读不会再走 DeepSeek 云端 `/v1/tools/tts` 接口，确保全部合成请求仅发送至你配置的本地 TTS 服务，避免误消耗云端额度或按字符计费。

> [!NOTE]
> 使用本地 TTS 前，请先在本地准备好任意兼容 HTTP POST JSON 的 TTS 服务（例如 OpenAI `/v1/audio/speech` 格式服务，或任意自定义开源 TTS 封装的 HTTP 接口）。如需使用官方语音转文字或朗读按钮，请确保对应的两个官方插件已启用。

---

## 核心功能

### 1. 语音输入快捷键控制（语音转文字）
- **键盘与鼠标侧键支持**：支持组合键、`F1`–`F24`、鼠标中键、鼠标后退侧键（`XButton1`）与前进侧键（`XButton2`）。
- **简洁录制器**：点击录制即生效，仅保留「**清除**」按钮，无多余预设示例干扰。
- **双触发模式**：支持 **点按切换**（开始 / 停止并识别）和 **按住说话**（可配置最短按住时长）。
- **实用开关**：支持输入框聚焦时生效、阻止鼠标侧键触发页面前进/后退、转写插入后自动聚焦输入框、操作状态轻提示。

### 2. 语音转文字扩展管理与自定义 STT 接口
- 直接读取并联动官方 `speechToText` 服务状态，一键切换默认识别服务（官方 SenseVoice / DeepSeek 云端 / 自定义本地 STT）与识别语言（`auto`、`zh`、`en`、`yue`、`ja`、`ko` 等）。
- **新增自定义 STT 接口（本地 / 兼容 OpenAI）**：只需填写 **请求链接（POST）** 和 **请求参数 JSON**，一键「启用自定义 STT」或「恢复官方默认」：
  - 默认按 OpenAI / Whisper.cpp `multipart/form-data` 上传 WAV 录音（`{{language}}` 在 `auto` 时自动省略以便服务端自动识别语言）。
  - 若参数 JSON 中包含 `{{audio_base64}}`，自动切换为 JSON POST 模式；高级参数支持自定义显示名称、请求头 JSON、表单字段名、返回文本提取路径（如 `data.text`）及超时时间。
- 通过 `configEditor` 快捷修改官方 `api-speech-to-text` / `speech-to-text-sensevoice` 的 **最大录音时长（秒）** 和 **最大音频体积（MiB）**。

### 3. 通用本地 TTS 接口与官方朗读接管
- **极简配置**：仅需填写一个 **请求链接（POST）** 和一段 **JSON 请求参数**。
  - **音色、语种、模型、语速等参数全部直接写在 JSON 中**，原样发送给本地 TTS 接口由服务端自行识别，不再依赖插件内置音色下拉框。
  - 支持 `{{text}}` 占位符（安全进行 JSON 转义）；省略 `{{text}}` 时会自动将朗读文本写入 `input` 字段（兼容 OpenAI `/v1/audio/speech` 写法）。
- **多音频格式与重采样**：支持 `auto`（自动识别魔数）、`wav`、`pcm`、`mp3`、`ogg`、`flac`；单声道 s16le 且采样率一致的 WAV 零拷贝直出，其他格式或不同采样率自动通过 `ffmpeg` 流式转码为官方朗读要求的 `pcm-s16le` 单声道流。
- **一键接管与试听**：支持一键「接管官方朗读」/「恢复官方云端」，并在设置页内直接输入文本试听；高级参数中可调整请求头 JSON、超时时间与官方 `read-aloud` 分段/预取秒数。

### 4. 后台服务生命周期与显存/内存释放
- **用完自动释放（`on-demand`，推荐）**：有朗读请求时自动执行启动命令并轮询健康检查，播放结束后按设定的空闲秒数自动回收进程（设为 `0` 表示播完即释放）。
- **常驻后台（`resident`）**：按需启动后保持常驻，适合频繁朗读场景。
- **外部手动管理（`external`）**：由你自行启停外部 TTS 服务，插件仅发起 HTTP 请求。
- 提供手动 **启动服务** / **立即释放** 按钮；Windows 下使用 `taskkill /PID <pid> /T /F` 完整结束子进程树（仅当显式填写了「停止进程名」时才会按进程名强杀）。

### 5. 本地音频缓存管理
- 默认缓存目录：`~/.dsh/voice-suite-cache`（Windows 下通常为 `%USERPROFILE%\.dsh\voice-suite-cache`）。
- 支持在设置页自定义缓存目录（留空则使用默认目录），实时显示当前目录路径、文件数与总占用空间。
- 相同接口、请求参数、采样率与文本再次朗读时 **直接复用本地缓存，不唤醒后台 TTS 服务**。
- 提供 **打开目录** 和 **清理缓存** 按钮；清理操作 **仅删除本插件生成的 `dsh-tts-*.wav` 文件**，不会误删目录中的其他个人文件。

### 6. AI 标签自动朗读（严格按预设隔离，绝不暴露全局或子 Agent）
- **零全局暴露**：即使在「设置 → 语音增强」中开启了 AI 标签自动朗读开关，本插件也 **不会向全局系统提示词注入任何内容，也不会监听全局消息事件**。
- **仅对勾选的预设主对话生效**：插件常驻登记在开放注册表 `Symbol.for("dsh.presetPlugins")` 的 **「AI 工具 → 非官方插件」** 中，**无需额外的全局启用开关**；在哪个预设里勾选，哪个预设的主对话就会注入 `<tts>` 播报提示词并抓取结尾标签切片播报。
- **子 Agent 严格隔离**：即使某个主预设勾选了该插件，由它拉起的子 Agent（`origin === "subagent"` 或存在 `parentSession`）也 **不会收到 `<tts>` 提示词，其输出也不会触发朗读**；标为仅子 Agent 的预设同样自动跳过。
- **无需工具调用 & 手动挂载支持**：也可直接在任意自定义 DSH 预设的 `plugins` 列表中手动引入 `dsh-voice-suite/autospeak-plugin`（传入 `config: { presetId: "<你的预设ID>" }`）。
- **精简提示词与折叠重播**：内置提示词要求 AI 不要长篇大论，仅用 1～3 句自然口语概括核心结论或重点；聊天中的 ```` ```tts ```` 代码块可折叠为重播按钮，播放时右下角浮窗支持一键「停止」与「释放」。

---

## 开关与资源开销说明

| 功能 / 开关 | 所属插件 | 默认状态 | 额外网络请求 / Token 开销 |
| :--- | :--- | :--- | :--- |
| **DeepSeek 云端合成**（`text-to-speech-deepseek`） | 官方「语音朗读」 | 官方默认开启 | **使用本地 TTS 时请手动关闭**，避免云端请求与按字符计费 |
| **本地 TTS 接管** | 本插件（联动官方 `text-to-speech`） | 开启 | 仅请求你填写的本地 HTTP 地址；缓存命中时不发起请求 |
| **AI 标签自动朗读** | 本插件（`dsh-voice-suite/autospeak-plugin`） | **按预设勾选生效** | **无需全局开关，永不全局注入**；仅在预设的「非官方插件」中勾选后才对该预设主对话生效，子 Agent 零开销 |
| **语音输入快捷键** | 本插件（联动官方 `voice-input`） | 开启 | 仅在当前 DSH 窗口触发官方麦克风录音按钮，无额外上传 |

---

## 安装方式

支持 **DSH Agent 安装**、**官方 `dsh plugin` CLI 安装** 与 **离线 `.tgz` / GitHub Release 安装**。安装完成后重启或刷新 DeepSeek Harness，前往 **设置 → 语音增强** 即可配置。

### 方式一：让 DSH Agent 帮我安装

把下面这段话直接发给 DeepSeek Harness 里的 Agent：

```text
请帮我把 Td0000000/dsh-voice-suite（v0.6.2）安装到当前 DSH profile：
可使用 github:Td0000000/dsh-voice-suite 或下载 Release 中的 dsh-voice-suite-0.6.2.tgz 进行本地安装，
看到 application=applied 后告诉我重启 DeepSeek Harness。
```

### 方式二：使用官方 `dsh plugin` CLI 安装

根据你使用的 profile（桌面端通常为 `desktop`），在终端执行：

```powershell
# 从 GitHub 仓库直接安装
dsh plugin --profile desktop add github:Td0000000/dsh-voice-suite

# 或安装下载好的离线安装包
dsh plugin --profile desktop add "file:C:/路径/dsh-voice-suite-0.6.2.tgz"
```

### 方式三：离线包 / GitHub Release 安装（DSH 标准 npm 包格式）

仓库根目录与 [GitHub Releases v0.6.2](https://github.com/Td0000000/dsh-voice-suite/releases/tag/v0.6.2) 均提供结构自检通过的标准 npm 包 [dsh-voice-suite-0.6.2.tgz](dsh-voice-suite-0.6.2.tgz)（顶层为 `package/`，含完整 `package.json`、`cordis.patch.yml`、`locale/*.json`、`docs/DETAIL*.md`、`docs/preview.svg`、`assets/banner.svg`、`icon.svg`、`lib/*.js` 与 `client.js`），可通过 **设置 → 插件 → 添加插件** 或 DSH `plugin_manager`（`install_bundle`）直接安装。

---

## 快速配置示例

在 **设置 → 语音增强 → 本地 TTS** 中，填写任意 OpenAI 兼容或自定义 HTTP 接口即可，例如：

```text
请求链接：http://127.0.0.1:8080/v1/audio/speech
```

```json
{
  "model": "your-local-tts-model",
  "input": "{{text}}",
  "voice": "your-voice-id",
  "response_format": "wav"
}
```

配置完成后点击「**接管官方朗读**」并点击「**试听**」验证；最后别忘了在 **设置 → 插件** 中关闭官方的 **「DeepSeek 云端合成」**（`text-to-speech-deepseek`）开关。

---

## 宿主版本兼容

| 插件版本 | DSH `engines.dsh` 范围 | `@deepseek-ai/cordis` | 已验证版本 |
| :--- | :--- | :--- | :--- |
| **`0.6.2`**（当前） | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1`（Cordis `4.3.1-alpha.1`） |
| `0.6.1` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1`（Cordis `4.3.1-alpha.1`） |
| `0.6.0` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1`（Cordis `4.3.1-alpha.1`） |
| `0.5.0` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1`（Cordis `4.3.1-alpha.1`） |
| `0.4.1` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1`（Cordis `4.3.1-alpha.1`） |
| `0.4.0` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` |
| `0.3.x` | `^0.4.0-alpha.1` | `^4.1.0 \|\| ^4.2.0-alpha.3 \|\| ^4.3.0-alpha.1` | DSH `0.4.1-alpha.1` |

---

## 数据与缓存位置

- 配置文件：`$DSH_HOME/voice-suite.json`（Windows 下通常为 `%USERPROFILE%\.dsh\voice-suite.json`），支持原子写入与磁盘变更自动热重载。
- 默认音频缓存目录：`$DSH_HOME/voice-suite-cache`（Windows 下通常为 `%USERPROFILE%\.dsh\voice-suite-cache`），可在设置页自定义并随时一键打开或安全清理。

---

## 开发与自检

```powershell
# 语法检查（覆盖 lib/*.js、client.js、tools/pack.mjs）
npm.cmd run lint

# 运行全部单元测试与集成测试
npm.cmd test

# 打出符合 DSH 官方标准（顶层 package/）的 .tgz 安装包并执行结构自检
npm.cmd run pack
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源；完整变更记录请参阅 [CHANGELOG.md](CHANGELOG.md)。
