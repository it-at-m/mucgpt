---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
    name: "MUCGPT"
    text: "KI für die Verwaltungsarbeit"
    tagline: Eine sichere, selbst hostbare KI-Assistenten-Plattform für die öffentliche Verwaltung — Chat, wiederverwendbare Assistenten, eine kollaborative Canvas und erweiterbare Werkzeuge. Entwickelt von der Stadt München, offen für jede Organisation.
    actions:
        - theme: brand
          text: Erste Schritte
          link: /de/getting-started
        - theme: alt
          text: Funktionen entdecken
          link: /de/features
        - theme: alt
          text: GitHub
          link: https://github.com/it-at-m/mucgpt

features:
    - icon: 💬
      title: Chat
      details: Arbeiten Sie mit großen Sprachmodellen in einem übersichtlichen Chat-Arbeitsbereich — Modellauswahl, Kreativitätsstufen und Konversationen mit mehreren Runden.
      link: /de/features#chat
    - icon: 🤝
      title: Assistenten
      details: Wiederverwendbare, arbeitsprozessspezifische Chat-Konfigurationen mit eigenen Anweisungen, Werkzeugen und Freigabeumfang — in Ihrer Organisation erstellt und geteilt.
      link: /de/features#assistenten-erstellen
    - icon: 📄
      title: Canvas
      details: Entwerfen Sie Dokumente Seite an Seite mit dem Agenten — eine Rich-Text-Canvas, die der Agent live schreibt und bearbeitet, mit Versionen und Exporten.
      link: /de/features#canvas
    - icon: 🔧
      title: Erweiterbare Werkzeuge
      details: Eingebaute und erweiterbare Werkzeuge, von der Zusammenfassung bis zu MCP-Integrationen mit Ihren internen Diensten.
      link: /de/features#erweiterbare-werkzeuge
    - icon: 🔐
      title: Privacy by Design
      details: Stufen für Vertraulichkeit und personenbezogene Daten machen die Datenverarbeitung über Dokumente, Chats, MCP-Quellen und Assistenten hinweg sichtbar und konfigurierbar.
      link: /de/privacy-by-design
    - icon: 🛡️
      title: Governance
      details: Assistenten-Prompts werden vor der Veröffentlichung gegen Hochrisiko-Anwendungsfälle des EU AI Act geprüft.
      link: /de/ai-governance
    - icon: 🚀
      title: Selbst hostbar
      details: Betreiben Sie MUCGPT auf Ihrer eigenen Infrastruktur mit OpenAI-kompatiblen Modellen, SSO, LDAP und MCP.
      link: /de/operations/docker-stack
---
