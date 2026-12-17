---
title: Integrationen
description: Die Sprachmodelle, Werkzeuge, Identitätsquellen und Observability-Systeme, an die MUCGPT angebunden werden kann.
---

# Integrationen

MUCGPT ist darauf ausgelegt, sich in bestehende kommunale Infrastruktur
einzufügen, statt einen festen Anbieter-Stack vorauszusetzen. Diese Seite fasst
zusammen, was angebunden werden kann und wo die Betreiberdokumentation steht.

## Sprachmodelle

MUCGPT verbindet sich mit jedem **OpenAI-kompatiblen LLM-Gateway oder -Anbieter**
sowie mit Azure-OpenAI-Bereitstellungen. Eine Organisation legt fest, welche
Modelle in der Modellauswahl angeboten werden, und kann interne Aufgabenmodelle
für Hintergrundaufgaben wie Chat-Titel und Assistenten-Entwürfe markieren. Der
Modellverkehr bleibt über das eigene Gateway oder die eigene
Anbietervereinbarung unter Kontrolle der Organisation.

- Betreiberleitfaden: [Sprachmodelle](../operations/models.md)
- Prompt-Verwaltung und Überschreibungen: [Prompts](../operations/prompts.md)

## Agenten und Werkzeuge

Assistenten können integrierte Werkzeuge sowie Werkzeuge von **MCP-Servern**
(Model Context Protocol) nutzen. MCP-Server werden von Betreibenden
konfiguriert, pro Nutzer geladen und durch Tool-Budgets pro Anfrage begrenzt.
Betreibende können einen Freigabeablauf pro MCP-Server mit `require_approval`
aktivieren. So können interne Systeme als kontrollierte Werkzeuge bereitgestellt
werden, ohne den MUCGPT-Code zu ändern.

- Betreiberleitfaden: [MCP & Tool-Budgets](../operations/mcp.md)
- Interne technische Details: [Werkzeuge & MCP](../../development/tools-mcp.md)

## Identität und Organisation

Nutzerinnen und Nutzer authentifizieren sich per **OpenID Connect** am
RefArch-API-Gateway (typischerweise mit Keycloak). Rollen unterscheiden normale
Nutzer von Administrierenden. Eine optionale **LDAP**-Anbindung liefert den
Abteilungsbaum, der den Freigabeumfang von Assistenten eingrenzt.

- Betreiberleitfaden: [SSO & Rollen](../operations/sso.md) und [LDAP-Organisationsbaum](../operations/ldap.md)

## Dokumente und Canvas

Hochgeladene Dokumente werden serverseitig von Xberg verarbeitet und
durchlaufen eine verpflichtende Prüfung durch die besitzende Person, bevor ein
Assistent sie lesen darf. Auf der Canvas können Nutzerinnen und Nutzer ein
Dokument gemeinsam mit dem Agenten bearbeiten. Vertrauenswürdige
Domains für Links und Bilder, erlaubtes rohes HTML in der Canvas und
Datenschutzstufen für Dokumente werden von Betreibenden konfiguriert.

- Betreiberleitfaden: [Dokumente](../operations/documents.md), [Canvas](../operations/canvas-whitelist.md), [Links & Bilder](../operations/link-domain-allowlist.md)
- Funktionsübersicht: [Funktionen](./features.md#canvas)

## Datenschutz und Observability

Eine optionale **Langfuse**-Anbindung unterstützt sowohl das Tracing von
Agentenläufen als auch die Prompt-Verwaltung aus einem Langfuse-Ordner. Das
Tracing ist standardmäßig deaktiviert und kann auf eine selbst betriebene
Langfuse-Instanz gerichtet werden. Sprache-zu-Text für das Diktieren läuft
vollständig im Browser der Nutzerin oder des Nutzers.

- Betreiberleitfaden: [Tracing & Observability](../operations/observability.md), [Modelle im Browser](../operations/transcription.md)
- Datenschutzkonzepte: [Privacy by Design](./privacy-by-design.md)
