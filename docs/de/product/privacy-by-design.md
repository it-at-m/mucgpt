---
title: Privacy by Design
description: "Wie Vertraulichkeit und Datenschutzstufen MUCGPT prägen."
---

# Privacy by Design

MUCGPT ist so gebaut, dass sensible Daten von Anfang an sorgfältig behandelt
werden. Ihre Organisation legt fest, welche Schutzstufen es gibt, und MUCGPT
zeigt sie einheitlich in Chats, Dokumenten und angebundenen Diensten an. Heute
werden die Stufen angezeigt; die unten beschriebenen Schutzmaßnahmen werden
Schritt für Schritt eingeführt.

## Zwei Fragen zu Inhalten

Jeder Inhalt wird über zwei getrennte Fragen beschrieben:

- **Wie vertraulich ist er?** Zum Beispiel: öffentlich oder nur für den internen Gebrauch?
- **Enthält er personenbezogene Daten?** Zum Beispiel Namen, Adressen oder Fallakten.

Die Fragen sind bewusst getrennt: Ein öffentlicher Bericht kann
personenbezogene Daten enthalten, eine interne Notiz keine. Zwei Antworten
beschreiben den Inhalt besser als eine.

## Was das praktisch bedeuten wird

Die folgenden Schutzmaßnahmen sind geplant und noch nicht wirksam.

- **Chats** — ein Chat wird seine Schutzstufe behalten. Vertrauliche Inhalte
  bleiben auch in späteren Nachrichten, Anhängen und auf der Canvas vertraulich.
- **Dokumente** — hochgeladene Dokumente werden geprüft, bevor sie gespeichert
  oder weitergegeben werden.
- **Angebundene Dienste** — jeder angebundene Dienst wird angeben, welche Daten
  er erhalten darf. Zu sensible Inhalte werden erst nach Ihrer Bestätigung oder
  gar nicht gesendet.
- **Assistenten** — jeder Assistent wird einen festgelegten Zweck und Rahmen
  haben. Das Teilen eines Assistenten gibt ihm keinen Zugriff auf sensiblere
  Daten.
- **Modelle** — sensible Inhalte werden nur an Sprachmodelle gesendet, die Ihre
  Organisation dafür freigegeben hat.

## Einstellbare Richtlinie

::: warning Geplant
Einstellbare Richtlinien und risikogerechte Schutzmaßnahmen sind noch in
Entwicklung. Heute werden die Stufen zentral konfiguriert und angezeigt; die
Durchsetzung folgt Schritt für Schritt.

Wie mit unterschiedlichen Schutzstufen umgegangen wird, legt Ihre Organisation
in einer Richtlinie fest: zum Beispiel, welche Stufe für einen Chat, ein Dokument
oder einen Assistenten gilt und was passiert, wenn Inhalte eine Grenze
überschreiten.

Je nach Risiko wendet MUCGPT passende Methoden an, um Datenabfluss zu verhindern.
Beispiele:

- **Human in the loop** — eine Person bestätigt ausdrücklich, bevor sensible
  Inhalte an ein Werkzeug, einen Dienst oder ein Modell gehen.
- **Guardrails** — Prüfungen und Filter, die sensible Inhalte erkennen und
  blockieren oder kennzeichnen.
- **Freigegebene Wege** — höhere Schutzstufen dürfen nur Modelle und Dienste
  nutzen, die dafür zugelassen sind.

Das Zusammenspiel dieser Maßnahmen sorgt dafür, dass höhere Schutzstufen
strengere Prüfungen auslösen.
:::

## Aktueller Stand

Die Stufen gibt es bereits und können angezeigt werden. Einstellbare Richtlinien
und risikogerechte Schutzmaßnahmen werden Schritt für Schritt eingeführt.
Administratorinnen und Administratoren finden die Konfiguration unter
[Datenschutzstufen](../operations/data-protection-policies.md).
