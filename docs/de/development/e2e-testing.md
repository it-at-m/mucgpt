---
title: E2E-Tests
description: End-to-End-Tests von MUCGPT mit Playwright gegen den lokalen Compose-Stack, inklusive LLM-Mocking und Debugging.
---

# End-to-End-Tests mit Playwright

Das Verzeichnis `e2e/` im Repository-Stamm enthält eine [Playwright](https://playwright.dev/)-Suite, die MUCGPT als gesamten Stack – Gateway, Keycloak-Anmeldung, Frontend und die Backend-Services – gegen den lokalen Compose-Stack in `stack/` testet (siehe dessen eigene [README](https://github.com/it-at-m/mucgpt/tree/main/stack)).

## Voraussetzungen

Einmalige Einrichtung:

- Node >= 24.
- Ein `keycloak`-Eintrag in Ihrer Hosts-Datei (siehe Stack-README) und zwei Dateien in `stack/`, die Compose voraussetzt: `stack/.env` (eine Kopie von `.env.example` genügt – mehrere Services deklarieren `env_file: ./.env`) und `stack/assistant.config.yaml` (Kopie von oder Symlink auf `assistant.config.yaml.example`). Kein Provider-API-Schlüssel ist erforderlich: Das E2E-Override bindet eine eigene Core-Konfiguration ein, deren Modell-Provider der Mock ist (siehe [LLM-Mocking](#llm-mocking)) mit einem fest eingebauten, nicht geheimen Dummy-Schlüssel, und die echte `stack/core.config.yaml` wird nicht einmal referenziert.

Pro Run:

- Node-Abhängigkeiten und der Playwright-Browser (einmal pro Maschine):

    ```bash
    cd e2e
    npm install
    npx playwright install chromium
    ```

- Ein laufender Stack. Aus dem Verzeichnis `stack/`:

    ```bash
    podman compose -f docker-compose.yml -f ../e2e/stack/docker-compose.e2e.yml \
      up -d --wait --build --force-recreate --renew-anon-volumes \
      --scale pg-admin=0 --scale mcpdoc-server=0
    ```

    Der erste Start baut alle Images und kann mehrere Minuten dauern; `--wait` blockiert, bis alle Health-Checks bestehen (danach typischerweise 1–3 Minuten). Die Suite startet den Stack nicht selbst. Die Flags `--force-recreate --renew-anon-volumes` sorgen dafür, dass jeder Testlauf wegwerfbare, leere Datenbanken erhält (siehe [LLM-Mocking](#llm-mocking)); die echten Datenvolumes des Stacks werden während E2E-Runs nie gemountet, sodass Ihre eigenen Chats und Assistenten unberührt bleiben.

    Dies ist dasselbe Compose-Projekt wie Ihr regulärer Stack (`mucgpt-stack`): Der Befehl ersetzt jeden laufenden regulären Stack durch die E2E-Konfiguration und leere Datenbanken. Beenden Sie vor dem Start Ihre reguläre Arbeit und stellen Sie den regulären Stack anschließend mit dem normalen `podman compose up` wieder her.

## Tests ausführen

Aus `e2e/`:

```bash
npm test             # headless
npm run test:headed  # watch the browser
npm run test:ui      # Playwright UI mode
npm run show-report  # open the HTML report of the last run
```

Die Konfiguration liegt in `e2e/playwright.config.ts` (Basis-URL `http://localhost:8083/`, überschreibbar über `E2E_BASE_URL`). Die Zugangsdaten entsprechen standardmäßig dem Demo-Admin des Stacks und können mit `E2E_USERNAME` / `E2E_PASSWORD` überschrieben werden; die Standardwerte müssen mit `stack/keycloak/migration/04_add-users.yml` synchron bleiben.

## LLM-Mocking

Die Suite läuft gegen dieselbe Override, die auch CI verwendet, und ruft nie ein echtes LLM auf: Die Compose-Override mountet eine E2E-Core-Konfiguration, deren Modell-Provider der `fake-llm`-Service ist (`e2e/stack/mock-llm/`), ein OpenAI-kompatibler Mock innerhalb des Compose-Netzwerks. **Nur dieser ausgehende LLM-Endpunkt wird gemockt** – Frontend, Gateway, Core, Assistant-Service, Datenbanken und der Keycloak-Anmeldeablauf laufen alle echt, und der AG-UI-Stream, den das Frontend darstellt, wird vom echten Core-Agenten erzeugt. Der Fake ist auch außerhalb von Tests nutzbar: `curl http://localhost:9000/admin/scenarios` listet die registrierten Szenarien auf.

Der Python-Code des Mocks wird mit `ty` typgeprüft und mit `pytest` getestet. Führen Sie aus `e2e/stack/mock-llm/` die Befehle `uv sync --all-groups`, `uv run ty check` und `uv run pytest` aus. Die Tests prüfen die Mock-API und verifizieren ihren Chat-Titel-Prompt-Vertrag mit dem Core-Service.

Die Datenbanken sind auf dieselbe Weise wegwerfbar: Die Override mountet anonyme Volumes über die Datenbank-Services, und der Run-Befehl erstellt bei jedem Start alle Container neu (`--force-recreate --renew-anon-volumes`), sodass jeder Run mit leeren Datenbanken und frisch angewendeten Migrationen beginnt – isoliert von den echten Stack-Daten und von vorherigen Testläufen. Nur die Datenbank-Volumes werden so isoliert; der Xberg-Dokument-Cache (`cache-data`) bleibt mit dem regulären Stack geteilt.

Die Tests sprechen nicht direkt mit dem Mock. Die Fixture `llm` (`e2e/tests/fixtures.ts`) kapselt ihn hinter einer kleinen Schnittstelle:

```ts
import { test, expect } from "./fixtures";

test("chat from the start page", async ({ page, llm }) => {
    const shortId = await llm.expectChatTurn("Wie viele Einwohner hat München?", {
        answer: "München hat etwa 1,5 Millionen Einwohner.",
        title: "München Einwohner"
    });
    await page.goto("/");
    await llm.send(page, "Wie viele Einwohner hat München?");
    await expect(page.getByText("München hat etwa 1,5 Millionen Einwohner.")).toBeVisible();
    // Every generated title starts with the turn's short ID, so identifiers
    // distinguish parallel tests and stay assertion-safe across title edits.
    await expect(page.getByRole("button", { name: shortId })).toBeVisible();
});
```

- `expectReply`/`expectChatTurn` registrieren eine Antwort für eine Chat-Runde; `send` versendet eine registrierte Frage (ohne vorherige Registrierung sendet es nichts und wirft einen Fehler); `ask` erledigt beides. Antworten sind über eine zufällige UUID zugeordnet, die die Fixture in die gesendete Nachricht einbettet, sodass sich parallele Tests auch bei identischem Wortlaut nicht gegenseitig beeinflussen können. Tokens liegen in einer Map pro Frage, registrieren Sie daher höchstens eine Chat-Runde pro Frage.
- Generierte Titel beginnen mit der Short-ID der Runde und sind auf höchstens 4 Wörter begrenzt (Short-ID plus die ersten 2 Wörter von `title`), damit sie die Titelvalidierung des Core bestehen; prüfen Sie die zurückgegebene Short-ID, nicht den exakten Titeltext.
- Hintergrund-Modellaufrufe (Assistentenentwürfe) werden anhand der Anfrageform beantwortet und benötigen keine Registrierung. `expectStructured(schemaName, args)` registriert das geparste JSON für schemabenannte Structured-Output-Aufrufe, die sonst auf den Phasen-Standard zurückfallen würden. Diese Registrierungen gelten global für den Mock-Server: Registrieren und verwenden Sie sie innerhalb eines einzelnen Tests, ohne parallele Geschwister, die für dasselbe Schema eine andere Antwort erwarten. Für Compliance verwenden Sie stattdessen `expectCompliance(description, decision)`: Es bettet ein Runden-Token in die zurückgegebene Beschreibung ein und beantwortet jeden Compliance-Aufruf, dessen Prompt dieses Token enthält, mit dem angegebenen Urteil – parallel sicher wie Chat-Runden, und der Test trägt die zurückgegebene Zeichenkette selbst in das UI-Feld ein. `expectChatTurn(question, { answer, title })` registriert die Antwort der Runde und den generierten Chat-Titel atomar unter einem Token; ohne `title` wird die Runde stattdessen mit einer ausdrücklichen Entscheidung „aktuellen Titel behalten“ registriert. Titel werden bei abgeschlossenen Runden 1, 2, 4, 8, … neu generiert – registrieren Sie jede Runde (`title` gesetzt, wo der Test nach Titel navigiert, sonst weggelassen), und der Mock benennt nie einen Chat um, den ein Test nicht registriert hat: Nicht registrierte Regenerierungsanfragen behalten den aktuellen Titel, nicht registrierte Ersttitel-Anfragen schlagen weiterhin den vorgefertigten „Mock-Titel“ vor. Das tiefer liegende Paar `expectReply` + `expectChatTitle` tut dasselbe in zwei Aufrufen; die Mischung mit einem zweiten `expectReply`/`ask` für dieselbe Frage überschreibt das Token und lässt den registrierten Titel verwaist zurück (der Chat fällt still auf den vorgefertigten „Mock-Titel“ zurück).

## Debugging

```bash
npx playwright test tests/smoke.spec.ts --headed
PWDEBUG=1 npm test
```

Die Standardwerte sind auf schnelles Fehlerfeedback ausgelegt: Aktionen und Assertions laufen nach 10 Sekunden ab, während das globale Test-Timeout von 60 Sekunden als Obergrenze bestehen bleibt. Ein Schritt, der legitimerweise länger braucht (etwa das Warten auf eine lang gestreamte Antwort), überschreibt dies pro Aufruf: `await expect(locator).toBeVisible({ timeout: 30_000 })`.

## Authentifizierung

Ein Setup-Test (`tests/auth.setup.ts`) erstellt einen authentifizierten Browserzustand, den alle anderen Tests wiederverwenden; wie er funktioniert, ist im Test selbst dokumentiert.

## Stack beenden

Fahren Sie den E2E-Stack mit denselben Override-Dateien herunter, mit denen er gestartet wurde; Compose verwaltet nur die Services, die seine `-f`-Dateien deklarieren, daher würde ein einfaches `down` aus `stack/` den Container `fake-llm` als Waise weiterlaufen lassen.

```bash
podman compose -f docker-compose.yml -f ../e2e/stack/docker-compose.e2e.yml down   # No `-v`!
```

Dies entfernt die Container und Netzwerke. Die wegwerfbaren Datenbanken sind anonyme Volumes; Reste sind unschädlich. Um sie zu entfernen, sehen Sie sich `podman volume ls` an und löschen Sie einzelne Volumes – führen Sie niemals ein ungefiltertes `volume prune` aus: Es würde auch ungenutzte _benannte_ Volumes entfernen, etwa die Datenbank-Volumes Ihres echten Stacks. Fügen Sie dem `down`-Befehl niemals `-v`/`--volumes` hinzu: Die zusammengeführte Compose-Datei deklariert weiterhin die echten benannten Volumes (`postgres-data`, `checkpoint-postgres-data`), sodass Ihre echten Stack-Daten gelöscht würden. Nach dem Herunterfahren startet das nächste normale `podman compose up` aus einem beliebigen Checkout den regulären Stack wieder.

## Artefakte

Alle erzeugten Artefakte sind per Gitignore ausgeschlossen: `e2e/.auth/` (Browserzustand), `e2e/test-results/` (Traces und Fehlerartefakte) und `e2e/playwright-report/` (HTML-Bericht).
