---
title: Transkription
---

# Transkription

Browserbasierte Spracherkennung (Speech-to-Text, Beta): Nutzer können in die Chateingabe diktieren, und
das Audio wird vollständig in ihrem Browser transkribiert.

## Transkriptionskonfiguration (YAML)

MUCGPT bietet browserbasierte Spracherkennung (Speech-to-Text, Beta): Nutzer können in die Chateingabe diktieren, und das Audio wird vollständig in ihrem Browser transkribiert. Das Backend schaltet lediglich die Funktion frei — kein Audio verlässt jemals den Browser des Nutzers; das entstehende Transkript wird in die Chateingabe eingefügt und kann über die normale Chat-Anfrage abgeschickt werden. Die Funktion ist standardmäßig deaktiviert (`transcription_enabled: false`).

Zum Aktivieren setzen Sie das Flag in `core.config.yaml`:

```yaml
transcription_enabled: true # Default is false
```

Oder über die Umgebungsvariable: `MUCGPT_CORE_TRANSCRIPTION_ENABLED=true`

Legen Sie dann das eine Modell fest, das alle Nutzer erhalten — es gibt **keinen Standardwert und kein Fallback** (Core und Frontend werden synchron veröffentlicht; eine nicht gesetzte ID lässt die Funktion deaktiviert):

```yaml
transcription_model: "Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx" # Default: unset — feature stays disabled
```

Die ID muss einem Eintrag der Modelliste des Frontends entsprechen (`mucgpt-frontend/src/config/transcriptionModels.ts`); unbekannte IDs deaktivieren die Transkription im Frontend (Warnung in der Konsole), statt stillschweigend ein anderes Modell zu verwenden. Wird `TRANSCRIPTION_ENABLED` ohne Angabe eines Modells eingeschaltet, protokolliert das Backend eine Warnung und die Funktion bleibt deaktiviert — es gibt keinen Standardwert.

## Verfügbare Modelle

Bereitstellungen wählen genau ein Modell aus — das Angebot wächst mit der Zeit. Die Modell-ID muss einem Eintrag der Frontend-Registry entsprechen (`mucgpt-frontend/src/config/transcriptionModels.ts`); die Beispielkonfiguration verwendet `Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx` (NVIDIA Parakeet Ultra).

| Modell                          | Sprachen                                                                          | Anforderungen           |
| ------------------------------- | --------------------------------------------------------------------------------- | ----------------------- |
| Whisper Small                   | Multilingual (incl. German)                                                       | None (runs on CPU/WASM) |
| Whisper Large v3 Turbo          | Multilingual (incl. German)                                                       | WebGPU                  |
| Whisper Large v3 Turbo German   | German                                                                            | WebGPU                  |
| Distil-Whisper Large v3 German  | German                                                                            | None (runs on CPU/WASM) |
| NVIDIA Canary 180M Flash        | English, German, French, Spanish                                                  | None (runs on CPU/WASM) |
| NVIDIA Parakeet TDT 0.6B v3     | 25 languages, automatic detection (incl. Ukrainian)                               | None (runs on CPU/WASM) |
| NVIDIA Parakeet Ultra           | 25 languages, automatic detection (incl. Ukrainian), punctuation & capitalization | None (runs on CPU/WASM) |
| NVIDIA Parakeet Redux (ternary) | 25 languages, automatic detection (incl. Ukrainian)                               | None (runs on CPU/WASM) |

Hinweise für Betreiber:

- Alle Transkriptionsmodelle (Whisper, NVIDIA Canary/Parakeet) laufen clientseitig auf WebGPU oder WASM; der Browser lädt sie direkt aus ihrer Modell-Registry (Hugging Face) herunter und speichert sie lokal zwischen.
- Die Modellwahl gilt für die gesamte Bereitstellung: Nutzer wählen kein Modell aus. Die verfügbaren Modelle, ihre Sprachunterstützung und ihre Hardwareanforderungen werden in der Frontend-Registry verwaltet (`mucgpt-frontend/src/config/transcriptionModels.ts`).
- Einige größere Modelle benötigen WebGPU; ein Modell, das nur mit WebGPU läuft, bleibt auf Hardware ohne WebGPU ausgegraut und erklärt dies in seinem Modellpanel.
