# KI-Governance und Compliance-Prüfungen für Assistenten

MUCGPT enthält einen optionalen Governance-Ablauf, der Systemprompts von Assistenten anhand ausgewählter Hochrisiko-Anwendungsfälle des EU AI Act prüft. Er unterstützt die Prüfung und Nachvollziehbarkeit beim Erstellen oder Ändern von Assistenten. Er trifft keine rechtliche Bewertung, ersetzt keine qualifizierte rechtliche Prüfung und garantiert nicht, dass ein Assistent rechtskonform ist.

## Was die Prüfung umfasst

Die Prüfung bewertet den **Systemprompt** des Assistenten anhand von vier Kategorien:

| Kategorie-ID              | Bereich                                      |
| ------------------------- | -------------------------------------------- |
| `migration_asylum_border` | Migration, Asyl und Grenzkontrolle           |
| `public_services_access`  | Zugang zu wesentlichen öffentlichen Diensten |
| `hr_employment`           | Beschäftigung und Personalentscheidungen     |
| `education`               | Bildung und berufliche Ausbildung            |

Jede Kategorie liefert `passed` oder `high_risk_detected`. Das Gesamtergebnis ist `high_risk_detected`, wenn eine Kategorie einen Hochrisiko-Anwendungsfall erkennt. Ein fehlgeschlagener Modellaufruf liefert `error` und kann nicht als verifizierte Assistentenversion gespeichert werden.

Der core-service ergänzt das Ergebnis um einen SHA-256-`prompt_hash`. Wenn
`compliance_require_verification` aktiviert ist, prüft der assistant-service,
ob der Hash zum exakt geprüften Systemprompt passt; Änderungen an Leerzeichen
oder Formulierung erfordern dann eine neue Prüfung. Bei deaktivierter
Verifikation erzwingt der assistant-service weder den Hashvergleich noch ein
neues Ergebnis nach Prompt-Änderungen.

## End-to-End-Ablauf

Das Frontend startet die Prüfung, während ein Assistent erstellt oder bearbeitet wird. Der core-service führt die vier Kategorieprüfungen parallel mit dem konfigurierten internen Aufgabenmodell aus. Ein erfolgreiches Ergebnis wird an das Frontend zurückgegeben und, wenn aktiviert, in Redis für die serverseitige Verifikation zwischengespeichert. Die Einstellung des core-service steuert, ob die Prüfung im Frontend verfügbar ist; `compliance_require_verification` steuert unabhängig davon, ob der assistant-service ein verifiziertes Ergebnis verlangt. Ist die Prüfung deaktiviert, während die strikte Verifikation aktiv ist, wird das Erstellen eines Assistenten oder Ändern seines Prompts abgelehnt und nicht normal gespeichert.

```mermaid
flowchart TD
    A[Assistent erstellen oder Systemprompt ändern] --> B{Compliance-Prüfung im Core-Service aktiviert?}
    B -- Nein --> C{Strikte Verifikation erforderlich?}
    C -- Nein --> D[Ohne Compliance-Ergebnis speichern]
    C -- Ja --> E[Speichern abgelehnt: Verifiziertes Ergebnis erforderlich]
    B -- Ja --> F[Frontend fordert Compliance-Prüfung an]
    F --> G[Core-Service bildet Hash des Prompts]
    G --> H[Vier Kategorien parallel prüfen]
    H --> I{Hochrisiko in einer Kategorie?}
    I -- Nein --> J[overall_status: passed]
    I -- Ja --> K[overall_status: high_risk_detected]
    H -. Modell- oder Dienstausfall .-> L[overall_status: error]
    J --> M[Ergebnis mit prompt_hash zurückgeben]
    K --> M
    L --> M
    M --> N[Ergebnis bei aktiviertem Cache nach Prompt-Hash zwischenspeichern]
    N --> O[Frontend zeigt Ergebnis und bittet um Bestätigung der Prüfung]
    O --> P[Frontend übermittelt Ergebnis beim Erstellen oder Aktualisieren]
    P --> Q[Assistant-Service prüft Hash und maßgeblichen Cache-Eintrag]
```

Die Prüfung dient der Orientierung. Der assistant-service prüft zusätzlich, ob das Ergebnis serverseitig für den übermittelten Prompt hinterlegt ist; ein Frontend-Ergebnis allein genügt nicht.

## Verifikationsablauf

