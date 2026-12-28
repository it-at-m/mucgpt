---
title: Modelle im Browser
---

# Modelle im Browser (Transkription)

Einige Modelle laufen direkt im Browser statt auf dem Server. Das gilt derzeit für die Diktierfunktion (Beta): Die Mikrofon-Audiodaten werden lokal verarbeitet und nicht an MUCGPT übertragen. Der erkannte Text wird in die Chat-Eingabe eingefügt und erst dann an den Server gesendet, wenn Sie ihn als Chat-Nachricht abschicken.

Diese Seite beschreibt alle browserseitigen Modelle; eine künftige On-Device-Funktion wird hier neben der Transkription konfiguriert und dokumentiert.

## Transkription aktivieren

Die Transkription ist standardmäßig deaktiviert. Aktivieren Sie sie in `core.config.yaml`:

```yaml
transcription_enabled: true # Default is false
```

Oder über die Umgebungsvariable: `MUCGPT_CORE_TRANSCRIPTION_ENABLED=true`

Legen Sie dann das Modell fest, das allen Nutzerinnen und Nutzern zur Verfügung steht — es gibt **keinen Standardwert und keinen Fallback** (Core und Frontend werden synchron veröffentlicht; ohne Modell-ID bleibt die Funktion deaktiviert):

```yaml
transcription_model: "Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx" # Default: unset — feature stays disabled
```

- Die ID muss einem Eintrag der Modellliste des Frontends entsprechen (`mucgpt-frontend/src/config/transcriptionModels.ts`); unbekannte IDs deaktivieren die Transkription im Frontend (Warnung in der Konsole), statt stillschweigend ein anderes Modell zu verwenden.
- Wird `transcription_enabled` ohne Angabe eines Modells eingeschaltet, protokolliert das Backend eine Warnung und die Funktion bleibt deaktiviert — es gibt keinen Standardwert.

## Verfügbare Modelle

Für jede Installation wird genau ein Modell ausgewählt — das Angebot wächst mit der Zeit. Die Beispielkonfiguration verwendet `Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx` (NVIDIA Parakeet Ultra).

| Modell                          | Sprachen                                                                                | Anforderungen              |
| ------------------------------- | --------------------------------------------------------------------------------------- | -------------------------- |
| Whisper Small                   | Mehrsprachig (inkl. Deutsch)                                                            | Keine (läuft auf CPU/WASM) |
| Whisper Large v3 Turbo          | Mehrsprachig (inkl. Deutsch)                                                            | WebGPU                     |
| Whisper Large v3 Turbo German   | Deutsch                                                                                 | WebGPU                     |
| Distil-Whisper Large v3 German  | Deutsch                                                                                 | Keine (läuft auf CPU/WASM) |
| NVIDIA Canary 180M Flash        | Englisch, Deutsch, Französisch, Spanisch                                                | Keine (läuft auf CPU/WASM) |
| NVIDIA Parakeet TDT 0.6B v3     | 25 Sprachen, automatische Erkennung (inkl. Ukrainisch)                                  | Keine (läuft auf CPU/WASM) |
| NVIDIA Parakeet Ultra           | 25 Sprachen, automatische Erkennung (inkl. Ukrainisch), Zeichensetzung & Großschreibung | Keine (läuft auf CPU/WASM) |
| NVIDIA Parakeet Redux (ternary) | 25 Sprachen, automatische Erkennung (inkl. Ukrainisch)                                  | Keine (läuft auf CPU/WASM) |

## Hinweise für Betreiber

- Alle Transkriptionsmodelle (Whisper, NVIDIA Canary/Parakeet) laufen clientseitig auf WebGPU oder WASM; der Browser lädt sie direkt aus ihrer Modell-Registry (Hugging Face) herunter und speichert sie lokal zwischen — die Bereitstellung muss keine Modelle hosten.
- Die Modellwahl gilt für die gesamte Installation: Nutzerinnen und Nutzer wählen selbst kein Modell aus. Die verfügbaren Modelle, ihre Sprachunterstützung und ihre Hardwareanforderungen werden in der Frontend-Registry verwaltet (`mucgpt-frontend/src/config/transcriptionModels.ts`).
- Einige größere Modelle benötigen WebGPU; ein Modell, das nur mit WebGPU läuft, bleibt auf Hardware ohne WebGPU ausgegraut und erklärt dies in seinem Modellpanel.
- Die Sprache folgt der Oberflächensprache: Eine deutsche Oberfläche transkribiert Deutsch, mit automatischer Spracherkennung, wo das Modell sie unterstützt.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
