---
title: Entwicklungsleitfaden
description: Lokale Entwicklung, Tests, Linting, Typprüfung, Release-Images und Lizenzprüfung in MUCGPT.
---

# Entwicklungsleitfaden

## Ausführen

```shell
# Start frontend with API mocking
# inside /mucgpt-frontend
npm run dev
# Start frontend using container stack for API
# inside /mucgpt-frontend
npm run dev-no-mock
# Start stack with local running services
# inside /stack
podman compose -f docker-compose.yml -f docker-compose.dev.yml up
```

## Arbeiten mit UV

### Pakete synchronisieren / aktualisieren

In bestehenden Projekten lassen sich die gesammelten Abhängigkeiten mit einem einzigen Befehl synchronisieren oder aktualisieren.

```bash
# Synchronize packages
uv sync --all-extras

# Update packages
uv lock -U
```

Pre-commit-Hooks installieren

```bash
 uv run pre-commit install
```

### Pakete hinzufügen

Pakete können mit dem folgenden Befehl hinzugefügt werden

````bash
# Add  package
uv add pydantic

### Pakete entfernen

Packages can also be removed.

```bash
# Remove package
uv remove pydantic
````

## Tests ausführen

```bash
uv run pytest
```

Die PDF-Darstellung verwendet WeasyPrint und erfordert die zugehörigen nativen Bibliotheken (einschließlich
Pango und GObject) auf dem Host. Das Container-Image des Core-Service installiert sie;
für die lokale Entwicklung folgen Sie dem [WeasyPrint-Installationsleitfaden](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html#installation).
Tests, die PDFs rendern, werden übersprungen, wenn diese Bibliotheken fehlen; Dispatch-Tests
benötigen sie nicht. Lokale PDF-Exporte benötigen die nativen Bibliotheken weiterhin.

### Echtes PostgreSQL in Tests mit Testcontainers

Die optionalen Lifecycle-Tests des Core-Service (`tests/integration/test_*_postgres.py`) und
die Datenbanktests des Assistant-Dienstes (`tests/database/`, parametrisierte `postgres`-Läufe)
können [Testcontainers](https://testcontainers.com) mit einem temporären `postgres:17.4`-Container
verwenden. Das Verhalten unterscheidet sich:

- Core: Wenn `MUCGPT_LIFECYCLE_POSTGRES_HOST` gesetzt ist (wie in CI), verwenden die Tests diesen
  Server — und zwar auch dann, wenn `MUCGPT_TEST_POSTGRES=off` gesetzt ist. Andernfalls
  verhindert `MUCGPT_TEST_POSTGRES=off` das Starten des Containers, und die betroffenen Tests werden übersprungen.
- Assistant: Das Datenbank-Fixture ignoriert `MUCGPT_LIFECYCLE_POSTGRES_HOST`; es
  startet einen Container, wenn einer verfügbar ist, oder lässt parametrisierte PostgreSQL-Läufe weg,
  wenn Container-Tests deaktiviert sind oder keine Laufzeit erkannt wird. Assistant-Tests dürfen
  den konfigurierten Lifecycle-PostgreSQL-Server nicht verwenden.
- Andernfalls: Ein Container wird automatisch gestartet, wenn eine Container-Laufzeit erreichbar ist.
  Zuerst wird Docker versucht, dann der Podman-API-Socket (rootless vor rootful) —
  Podman ist die bevorzugte lokale Laufzeit; der Socket-Dienst muss aktiviert sein
  (`systemctl --user enable --now podman.socket`). Unter Windows wird die laufende
  Podman-Maschine stattdessen über die `podman`-CLI verwaltet, um den
  unzuverlässigen Docker-SDK-Named-Pipe-Transport zu vermeiden.
- `MUCGPT_TEST_CONTAINER_RUNTIME=docker|podman` erzwingt eine Laufzeit.
- Keine Container-Laufzeit erreichbar: Die betroffenen Tests werden ohne Fehler übersprungen; nichts schlägt fehl.

#### Windows und Podman

Unter Windows starten Sie vor dem Ausführen der Core-Lifecycle-Tests eine Podman-Maschine:

```powershell
podman machine start
podman machine list
```

Die Test-Harness startet und entfernt einen temporären PostgreSQL-Container automatisch über
die Podman-CLI; Lifecycle-Datenbank-Umgebungsvariablen sind nicht
erforderlich. Bei der Fehlerbehebung können Sie den Podman-Pfad erzwingen:

```powershell
$env:MUCGPT_TEST_CONTAINER_RUNTIME = "podman"
uv run pytest tests/integration/test_document_catalog_postgres.py
```

Windows verwendet eine Selector-Ereignisschleife, da der asynchrone Treiber von `psycopg`
mit der standardmäßigen Proactor-Ereignisschleife nicht funktioniert. Ryuk ist für Podman-Named-Pipes
deaktiviert; der pytest-Prozess besitzt den Container und stoppt ihn ausdrücklich beim
normalen Teardown, bei `atexit`, Ctrl+C und in der Kündigungsbehandlung. Wird ein Lauf beendet,
bevor die Bereinigung ausgeführt werden kann, prüfen Sie vor dem Entfernen nur Container mit Testcontainers-Label — entfernen Sie keine unabhängigen Compose-Container.

Für CI oder eine extern verwaltete PostgreSQL-Instanz setzen Sie
`MUCGPT_LIFECYCLE_POSTGRES_HOST`, `MUCGPT_LIFECYCLE_POSTGRES_PORT`,
`MUCGPT_LIFECYCLE_POSTGRES_USER` und `MUCGPT_LIFECYCLE_POSTGRES_PASSWORD`.
Ist der Host gesetzt, wird kein Testcontainers-Container gestartet.

Die PostgreSQL-Lifecycle-Tests des Core-Service verwenden den isolierten Datenbankkontext in
`mucgpt-core-service/tests/postgres.py`; neue Lifecycle-Tests sollten ihn wiederverwenden,
anstatt eigene Container, Datenbanken oder Migrationseinstellungen anzulegen.

Coverage-Gates werden bei vollständigen Testläufen erzwungen (`--cov-fail-under` in den
`addopts` der einzelnen `pyproject.toml`-Dateien der Dienste und `thresholds` in der
`vitest.config.ts` des Frontends; Tellläufe wie `pytest tests/unit` überspringen das Gate). Wenn Sie
Code hinzufügen, erhöhen Sie die Schwelle, statt sie zu senken.

```bash
# Frontend (inside mucgpt-frontend/) — runs tests with coverage and thresholds
npm run test
```

### End-to-End-Tests (Playwright)

Das Verzeichnis `e2e/` im Repository-Stamm enthält eine Playwright-Suite, die
gegen den lokalen Compose-Stack mit einem gemockten LLM-Anbieter (`fake-llm`) läuft, sodass kein
echter Modellendpunkt benötigt wird. Sie startet den Stack nicht selbst — Startbefehl, Voraussetzungen
und der Mechanismus für den Browser-Anmeldezustand sind im
[E2E-Testleitfaden](./e2e-testing.md) beschrieben.

## Langfuse-Trace analysieren

Der Core-Service enthält das Diagnoseskript `app/scripts/analyze_langfuse_trace.py`
zur Untersuchung eines einzelnen Traces. Betreibende finden die vollständige Referenz im
[Leitfaden zur Langfuse-Trace-Analyse](../operations/scripts/agent-ops/langfuse-trace.md);
was Tracing aufzeichnet und wie Sie es aktivieren, beschreibt
[Tracing & Observability](../operations/observability.md).

## Linting

```bash
uv run ruff check
# and fixing
uv run ruff check --fix
```

## Typprüfung

Jeder Python-Dienst wird mit [ty](https://docs.astral.sh/ty/) typgeprüft (Entwicklungsabhängigkeit, fixiert in der `pyproject.toml` des Dienstes). CI und Pre-commit führen `uv run ty check` als separate, erforderliche Prüfungen pro Dienst aus. Die Prüfungen decken Anwendungscode, Tests und Migrationscode ab. Halten Sie den geprüften Code sauber — wenn ein Bibliotheks-Stub lockerer ist als die Laufzeitrealität, grenzen Sie ihn lieber mit einem `cast` ein und nutzen Sie einen gezielten `# ty: ignore[<rule>]`-Kommentar (mit kurzer Erklärung) nur als letztes Mittel.