`COMPLIANCE_REQUIRE_VERIFICATION` ist im assistant-service standardmäßig aktiviert. Im strikten Modus erfordert das Erstellen eines Assistenten oder das Aktualisieren seines Systemprompts ein erfolgreiches Ergebnis, das zum aktuellen Prompt und zu den verbindlichen zwischengespeicherten Nutzdaten passt.

```mermaid
sequenceDiagram
    participant U as Nutzer
    participant FE as Frontend
    participant Core as Core-service
    participant Redis as Redis/Valkey
    participant Asst as Assistant-service
    participant DB as PostgreSQL

    U->>FE: Systemprompt prüfen
    FE->>Core: POST /api/backend/v1/compliance/check
    Core->>Core: SHA-256(system_prompt)
    Core->>Core: Vier Kategorien prüfen
    Core->>Redis: Ergebnis nach Prompt-Hash zwischenspeichern
    Core-->>FE: Ergebnis + prompt_hash
    U->>FE: Prüfung bestätigen und speichern
    FE->>Asst: Erstellen/Aktualisieren + Compliance-Ergebnis
    Asst->>Redis: Maßgebliches Ergebnis abrufen
    Redis-->>Asst: Zwischengespeichertes Ergebnis
    Asst->>Asst: Hash und vollständige Nutzdaten vergleichen
    Asst->>DB: Unveränderliche Assistentenversion speichern
    DB-->>Asst: Versionsstatus
    Asst-->>FE: Assistentenantwort
```

Der assistant-service verwirft ein Ergebnis, wenn sein Prompt-Hash falsch ist, sein Cache-Eintrag fehlt oder fehlerhaft ist oder seine Nutzdaten vom zwischengespeicherten Ergebnis abweichen. Ergebnisse mit `overall_status: error` können nicht gespeichert werden. Wenn die strikte Verifikation deaktiviert ist, wird das übermittelte Ergebnis ohne Redis-Verifikation akzeptiert; dies ist nur für kontrollierte Entwicklungs- oder Migrationsszenarien vorgesehen.

## Versionslebenszyklus

Assistentenversionen sind unveränderlich. Das Compliance-Ergebnis und der Lebenszyklusstatus werden auf der geprüften Version gespeichert, nicht auf einem veränderbaren Assistenten-Datensatz.

| Compliance-Ergebnis                                                          | Anfangsstatus der Version | Bedeutung                                                                                             |
| ---------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------- |
| Keine Hochrisiko-Kategorie erkannt                                           | `active`                  | Die Version kann gemäß den normalen Zugriffsregeln verwendet werden.                                  |
| Mindestens eine Hochrisiko-Kategorie erkannt, rechtliche Prüfung aktiviert   | `pending_legal_review`    | Die Version wird für eine Entscheidung durch Administratoren oder die Rechtsabteilung zurückgehalten. |
| Mindestens eine Hochrisiko-Kategorie erkannt, rechtliche Prüfung deaktiviert | `active`                  | Das Ergebnis wird gespeichert, aber die Version bleibt gemäß den normalen Zugriffsregeln nutzbar.     |
| Prüfung fehlgeschlagen                                                       | Nicht gespeichert         | Die Version kann nicht als verifiziert gespeichert werden.                                            |

```mermaid
stateDiagram-v2
    [*] --> active: Prüfung bestanden
    [*] --> pending_legal_review: Hochrisiko + rechtliche Prüfung aktiviert
    [*] --> active: Hochrisiko + rechtliche Prüfung deaktiviert
    active --> active: Metadatenänderung / gleicher Prompt
    active --> pending_legal_review: Geänderter Prompt + Hochrisiko + rechtliche Prüfung aktiviert
    active --> active: Geänderter Prompt + Hochrisiko + rechtliche Prüfung deaktiviert
    active --> active: Geänderter Prompt + Prüfung bestanden
    pending_legal_review --> active: Administrator genehmigt
    pending_legal_review --> inactive: Administrator deaktiviert
    active --> inactive: Administrator deaktiviert
    inactive --> active: Administrator reaktiviert
```

Eine Administratorentscheidung hängt eine weitere unveränderliche Version an, statt die geprüfte Version zu verändern. Die Prüfwarteschlange ist über die Admin-API unter `GET /api/admin/assistant/review` verfügbar, und Entscheidungen werden mit `PATCH /api/admin/assistant/{assistant_id}/state` erfasst. Das Compose-Gateway leitet `/api/admin/**` ohne Umschreiben des Pfads an den Assistant-Service weiter.

