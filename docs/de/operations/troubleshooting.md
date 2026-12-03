---
title: Fehlerbehebung
---

# Fehlerbehebung

- **Chat-Anfragen schlagen mit `Prompt configuration missing` fehl:** Prompts werden aus Langfuse geladen, wenn sie konfiguriert sind; andernfalls verwendet der Core-Dienst die im Repository enthaltenen Fallback-Dateien in `mucgpt-core-service/app/agent/prompt_pool/` (siehe [Prompt-Konfiguration](./prompts.md#prompt-konfiguration)). Ein fehlender Prompt bedeutet, dass die Datei entfernt oder umbenannt wurde: Stellen Sie sie wieder her oder konfigurieren Sie einen Langfuse-Prompt für diesen Namen und erstellen Sie dann das Core-Service-Image neu.
