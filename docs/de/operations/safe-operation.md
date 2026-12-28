---
title: Sicher betreiben
description: Eine Checkliste und Lebenszyklus-Anleitung für den sicheren Betrieb von MUCGPT mit Konfiguration, Sicherungen, Aktualisierungen und Monitoring.
---

# Sicher betreiben

Diese Seite ist die Checkliste für Betreibende, um MUCGPT verantwortungsvoll zu
betreiben. Sie verlinkt die konkreten Einstellungen und Verfahren auf die
Seiten, die sie dokumentieren, und beschreibt den Lebenszyklus von der ersten
Bereitstellung über Aktualisierungen bis zur Störungsbehebung.

## Vor dem Produktivstart

### Identität und Zugriff

- Binden Sie Ihren Identity Provider an und legen Sie die Administratorenrolle
  fest. Admin-Endpunkte (einschließlich der Warteschlange für die rechtliche
  Prüfung) setzen sie voraus. Siehe [SSO & Rollen](./sso.md).
- Begrenzen Sie, wer die Administratorenrolle erhält, und prüfen Sie sie
  regelmäßig.
- Wenn Sie abteilungsbezogenes Teilen nutzen, binden Sie LDAP an und
  bestätigen Sie, dass der Organisationsbaum wie erwartet aufgelöst wird. Siehe
  [LDAP-Organisationsbaum](./ldap.md).

### Netzwerk und Exposition

- Veröffentlichen Sie nur das API-Gateway und das Frontend. Halten Sie
  Core-Service, Assistant-Dienst, PostgreSQL, Redis/Valkey und optionale
  Parser-Dienste im internen Netz.
- Beenden Sie TLS an Ihrem Ingress oder Gateway und erzwingen Sie es für
  Nutzende.
- Setzen Sie das lokale Docker-Compose-Setup niemals als Produktions- oder
  Testbereitstellung ein und verwenden Sie dessen Demo-Zugangsdaten nicht
  weiter. Siehe [Bereitstellung](./docker-stack.md).

### Secrets und Konfiguration

- Stellen Sie Datenbankpasswörter, Provider-API-Schlüssel und andere Secrets
  über Umgebungsvariablen bereit, nicht in `config.yaml`. Siehe
  [Konfigurationsgrundlagen](./configuration.md).
- Verwenden Sie die Standardvariablen `LANGFUSE_PUBLIC_KEY`,
  `LANGFUSE_SECRET_KEY` und `LANGFUSE_HOST`. Die alten Variablen
  `MUCGPT_CORE_LANGFUSE__*` werden still ignoriert.
- Wissen Sie, welche Einstellungen einen Neustart des Dienstes erfordern, und
  halten Sie Ihre Konfiguration ohne Secrets in der Versionsverwaltung. Prüfen
  Sie eine Konfiguration in einem Testsystem, bevor Sie sie ausrollen.

### Datenschutz und Governance

- Konfigurieren Sie die Schutzstufen, die für Ihre Organisation gelten, und
  prüfen Sie [Datenschutzstufen](./data-protection-policies.md) sowie
  [Privacy by Design](../product/privacy-by-design.md).
- Entscheiden Sie, ob Langfuse-Tracing zulässig ist. Tracing sendet echte
  Anfrageinhalte an den konfigurierten Langfuse-Host; richten Sie es nur auf
  einen freigegebenen Host und legen Sie die Aufbewahrung fest, bevor Sie es
  aktivieren. Siehe [Tracing & Observability](./observability.md).
- Konfigurieren Sie [Guardrails](./guardrails.md), Dokument-Parsing und die
  Prüfung durch die besitzende Person, erlaubte HTML-Tags der Canvas und
  vertrauenswürdige Domains für Links und Bilder. Siehe
  [Dokumente](./documents.md), [Canvas](./canvas-whitelist.md) und
  [Links & Bilder](./link-domain-allowlist.md).
- Prüfen Sie bei MCP-Servern, welche Werkzeuge verfügbar sind, setzen Sie
  Tool-Budgets pro Anfrage und verstehen Sie den Freigabeablauf. Siehe
  [MCP & Tool-Budgets](./mcp.md).
- Aktivieren Sie die EU-AI-Act-Compliance-Prüfung und die rechtliche Prüfung,
  wenn Ihr Governance-Prozess dies erfordert, und stellen Sie sicher, dass
  Prüfende die Warteschlange bearbeiten können. Siehe
  [KI-Governance & Compliance](./ai-governance.md).

### Sicherungen und Wiederherstellung

- Sichern Sie beide PostgreSQL-Datenbanken: Sie sind die Quelle der Wahrheit
  für Konversationen, Canvas-Dokumente, den Dokumentenkatalog, Assistenten und
  Abonnements. Siehe [Dienste & Speicher](./services.md).
- Redis/Valkey enthält zeitlich begrenzte Caches und muss nicht gesichert
  werden; Core- und Assistant-Dienst müssen jedoch dieselbe Instanz nutzen,
  damit die Compliance-Verifikation funktioniert.
- Testen Sie eine Wiederherstellung in einer Nicht-Produktivumgebung, bevor Sie
  sich auf ein Sicherungsverfahren verlassen.