Derselbe Endpunkt erlaubt es Administratoren, den Status jederzeit zu ändern: eine aktive Version kann deaktiviert und eine inaktive Version wieder aktiviert werden, ohne auf die Prüfwarteschlange beschränkt zu sein. `pending_legal_review` wird ausschließlich durch die Compliance-Prüfung vergeben und kann nicht manuell gesetzt werden; ein unveränderter Status wird abgelehnt. Jede Änderung erfordert eine Begründung, die zusammen mit dem handelnden Konto auf der neuen Version und im Prüfprotokoll gespeichert wird. Diese Begründung gehört zu den Administrationsdaten und wird Nicht-Administratoren nicht ausgeliefert. Eine Deaktivierung blockiert die Nutzung, löscht aber weder Chats noch Abonnements oder die Konfiguration.

### Unveränderte Prompts

Eine aktive Version mit exakt demselben Prompt-Hash repräsentiert nur dann eine verifizierte Entscheidung, wenn sie gespeichert wurde, während `compliance_require_verification` aktiviert war. Bei deaktivierter Verifikation gespeicherte Versionen werden durch eine spätere Aktivierung nicht rückwirkend verifiziert. **Wichtig bei der Umstellung:** Eine solche Version kann dennoch ein gespeichertes Ergebnis mit Prompt-Hash enthalten. Bei einem Metadaten-Update kann dieses Ergebnis übernommen werden, ohne erneut verifiziert zu werden. Prüfen Sie daher bestehende Versionen mit Hash-Ergebnis gesondert, bevor Sie sich auf die strikte Verifikation verlassen. Metadaten-Updates einer aktiven, verifizierten Version übernehmen deren gespeichertes Compliance-Ergebnis und hängen nicht vom kurzlebigen Redis-Cache ab. So wird eine genehmigte Version nicht allein deshalb ungültig, weil sich ihr Name, ihre Beschreibung, ihre Werkzeuge oder ihre Freigabe-Metadaten geändert haben.

Ändert sich der Systemprompt, wird das vorherige Ergebnis nicht wiederverwendet. Im strikten Modus ist eine neue Prüfung erforderlich, auch wenn der neue Prompt dem alten ähnelt.

## Konfiguration

### Core-Service

Der core-service steuert, ob der Frontend-Workflow bereitgestellt wird:

```yaml
ai_act_compliance_check_enabled: true
```

Die entsprechende Umgebungsvariable ist `MUCGPT_CORE_AI_ACT_COMPLIANCE_CHECK_ENABLED=true`.

Der core-service steuert auch das Caching der Ergebnisse. Der Cache wird per Prompt-Hash adressiert und ist ein Hilfsmittel für die Verifikation, nicht das maßgebliche System:

```yaml
compliance_cache_enabled: true
compliance_cache_ttl_seconds: 1800
```

### Assistant-Service

Der assistant-service steuert, ob übermittelte Ergebnisse verifiziert werden müssen:

```yaml
compliance_require_verification: true
```

Die entsprechende Umgebungsvariable ist `MUCGPT_ASSISTANT_COMPLIANCE_REQUIRE_VERIFICATION=true`.

Die strikte Verifikation setzt den verbindlichen Redis-Eintrag voraus, den der
core-service nach einer Prüfung schreibt. `compliance_cache_enabled` muss
aktiviert und Redis erreichbar sein. Ist das Caching deaktiviert, wird kein
Eintrag geschrieben. Ist ein Eintrag nach `compliance_cache_ttl_seconds`
abgelaufen oder Redis nicht erreichbar, schlägt
das Erstellen eines neuen Assistenten oder das Übermitteln eines Ergebnisses für
einen geänderten Prompt mit HTTP 422 fehl. Metadatenänderungen an einem
unveränderten Prompt mit aktiver Freigabe überspringen den Cache-Lookup und
können weiterhin gespeichert werden.

Separat steuert er, ob ein gespeichertes Hochrisiko-Ergebnis eine Entscheidung durch Administratoren oder die Rechtsabteilung erfordert, bevor die Version verwendet werden kann:

```yaml
compliance_require_legal_review: true
```

Die entsprechende Umgebungsvariable ist `MUCGPT_ASSISTANT_COMPLIANCE_REQUIRE_LEGAL_REVIEW=true`. Diese Einstellung ist standardmäßig `true`. Bei `false` werden Hochrisiko-Ergebnisse weiterhin gespeichert, aber die Version bleibt `active`. Sie deaktiviert weder die strikte Verifikation noch erlaubt sie das Speichern von Ergebnissen mit `overall_status: error`.

