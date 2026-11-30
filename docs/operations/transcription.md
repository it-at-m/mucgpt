---
title: Transcription
---

# Transcription

Browser-based speech-to-text (beta): users can dictate into the chat input, and
the audio is transcribed entirely inside their browser.

## Transcription Configuration (YAML)

MUCGPT offers browser-based speech-to-text (beta): users can dictate into the chat input, and the audio is transcribed entirely inside their browser. The backend only gates the feature — no audio ever leaves the user's browser; the resulting transcript is placed in the chat input and can be submitted through the normal chat request. It is disabled by default (`transcription_enabled: false`).

To enable it, set the flag in `core.config.yaml`:

```yaml
transcription_enabled: true # Default is false
```

Or via environment variable: `MUCGPT_CORE_TRANSCRIPTION_ENABLED=true`

Then set the single model every user gets — there is **no default and no fallback** (core and frontend are released in sync; an unset id keeps the feature disabled):

```yaml
transcription_model: "Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx" # Default: unset — feature stays disabled
```

The id must match an entry of the frontend's model list (`mucgpt-frontend/src/config/transcriptionModels.ts`); unknown ids disable transcription in the frontend (console warning) instead of silently running a different model. When `TRANSCRIPTION_ENABLED` is turned on without specifying a model, the backend logs a warning and the feature stays disabled — there is no default.

Notes for operators:

- All transcription models (Whisper, NVIDIA Canary/Parakeet) run client-side on WebGPU or WASM; the browser downloads them directly from their model registry (Hugging Face) and caches them locally.
- The model choice is deployment-wide: users do not pick a model. The available models, their language support, and their hardware requirements are managed in the frontend registry (`mucgpt-frontend/src/config/transcriptionModels.ts`).
- WebGPU is required for some larger models; a WebGPU-only model stays greyed out on hardware without WebGPU and explains this in its model panel.
