---
title: Schnellstart
description: "Den vollständigen MUCGPT-Stack für lokale Entwicklung und Demos auf einem Rechner starten."
---

# Schnellstart

> **Nur für lokale Entwicklung und Demo:** Das hier beschriebene Docker-Compose-Setup ist ausschließlich für isolierte lokale Entwicklung und Demonstrationen gedacht. Verwenden Sie es nicht unverändert für Produktions- oder Testsysteme; diese erfordern ein separates, nicht öffentliches und angemessen abgesichertes Bereitstellungsverfahren.

Diese Seite startet den vollständigen Stack auf einem Rechner. Container-Images, Release-Tags und die Reihenfolge der Datenbankmigrationen finden Sie unter [Bereitstellung](./docker-stack.md).

Betreiber finden die vollständige Betriebsdokumentation unter [Betriebsübersicht](./index.md).

## Voraussetzungen

- Podman oder Docker mit Compose.
- Ein `keycloak`-Eintrag in Ihrer Hosts-Datei, der auf den Rechner mit dem Stack zeigt (für die Weiterleitung beim Login).
- Ein API-Schlüssel für einen OpenAI-kompatiblen LLM-Endpunkt.

Sie bauen die Dienste aus dem Quellcode oder arbeiten am Code? Siehe [Entwicklungsleitfaden](../development/workflow.md).

## 1. Umgebung konfigurieren

```bash
cd stack
cp .env.example .env
cp core.config.yaml.example core.config.yaml
cp assistant.config.yaml.example assistant.config.yaml
```

Fügen Sie den API-Schlüssel des Providers in `.env` ein. Der Eintrag `providers.my_gateway` in der Beispielkonfiguration enthält keinen API-Schlüssel, daher scheitert die Validierung des Core-Service ohne ihn:

```bash
echo MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY=sk-your-key >> .env
```

Passen Sie anschließend `core.config.yaml` (Provider, Modelle, MCP-Quellen) und `assistant.config.yaml` (Datenbank, LDAP) an Ihre Umgebung an.

- Konfigurationsdateien, Umgebungsvariablen-Overrides, Secrets und Priorität: [Konfigurationsgrundlagen](./configuration.md).
- Provider und Modelle einrichten: [Sprachmodelle](./models.md).
- Bestehende Installation aktualisieren: [Aktualisierung von älteren Versionen](./configuration.md#aktualisierung-von-alteren-versionen).

## 2. Stack starten

Die folgenden Befehle verwenden Podman. Für Docker wenden Sie zuerst die Postgres-Volume-Anpassungen in der [Docker-spezifischen Stack-Anleitung](https://github.com/it-at-m/mucgpt/blob/main/stack/README.md#using-docker-instead-of-podman) an; die Compose-Datei ist ansonsten auf rootless Podman ausgelegt. Ersetzen Sie anschließend in den folgenden Befehlen `podman compose` durch `docker compose` und `podman volume` durch `docker volume`.

```bash
podman compose up -d
```

Existiert bereits ein `postgres-data`-Volume aus einem älteren Setup, legt eine Änderung von `POSTGRES_DB` die Datenbank `assistants` nicht an. Erhalten Sie die vorhandenen Daten und legen Sie die fehlende Datenbank einmalig an:

```bash
podman compose exec postgres psql -U admin -d postgres -c "CREATE DATABASE assistants;"
podman compose up -d
```

Alternativ können Sie das Volume für einen frischen Start entfernen — dabei werden alle darin gespeicherten Datenbanken dauerhaft gelöscht:

```bash
podman compose down
podman volume rm mucgpt-stack_postgres-data
podman compose up -d
```

## 3. MUCGPT öffnen

| Dienst         | URL                     | Zugangsdaten            |
| -------------- | ----------------------- | ----------------------- |
| MUCGPT         | `http://localhost:8083` | `demo-user` / `mucgpt`  |
| MUCGPT (Admin) | `http://localhost:8083` | `demo-admin` / `mucgpt` |
| Keycloak-Admin | `http://localhost:8100` | `admin` / `admin`       |
| pgAdmin        | `http://localhost:5050` | `admin` / `admin`       |

Die Demo-Zugangsdaten sind öffentliche Beispielwerte ausschließlich für die isolierte lokale Umgebung. Verwenden Sie sie niemals in einer Test- oder Produktivumgebung.

## Nächste Schritte

- [Bereitstellung](./docker-stack.md) — vorgebaute Images, Release-Tags, Reihenfolge der Datenbankmigrationen.
- [Einstellungsübersicht](./feature-overview.md) — alle Betriebseinstellungen auf einen Blick.
- [SSO & Rollen](./sso.md) — Identitätsanbieter und Rollen anbinden.
- [MCP & Tool-Budgets](./mcp.md) — MCP-Server für zusätzliche Werkzeuge anbinden.