```bash
uv run ty check
```

## Neue Images bauen

Legen Sie zuerst einen Tag an (entscheiden Sie, welcher benötigt wird)

```bash
 git tag mucgpt-frontend-<version>
 git tag mucgpt-core-<version>
 git tag mucgpt-core-migrations-<version>
 git tag mucgpt-assistant-<version>
 git tag mucgpt-assistant-migrations-<version>
```

Danach nach origin pushen; dadurch wird einer der Release-Workflows ausgelöst

```bash
 git push origin mucgpt-frontend-<version>
 git push origin mucgpt-core-<version>
 git push origin mucgpt-core-migrations-<version>
 git push origin mucgpt-assistant-<version>
 git push origin mucgpt-assistant-migrations-<version>
```

Die verfügbaren Versionen finden Sie unter:

- Frontend: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-frontend>
- Core: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core>
- Core-Migrationen: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core-migrations>
- Assistant: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant>
- Migrationen: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant-migrations>

Jedes Release-Image wird auch in die openCode-Container-Registry gespiegelt (GitLab-Registry von gitlab.opencode.de):

- Frontend: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-frontend`
- Core: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-core`
- Core-Migrationen: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-core-migrations`
- Assistant: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-assistant`
- Migrationen: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-assistant-migrations`

Beide Registries tragen dieselben Tags (`<version>` und `latest`) und dieselben lauffähigen Plattform-Images. Der openCode-Spiegel lässt die nur in GHCR vorhandenen BuildKit-Attestations weg, da seine Registry diese nicht akzeptiert. Schlägt der Push nach openCode fehl, ist das GitHub-Release trotzdem erfolgreich (der Spiegel-Schritt toleriert Fehler); ein erneuter Lauf des Release-Workflows für denselben Tag versucht das Spiegeln erneut.

## Drittanbieterlizenzen

Die Richtlinie liegt in der `pyproject.toml` im Repository-Stamm unter `[tool.licensecheck]`: eine minimale
`allowed`-Liste, akzeptierte `warn`-Lizenzen und paketbezogene `exceptions`
(`license`, `version`, `reason`). Neue Lizenzen müssen vor der Aufnahme geprüft werden.

`.github/workflows/license-check.yaml` führt die Prüfung bei jedem Pull Request aus:
Ausgelieferte Abhängigkeiten schlagen bei nicht genehmigten oder unbekannten Lizenzen fehl, reine
Entwicklungsabhängigkeiten erzeugen nur eine Warnung.

```bash
# Check all targets (or --targets mucgpt-core-service)
uv run python scripts/licenses/check_licenses.py

