---
title: Sprachmodelle
description: "LLM-Provider, Modelleinträge und Metadaten der Modellauswahl konfigurieren."
---

# Sprachmodelle

Verbindungseinstellungen (Typ, Endpoint, Zugangsdaten) liegen in einem `providers`-Abschnitt; jeder Modell-Eintrag verweist über `provider: <key>` auf einen Provider.

## Modellkonfiguration über YAML

Konfigurieren Sie Ihre LLM-Modelle in `core.config.yaml`. Provider-Keys müssen kleingeschrieben sein (die Segmente von Umgebungsvariablen-Namen werden kleingeschrieben, daher würden großgeschriebene Keys stillschweigend ihre Env-Overrides verfehlen). Die Platzhalterwerte in diesem Beispiel sowie lokale Demo-Werte dürfen nicht unverändert in Produktions- oder Testumgebungen verwendet werden:

```yaml
providers:
    my_gateway:
        type: "openai" # "openai" or "azure"
        endpoint: "https://your-litellm-gateway.example.org/"
        api_version: "" # only for azure
        # Provide api_key via MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY instead of storing it here.

models:
    - provider: "my_gateway" # required reference into providers
      id: "<your-llm-name>"
      deployment: "" # only for azure
      model_info:
          auto_enrich_from_model_info_endpoint: true
          max_output_tokens: 16384
          max_input_tokens: 128000
          display_name: "<human-readable name>" # Optional: shown instead of id
          description: "<description>"
          short_description: "<one-line summary>"
          input_cost_per_token: 0.00000009
          output_cost_per_token: 0.00000036
          supports_reasoning: false
          knowledge_cut_off: "2024-07-01"
```

Vollständige Beispiele finden Sie in `mucgpt-core-service/config.yaml.example` und `mucgpt-assistant-service/config.yaml.example`.

> **Hinweis:** `api_key` wird pro Provider im Abschnitt `providers` konfiguriert und kann — anders als der frühere Key pro Modell — über Umgebungsvariablen überschrieben werden; siehe [Secrets](./configuration.md#secrets).

## Modellkonfiguration über Umgebungsvariablen

Alternativ lassen sich Modelle über Umgebungsvariablen konfigurieren. Provider werden als JSON-Objekt gesetzt (`MUCGPT_CORE_PROVIDERS`), Modelle als JSON-Array (`MUCGPT_CORE_MODELS`), dessen Einträge auf einen Provider verweisen statt Endpoint/Zugangsdaten inline zu enthalten:

```env
MUCGPT_CORE_PROVIDERS='{
  "my_gateway": {
    "type": "openai",
    "endpoint": "https://your-litellm-gateway.example.org/",
    "api_key": "<your-sk>"
  }
}'

MUCGPT_CORE_MODELS='[
  {
    "provider": "my_gateway",
    "id": "<your-llm-name>",
    "model_info": {
      "auto_enrich_from_model_info_endpoint": true,
      "max_output_tokens": "<number>",
      "max_input_tokens": "<number>",
      "description": "<description>"
    }
  }
]'
```

**Provider-Felder (`providers.<key>`):**

- `type`: Der Provider-Typ (`openai` oder `azure`).
- `endpoint`: Die API-Endpoint-URL des Providers.
- `api_key`: Der API-Key oder das Secret für die Authentifizierung, konfiguriert pro Provider.
- `api_version`: Azure-API-Version (nur bei `type: "azure"` erforderlich).

**Modell-Felder (`models[]`):**

- `provider`: Erforderlicher Verweis auf einen Key im Abschnitt `providers`.
- `id`: Der Bezeichner Ihres LLM-Modells. Wird in Anfragen und als Referenz verwendet; wird auch an den Provider übermittelt.
- `deployment`: Name des Azure-Deployments (nur bei `type: "azure"` erforderlich).

**`model_info`-Felder:**

- `auto_enrich_from_model_info_endpoint`: Wenn `true` (Standard), werden fehlende Metadaten von `<endpoint>/model/info` abgerufen (so wie es in litellm verfügbar ist). Setzen Sie `false`, um manuelle Werte zu verlangen.
- `max_output_tokens`: Maximale Anzahl an Tokens, die das Modell in einer Antwort generieren kann.
- `max_input_tokens`: Maximale Anzahl an Tokens, die als Eingabe akzeptiert werden.
- `display_name`: Optionaler, gut lesbarer Name, der in der UI angezeigt wird. `id` bleibt der technische Bezeichner, der in Anfragen und gespeicherten Assistenten verwendet wird; ohne `display_name` zeigt die UI `id` an.
- `description`: Eine verständliche Beschreibung des Modells, angezeigt in der Modellauswahl.
- `short_description`: Einzeilige Zusammenfassung, wofür sich das Modell am besten eignet, angezeigt in der Modellauswahl.
- `knowledge_cut_off`: Optionale ISO-Datumsangabe, die den jüngsten Trainingsdaten-Stand des Modells beschreibt.
- `input_cost_per_token` / `output_cost_per_token`: Optionale Preisangaben pro Token.
- `supports_reasoning`: Ob das Modell Reasoning unterstützt. Nur diese Modelle erhalten den angeforderten `reasoning_effort`. Damit der Provider exakt abgebildet wird, akzeptiert `supported_reasoning_efforts` die Werte `none`, `minimal`, `low`, `medium`, `high` und `max` (manche Provider, z. B. die GLM-Modelle von privatemode.ai, bieten eine `max`-Stufe); Anfragen werden auf die nächstgelegene unterstützte Stufe begrenzt.
- `supports_vision`: Ob das Modell Bildeingaben verarbeiten kann. Chat-Anfragen mit Bildanteilen werden für Modelle ohne diese Fähigkeit fail-closed abgelehnt (siehe den [AG-UI-Chat-Vertrag](../development/ag-ui-chat.md)).
- `creativity_{low,medium,high}_temperature`: Bildet abstrakte Kreativitätsstufen auf konkrete `temperature`-Werte ab (0.0 - 1.0 oder höher, je nach Modell). Standardwerte: low=0.0, medium=0.5, high=1.0.

Ersetzen Sie die Platzhalterwerte durch Ihre tatsächliche Modellkonfiguration.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
