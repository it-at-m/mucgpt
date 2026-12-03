# Erste Schritte

> **Nur für lokale Entwicklung und Demo:** Die Docker-Compose-Anleitungen in diesem Leitfaden sind ausschließlich für isolierte lokale Entwicklung und Demonstrationen gedacht. Verwenden Sie dieses Setup nicht unverändert für Produktions- oder Testsysteme; diese erfordern ein separates, nicht öffentliches und angemessen abgesichertes Bereitstellungsverfahren.

- Installieren Sie uv: <https://docs.astral.sh/uv/getting-started/installation/>
    - [UV während der Entwicklung verwenden](../development/workflow.md#working-with-uv)
- Installieren Sie [Node.js 22+](https://nodejs.org/en/download/package-manager)

## ⚙️ Umgebung konfigurieren

Die Konfiguration erfolgt über **YAML-Konfigurationsdateien** (primär) mit optionalen **Overrides über Umgebungsvariablen**.

Jeder Dienst liest eine in den Container gemountete `config.yaml`. Umgebungsvariablen können jede YAML-Einstellung überschreiben, und zwar mit einem dienstspezifischen Präfix und `__` (Doppelt-Unterstrich) als Verschachtelungstrennzeichen.

**YAML-Schlüssel sind kleingeschrieben** (z. B. `models:`, `redis:`, `host:`, `password:`). Namen von Umgebungsvariablen bleiben GROSSGESCHRIEBEN — sie werden unabhängig von Groß-/Kleinschreibung gegen die Einstellungen abgeglichen, sodass bestehende Umgebungsvariablen gültig bleiben.

| Dienst               | YAML-Datei (in `stack/`) | Env-Präfix          |
| -------------------- | ------------------------ | ------------------- |
| core-service         | `core.config.yaml`       | `MUCGPT_CORE_`      |
| assistant-service    | `assistant.config.yaml`  | `MUCGPT_ASSISTANT_` |
| assistant-migrations | `assistant.config.yaml`  | `MUCGPT_ASSISTANT_` |

> **Migrationshinweise (von älteren Versionen):**
>
> - **Stellen Sie Ihre `config.yaml`-Schlüssel auf Kleinschreibung um** (z. B. `models:`, `redis:`, `host:`, `password:`). Die meisten älteren YAML-Schlüssel in GROSSSCHREIBUNG werden ignoriert — ein `SSO:`-Abschnitt auf oberster Ebene sowie `ROLE`/`ADMIN_ROLE` unter `sso` **scheitern jedoch an der Startvalidierung** mit einer aussagekräftigen Fehlermeldung, weil stilles Ignorieren die SSO-Rollenprüfung deaktivieren würde. Andere Fehler führen ebenfalls zu einem lauten Startfehler (fehlende erforderliche Datenbankfelder, leere Modellliste).
> - **Verschieben Sie die Modell-Verbindungseinstellungen in einen `providers`-Abschnitt** und referenzieren Sie ihn von jedem Modell über `provider: <key>` (siehe [Modelle-Konfiguration](./operations/models.md#modellkonfiguration-über-yaml)). Inline `type`/`endpoint`/`api_key`/`api_version` an `models[]`-Einträgen werden beim Start mit einem Verweis auf das neue Schema abgelehnt.
> - **Ersetzen Sie die Umgebungsvariablen `MUCGPT_CORE_LANGFUSE__*` durch die Standardvariablen `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` / `LANGFUSE_HOST`** — die alten Variablen mit Präfix werden stillschweigend ignoriert (siehe [Secrets](./operations/configuration.md#secrets)).
> - **Ersetzen Sie `MUCGPT_ASSISTANT_DATABASE_URL` durch verschachtelte DB-Einstellungen** wie `MUCGPT_ASSISTANT_DB__HOST`, `__NAME`, `__USER` und `__PASSWORD`. Der Override über die vollständige URL wird nicht mehr unterstützt; fehlende verschachtelte Einstellungen scheitern beim Migrationsstart mit einer aussagekräftigen Fehlermeldung.
> - **Entfernen Sie `MIGRATION_SHOW_SQL` aus den Assistant-Migrations-Jobs.** Er wird nicht mehr unterstützt und ignoriert.

## 🚀 Erste Einrichtung

```bash
cd stack
cp .env.example .env
cp core.config.yaml.example core.config.yaml
cp assistant.config.yaml.example assistant.config.yaml
```

## 📚 Betriebsleitfäden

| Leitfaden                                                       | Inhalte                                                                          |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Konfiguration](./operations/configuration.md)                  | Secrets, Konfigurationspriorität, Umgebungsvariablen-Overrides, Datenspeicherung |
| [Modelle](./operations/models.md)                               | Provider und Modelle (YAML oder Umgebungsvariablen), `model_info`-Felder         |
| [Prompts](./operations/prompts.md)                              | Langfuse-Prompt-Konfiguration und lokale Fallback-Prompts                        |
| [Dokumente](./operations/documents.md)                          | Dokumentenparsung, Guardrails für sensible Inhalte, virtuelles Dateisystem       |
| [Klassifizierungsstufen](./operations/classification-levels.md) | Kataloge für Vertraulichkeit und personenbezogene Daten                          |
| [Transkription](./operations/transcription.md)                  | Browserbasiertes Speech-to-Text (Beta)                                           |
| [Canvas-HTML-Whitelist](./operations/canvas-whitelist.md)       | Zulässige rohe HTML-Tags auf dem Canvas                                          |
| [LDAP](./operations/ldap.md)                                    | Abteilungsbaum für die Veröffentlichung von Assistenten                          |
| [SSO](./operations/sso.md)                                      | OpenID-Connect-Rollen und -Claims                                                |
| [MCP](./operations/mcp.md)                                      | MCP-Tool-Quellen und Budgets für Toolaufrufe                                     |
| [Docker-Stack](./operations/docker-stack.md)                    | Lokaler Compose-Stack, vorgebaute Images, Reihenfolge der Datenbankmigrationen   |
| [Fehlerbehebung](./operations/troubleshooting.md)               | Häufige Fehlerfälle                                                              |
