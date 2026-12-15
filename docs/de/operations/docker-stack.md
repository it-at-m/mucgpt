---
title: Bereitstellung
description: "MUCGPT mit vorgebauten Container-Images, Release-Tags und Reihenfolge der Datenbankmigrationen bereitstellen."
---

# Bereitstellung

Das Docker-Compose-Setup ist ausschließlich für isolierte lokale Entwicklung und Demos gedacht. Betreiben Sie es nicht als Produktions- oder Test-Bereitstellung und verwenden Sie seine Demo-Zugangsdaten oder andere lokale Standardwerte nicht wieder. Produktions- und Testsysteme benötigen ein separates, nicht öffentliches und angemessen abgesichertes Bereitstellungsverfahren.

Anleitungen für das lokale Docker-Compose-Setup finden Sie im [Stack-README](https://github.com/it-at-m/mucgpt/blob/main/stack/README.md), einschließlich:

- Schnellstart-Anleitung
- Dienstarchitektur und Ports
- Lokaler Compose-Modus und lokale Entwicklung
- Häufige Befehle und Fehlerbehebung
- [Docker statt Podman verwenden (inkl. Windows/WSL2)](https://github.com/it-at-m/mucgpt/blob/main/stack/README.md#using-docker-instead-of-podman)

## Demo-Zugangsdaten

Der lokale Docker-Demostack enthält einen Standard-Nutzer und einen Admin-Nutzer zum Testen des rollenbasierten Zugriffs:

- `demo-user` / `mucgpt`
- `demo-admin` / `mucgpt`

Diese Zugangsdaten sind nur für den isolierten lokalen Entwicklungsstack gedacht und dürfen in Produktions- oder Testumgebungen nicht wiederverwendet werden.

## Vorgebaute Container-Images

Für echte Bereitstellungen ziehen Sie die vorgebauten Release-Images, statt aus dem Quellcode zu bauen. Jedes Release veröffentlicht dasselbe lauffähige Image (gleiche Tags und Plattform-Images) in zwei Registries — wählen Sie, was zu Ihrer Umgebung passt. Der openCode-Spiegel lässt die nur in GHCR vorhandenen BuildKit-Attestations weg:

| Komponente         | ghcr.io                                              | registry.opencode.de                                                                |
| ------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Frontend           | `ghcr.io/it-at-m/mucgpt/mucgpt-frontend`             | `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-frontend`             |
| Core-Service       | `ghcr.io/it-at-m/mucgpt/mucgpt-core`                 | `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-core`                 |
| Core-Migrations    | `ghcr.io/it-at-m/mucgpt/mucgpt-core-migrations`      | `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-core-migrations`      |
| Assistant-Service  | `ghcr.io/it-at-m/mucgpt/mucgpt-assistant`            | `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-assistant`            |
| Migrations-Service | `ghcr.io/it-at-m/mucgpt/mucgpt-assistant-migrations` | `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-assistant-migrations` |

Die Tags folgen den Release-Tags (`mucgpt-<component>-<version>`): jedes Image ist als `<version>` und als `latest` verfügbar, zum Beispiel:

```bash
docker pull registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-core:latest
docker pull ghcr.io/it-at-m/mucgpt/mucgpt-core:1.0.0
```

Das Pullen von ghcr.io ist anonym. Die openCode-Registry ist die GitLab-Container-Registry von gitlab.opencode.de: Anonyme Pulls funktionieren, wenn das Projekt öffentlich ist; andernfalls authentifizieren Sie sich mit einem GitLab-Konto oder einem Access-Token mit `read_registry`-Scope.

## Reihenfolge der Datenbankmigrationen

Der Core-Service erstellt oder aktualisiert das Datenbankschema nicht beim Start. Stoppen Sie bei jedem Core-Release die Annahme neuer Generierungsanfragen und beenden Sie jeden alten Writer (Drain), bevor Sie fence-aware-Instanzen starten; führen Sie dann das passende `mucgpt-core-migrations`-Image als Deployment-Job aus und warten Sie, bis es erfolgreich abgeschlossen ist, bevor Sie `mucgpt-core` ausrollen. Dies gilt sowohl für das Konversations-/Checkpoint-Schema als auch für das Dokumentspeicher-Schema. Die erforderliche Reihenfolge beschreibt das [Rollout-Verfahren für die Konversationspersistenz](../development/conversation-persistence.md#schema-migration-and-rollout). Das Ausliefern eines Core-Images vor seinem Migrationsjob oder das Zurückbehalten eines veralteten Migrationsimages kann Laufzeit-Datenbankfehler verursachen. Migrationsjobs serialisieren sich über einen PostgreSQL-Advisory-Lock; wenn sich Jobs überlappen können, setzen Sie `MIGRATION_LOCK_TIMEOUT=0`, um auf den aktiven Job zu warten, statt nach den standardmäßigen 30 Sekunden zu scheitern.
