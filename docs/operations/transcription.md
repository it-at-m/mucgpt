---
title: On-device models
description: "Configure browser speech-to-text and understand the on-device model line-up."
---

# On-device models (transcription)

Some models run directly in the user's browser instead of on the server. Today this is speech-to-text dictation (beta): microphone audio is processed locally and is not uploaded to MUCGPT. The resulting transcript is placed in the chat input; if the user submits it, the text is sent to the server through the normal chat request.

This page covers all browser-side models; any future on-device feature is configured and documented here alongside transcription.

## Enable transcription

Transcription is disabled by default. Enable it in `core.config.yaml`:

```yaml
transcription_enabled: true # Default is false
```

Or via environment variable: `MUCGPT_CORE_TRANSCRIPTION_ENABLED=true`

Then set the single model every user gets — there is **no default and no fallback** (core and frontend are released in sync; an unset id keeps the feature disabled):

```yaml
transcription_model: "Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx" # Default: unset — feature stays disabled
```

- The id must match an entry of the frontend's model list (`mucgpt-frontend/src/config/transcriptionModels.ts`); unknown ids disable transcription in the frontend (console warning) instead of silently running a different model.
- Turning `transcription_enabled` on without specifying a model logs a warning and leaves the feature disabled — there is no default.

## Available models

Deployments select exactly one model — the line-up grows over time. The example configuration uses `Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx` (NVIDIA Parakeet Ultra).

| Model                           | Languages                                                                         | Requirements            |
| ------------------------------- | --------------------------------------------------------------------------------- | ----------------------- |
| Whisper Small                   | Multilingual (incl. German)                                                       | None (runs on CPU/WASM) |
| Whisper Large v3 Turbo          | Multilingual (incl. German)                                                       | WebGPU                  |
| Whisper Large v3 Turbo German   | German                                                                            | WebGPU                  |
| Distil-Whisper Large v3 German  | German                                                                            | None (runs on CPU/WASM) |
| NVIDIA Canary 180M Flash        | English, German, French, Spanish                                                  | None (runs on CPU/WASM) |
| NVIDIA Parakeet TDT 0.6B v3     | 25 languages, automatic detection (incl. Ukrainian)                               | None (runs on CPU/WASM) |
| NVIDIA Parakeet Ultra           | 25 languages, automatic detection (incl. Ukrainian), punctuation & capitalization | None (runs on CPU/WASM) |
| NVIDIA Parakeet Redux (ternary) | 25 languages, automatic detection (incl. Ukrainian)                               | None (runs on CPU/WASM) |

## Operator notes

- All transcription models (Whisper, NVIDIA Canary/Parakeet) run client-side on WebGPU or WASM; the browser downloads them directly from their model registry (Hugging Face) and caches them locally, so deployment needs no model hosting.
- The model choice is deployment-wide: users do not pick a model. The available models, their language support and their hardware requirements are managed in the frontend registry (`mucgpt-frontend/src/config/transcriptionModels.ts`).
- WebGPU is required for some larger models; a WebGPU-only model stays greyed out on hardware without WebGPU and explains this in its model panel.
- Language follows the interface language: a German UI transcribes German, with automatic language detection where the model supports it.

See also: [Settings overview](./feature-overview.md) lists every operator setting and the page that documents it.