- Halten Sie Ihre Migrationsimage-Versionen und Deployment-Manifeste
  verfügbar, damit Sie eine Veröffentlichung reproduzieren können.

## Aktualisierung und Migrationslebenszyklus

MUCGPT-Veröffentlichungen sind je Komponente unabhängig versioniert. Befolgen
Sie bei jeder Veröffentlichung die Reihenfolge der Datenbankmigrationen:

1. Stoppen Sie bei einer Core-Veröffentlichung die Annahme neuer
   Generierungsanfragen und stoppen Sie alle alten schreibenden Instanzen oder
   lassen Sie diese vollständig auslaufen, bevor Sie den Migrationsjob starten.
   Führen Sie die Core-Migration nicht aus, solange alte schreibende Instanzen
   aktiv sind.
2. Führen Sie das passende Migrationsimage als Deployment-Job aus und warten
   Sie auf den erfolgreichen Abschluss, **bevor** Sie das neue Service-Image
   ausrollen.
3. Rollen Sie das Service-Image aus und prüfen Sie Health-Checks und zentrale
   Abläufe.

Der Core-Service erstellt oder aktualisiert sein Datenbankschema nicht beim
Start. Ein zuerst ausgerolltes Core-Image oder ein veraltetes Migrationsimage
verursacht Laufzeit-Datenbankfehler. Die vollständige Anleitung steht unter
[Bereitstellung](./docker-stack.md#reihenfolge-der-datenbankmigrationen).

Der Migrationsrunner unterstützt `MIGRATION_CHECK_ONLY`, um ohne Änderungen die
aktuelle Revision zu melden, sowie `MIGRATION_LOCK_TIMEOUT` (0 wartet
unbegrenzt), um überlappende Jobs zu koordinieren. Legen Sie vor dem Ausführen
von Migrationen eine frische Datenbanksicherung an.

## Kapazität und Grenzen

- Dimensionieren Sie Datenbankverbindungen für alle Dienste, die denselben
  PostgreSQL-Server nutzen. Der Core-Service hält zwei psycopg-Pools sowie zwei
  SQLAlchemy-Engines, der Assistant-Dienst einen Pool; alle Pool- und
  Engine-Größen sind pro Komponente konfigurierbar und die Vorgabewerte bleiben
  klein. Halten Sie die Summe unter PostgreSQLs `max_connections`. Kann ein
  Dienst rechtzeitig keine Verbindung erhalten, antwortet er mit `429` und
  einem `Retry-After`-Header statt zu hängen (Gateways der RefArch-Familie
  schreiben 5xx-Antworten des Backends um, daher muss das Auslastungssignal
  ein 4xx-Status sein); Dokumentvorgänge, die ihre konfigurierte Frist
  überschreiten, werden ebenso gemeldet. Das Frontend wiederholt
  Assistentenlisten und den Dokumentenbibliothek-Abruf transparent und zeigt
  andernfalls eine Meldung an, es kurz erneut zu versuchen. Siehe
  [Dokumente](./documents.md) und
  [Dienste & Speicher](./services.md).
- Jede Nutzerin und jeder Nutzer hat zehn Plätze in der Dokumentenbibliothek.
  Zeilen im Status `processing` oder `deleting` behalten ihren Platz, bis die
  Bereinigung gelingt; der Recovery-Sweeper holt verwaiste Zeilen zurück. Siehe
  [Dokumente](./documents.md).
- Wählen Sie Ingestion-, Bereinigungs- und Proxy-Timeouts zusammen: Halten Sie
  Ingress-Timeouts deutlich über `documents.ingestion_timeout` plus
  `documents.cleanup_timeout`. Siehe
  [Dokumente](./documents.md#fristen-fur-dokumentoperationen).
- Canvas-Inhalt und Editor-Eingabe sind durch konfigurierte Zeichengrenzen
  begrenzt. Siehe [Canvas](./canvas-whitelist.md#inhaltsgrenzen).
- Die Compliance-Verifikation setzt auf einen gemeinsamen Redis-Cache mit TTL.
  Läuft ein zwischengespeichertes Ergebnis ab oder wird es verdrängt, führen
  Sie die Compliance-Prüfung vor dem Speichern erneut aus.

## Monitoring und Störungsbehebung

- Verwenden Sie die Health-Routen für Liveness- und Readiness-Probes. Sie
  bestätigen, dass der Prozess Anfragen bedient, prüfen aber weder Datenbank
  noch Cache oder Modell-Provider. Ergänzen Sie eigene Prüfungen für kritische
  Abhängigkeiten. Siehe [Tracing & Observability](./observability.md#health-checks).
- Sammeln Sie Dienstprotokolle und, falls aktiviert, Langfuse-Traces. Wenn eine
  Antwort mitten im Stream abbricht oder ein Lauf falsch wirkt, analysieren Sie
  den Trace mit dem
  [Skript zur Langfuse-Trace-Analyse](./scripts/agent-ops/langfuse-trace.md).
- Nutzen Sie [Fehlerbehebung](./troubleshooting.md) als symptomorientierten
  Einstieg.
- Lesen Sie [Hilfsskripte](./scripts/index.md), bevor Sie Diagnosen gegen eine
  Produktivbereitstellung ausführen; Diagnosen können Inhalte ausgeben, wenn
  die Inhaltsausgabe nicht abgeschaltet bleibt.
