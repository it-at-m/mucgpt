---
title: KI-Governance & Compliance
description: Wie MUCGPT Assistenten-Prompts auf Hochrisiko-Anwendungsfälle des EU AI Act prüft und Feststellungen an die rechtliche Prüfung leitet.
---

# KI-Governance & Compliance

MUCGPT enthält einen optionalen Governance-Ablauf, der System-Prompts von
Assistenten auf ausgewählte Hochrisiko-Anwendungsfälle des EU AI Act prüft.
Er unterstützt die Prüfung und Nachvollziehbarkeit beim Erstellen oder Ändern von
Assistenten.

Die Prüfung dient der Orientierung. Sie trifft keine rechtliche Feststellung,
ersetzt keine qualifizierte rechtliche Prüfung und garantiert nicht, dass ein
Assistent rechtskonform ist.

## Was die Prüfung leistet

Beim Erstellen eines Assistenten oder beim Ändern seines System-Prompts
bewertet die konfigurierte Prüfung den Prompt gegen vier Kategorien:

- Migration, Asyl und Grenzkontrolle;
- Zugang zu wesentlichen öffentlichen Diensten;
- Beschäftigung und Personalentscheidungen;
- Bildung und berufliche Ausbildung.

Jede Kategorie liefert ein Ergebnis `passed` oder `high_risk_detected`. Ein
fehlgeschlagener Modellaufruf liefert `error`; ein übermitteltes Ergebnis mit
`error` wird unabhängig davon abgelehnt, ob die strikte Verifikation aktiviert
ist. Im strikten Modus wird das Speichern außerdem blockiert, wenn das
erforderliche Ergebnis fehlt oder nicht verifiziert werden kann.
Der core-service ergänzt das Ergebnis um einen SHA-256-Hash des exakten
System-Prompts. Nur wenn `compliance_require_verification` aktiviert ist,
verifiziert der assistant-service die Hash-Bindung und verlangt bei einer
Formulierungsänderung eine neue Prüfung. Bei `false` — wie in
`mucgpt-assistant-service/config.yaml.example` — werden weder der Hash noch die
erneute Prüfung serverseitig erzwungen.

## Prüfung und Verantwortlichkeit

Versionen von Assistenten sind unveränderlich. Prüfergebnis und
Lebenszyklusstatus werden an der geprüften Version gespeichert.

- Eine Version ohne Hochrisiko-Feststellung kann nach den normalen
  Zugriffsregeln verwendet werden.
- Eine Version mit Hochrisiko-Feststellung wird bei aktivierter rechtlicher
  Prüfung in eine Warteschlange für Administratorinnen, Administratoren oder
  die Rechtsabteilung gestellt. Prüfende genehmigen oder deaktivieren sie
  ausdrücklich und dokumentieren einen Grund.
- Eine Version, deren Prüfung fehlgeschlagen ist, kann nicht als verifiziert
  gespeichert werden.
- Administratorinnen und Administratoren können einen aktiven Assistenten auch
  dann deaktivieren, wenn ein Missbrauch oder eine widerrufene Freigabe bekannt
  wird.

Der Ablauf sollte durch Organisationsrichtlinien, Risikobewertung,
Datenschutzprüfung, menschliche Aufsicht und erforderliche rechtliche Kontrollen
ergänzt werden. Die Prüfung bewertet nur den System-Prompt — nicht künftige
Eingaben, Ausgaben, Werkzeuge oder die tatsächliche Nutzung.

## Für Betreiber

Konfiguration, Verifikationsregeln, die vollständigen Ablaufdiagramme, der
Lebenszyklus der Versionen und die betrieblichen Zuständigkeiten sind im
[Leitfaden zu KI-Governance und Compliance](../operations/ai-governance.md)
dokumentiert.