# Generate the third-party notices (THIRD_PARTY_LICENSES/ per target)
uv run python scripts/licenses/collect_licenses.py
```

Die Images der Python-Dienste erzeugen dieselbe `THIRD_PARTY_LICENSES/`-Struktur zur Build-Zeit
mit `scripts/licenses/image_notices.py` (Core, Assistant und beide
Migrationsimages), das mit dem Collector geteilt wird. Image-Builds verwenden das
Repository-Stammverzeichnis als Kontext, damit die Lizenzwerkzeuge für den
klassischen Podman-Builder verfügbar sind. Ein direkter Build kann mit
`podman build -f mucgpt-core-service/Dockerfile .` ausgeführt werden.
Das Frontend-Image erzeugt die Hinweise seiner gebündelten (Produktions-)npm-Abhängigkeiten
in der Builder-Phase und liefert sie unter
`/usr/share/licenses/mucgpt-frontend/THIRD_PARTY_LICENSES/` aus (nicht über das Web).
Mitgelieferte Frontend-Komponenten unter `public/vendor/*/` werden per Konvention
inventarisiert: Jedes Verzeichnis enthält eine Lizenzdatei und eine `SOURCE.txt` mit
den Metadatenzeilen `Version` / `Source` / `License`.

## Sicherheitshinweis zum Umgang mit MCP-Zugangsdaten {#mcp-credential-handling-security-note}

MCP-Quellzugangsdaten und Authentifizierungs-Overrides werden in der Konfiguration als Secret-Typen modelliert,
um versehentliche Klartext-Offenlegung in der Konfigurationsdarstellung und beim normalen App-Logging zu
reduzieren.

Bei ausgehenden MCP-Aufrufen werden die Zugangsdaten jedoch zur Laufzeit in HTTP-Header materialisiert.
Das bedeutet, dass die Implementierung **keine** Geheimhaltung gegenüber Host-/Laufzeiteinblicken
garantiert (z. B. Prozessspeicher-Inspektion, Crash-Dumps, ausführliches HTTP-Client-Logging,
Reverse-Proxy-/Anfrage-Logging oder Paketmitschnitt an TLS-Terminierungsgrenzen).

Behandeln Sie diesen Mechanismus als **Reduzierung von Log-/Konfigurationslecks**, nicht als vollständige Laufzeitvertraulichkeit.
Halten Sie in der Produktion HTTP-Client-Logs nicht ausführlich, vermeiden Sie das Loggen von Anfrageobjekten und
beschränken Sie den Zugriff auf Host-Ebene-Observability und Diagnose.