Die in PostgreSQL gespeicherte Version ist die maßgebliche Quelle für das Compliance-Ergebnis und den Lebenszyklusstatus. Redis-Einträge können ablaufen; unveränderte aktive Prompts bleiben nutzbar, weil ihr gespeichertes Ergebnis bei Aktualisierungen geerbt wird, die nur Metadaten betreffen.

## Betriebliche Verantwortlichkeiten

- **Assistenten-Autoren**: Beschreiben Sie den beabsichtigten Einsatz genau, führen Sie die Prüfung für den aktuellen Prompt durch, lesen Sie die Feststellungen und bestätigen Sie vor dem Speichern, dass das Ergebnis geprüft wurde.
- **Administratoren/rechtliche Prüfer**: Prüfen Sie bei aktivierter rechtlicher Prüfung jede Version in `pending_legal_review`, erfassen Sie eine Begründung und genehmigen oder deaktivieren Sie sie ausdrücklich. Die Genehmigung ist eine Governance-Entscheidung, kein automatisches Modellurteil. Außerhalb der Warteschlange können Administratoren eine aktive Version auch deaktivieren, wenn Missbrauch oder eine zurückgezogene Freigabe bekannt wird, und sie wieder aktivieren, sobald das Anliegen geklärt ist — stets mit dokumentierter Begründung.
- **Dienstbetreiber**: Halten Sie das interne Aufgabenmodell, die Langfuse-Prompts, den Cache und die [Observability-Konfiguration](./observability.md) verfügbar und überwacht.
- **Prompt-Verantwortliche**: Bewerten Sie Änderungen an Kategorie-Prompts gegen den Compliance-Datensatz, bevor Sie sie bereitstellen.

Die Kategorie-Prompts werden im Prompt-Pool des core-service gepflegt und können mit dem in [`mucgpt-core-service/docs/compliance-experiments.md`](https://github.com/it-at-m/mucgpt/blob/main/mucgpt-core-service/docs/compliance-experiments.md) dokumentierten Compliance-Experiment evaluiert werden.

Die mitgelieferten Kategorie-Prompts sind eine allgemeine Beispielimplementierung dieser Prüfung. Sie sind keine Rechtsberatung und keine Garantie für Konformität; Bereitstellungen können sie je nach Anwendungsfall über die Langfuse-Prompt-Konfiguration anpassen oder ersetzen. Die Prüfung selbst bleibt unabhängig von den verwendeten Prompts unverbindlich.

## Einschränkungen und Fehlerbehandlung

- Die Prüfung bewertet den Systemprompt, nicht künftige Eingaben, Ausgaben, Werkzeuge, den organisatorischen Kontext oder die tatsächliche Nutzung.
- Ein `passed`-Ergebnis bedeutet, dass dieser Prüfworkflow keine konfigurierte Kategorie erkannt hat. Er bedeutet nicht, dass der Assistent rechtlich freigegeben ist.
- Bei aktivierter rechtlicher Prüfung leitet ein `high_risk_detected`-Ergebnis die Version zur Prüfung weiter; es verbietet einem Administrator selbst nicht, die Version zu genehmigen.
- Bei deaktivierter rechtlicher Prüfung wird ein `high_risk_detected`-Ergebnis auf einer aktiven Version gespeichert und erzeugt keinen Eintrag in der Prüfwarteschlange.
- Schlägt das Modell oder der Compliance-Dienst fehl, ist das Ergebnis `error` und der strikte Modus blockiert das Speichern.
- Ist Redis während der Verifikation eines neu geprüften Prompts nicht verfügbar, blockiert der strikte Modus das Speichern. Dies verhindert, dass nicht verifizierte, vom Client übermittelte Ergebnisse gespeichert werden.
- Der Workflow sollte durch organisatorische Richtlinien, Risikobewertung, Datenschutzprüfung, menschliche Aufsicht und alle erforderlichen rechtlichen Kontrollen ergänzt werden.

## Verwandte Dokumentation

- [Erste Schritte: Konfigurationseinrichtung](./configuration.md)
- [Compliance-Experiment und Evaluations-Workflow](https://github.com/it-at-m/mucgpt/blob/main/mucgpt-core-service/docs/compliance-experiments.md)
- [Nutzerorientierter Funktionsüberblick](../product/features.md)
- [Einstellungsübersicht: alle Betriebseinstellungen](./feature-overview.md)
