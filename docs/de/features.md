# Funktionen

Diese Seite stellt die wichtigsten Funktionen von MUCGPT vor. Künftige Arbeiten sind in der [Roadmap](./roadmap.md) aufgeführt.

MUCGPT ist ein assistentenzentriertes Produkt. Assistenten sind wiederverwendbare, arbeitsprozessspezifische Chat-Konfigurationen mit eigenen Anweisungen, eigenem Verhalten, optionalen Werkzeugen und eigenem Freigabeumfang. Im Chat findet die Arbeit statt; Assistenten schaffen Struktur, damit wiederkehrende Arbeiten schneller und zuverlässiger gelingen.

## Chat

![Chat](../chatscreen.png)
Der Chat bietet einen klaren Arbeitsbereich, um mit dem zugrunde liegenden Sprachmodell zu nahezu jedem Thema zu arbeiten.

- Konfigurieren Sie eine Systemanweisung, um die Antworten zu steuern, und passen Sie die Temperatur an, um zwischen sachlicher und kreativer Ausgabe auszubalancieren.
- Konversationen mit mehreren Runden werden unterstützt. Ihr Chatverlauf wird in Ihrem Konto gespeichert, sodass Sie frühere Konversationen auf jedem Gerät fortsetzen können. Favoriten werden für den schnellen Zugriff im Browser gespeichert.
- Chats, die bisher nur in Ihrem Browser existierten, werden beim nächsten Öffnen von MUCGPT automatisch in Ihr Konto hochgeladen. Chats, bei denen alle Antworten fehlgeschlagen sind, bleiben im Browser.
- Hochgeladene Dokumente werden vor dem Anhängen geprüft. Sie können den extrahierten Text korrigieren, markierte Stellen sensibler Inhalte prüfen und genau die Fassung bestätigen, die der Agent lesen darf; die ursprüngliche Datei bleibt unverändert. Eine Prüfung lässt sich verlassen und später in der Dokumentbibliothek fortsetzen — angehängt wird das Dokument erst nach Ihrer Bestätigung.
- Unterstützte Markdown-Dokumente können auch formatiert korrigiert werden. Beim Speichern wird das erzeugte Markdown erneut geprüft und bisherige Entscheidungen werden zurückgesetzt; Schwärzungen erfolgen weiterhin in der Quelltextprüfung. Dokumente, die nicht sicher umgewandelt werden können, bleiben im Quelltext bearbeitbar.

## Canvas

Arbeiten Sie Seite an Seite mit dem Agenten: Öffnen Sie ein Rich-Text-Canvas-Panel neben jedem Chat und entwerfen Sie gemeinsam Dokumente.

- Blenden Sie die Canvas jederzeit ein oder aus, auch mitten in der Konversation; auf kleinen Bildschirmen öffnet sie sich als Overlay, damit der Chat nutzbar bleibt.
- Der Agent kann die Canvas starten oder bearbeiten, während sie geschlossen ist: Die Ansicht öffnet sich automatisch, sobald der Agent schreibt.
- Große Dokumente werden bis zu einer harten Inhaltsgrenze unterstützt. Jenseits der Warnschwelle graut der Editor den Überlauf aus. Liest der Agent das ganze Dokument, lässt er den ausgegrauten Rest aus. Bitten Sie ihn, eine Stelle in der Nähe des Cursors zu prüfen, kann er den dortigen Text trotzdem berücksichtigen – solange das Dokument innerhalb der harten Grenze bleibt. Wird diese Grenze überschritten, wird das Dokument nicht mit der Konversation gespeichert und die Canvas-Werkzeuge des Agenten können damit nicht arbeiten; überlange Einfügevorgänge werden auf die Eingabegrenze des Editors gekürzt. Der Export zeigt einen Fortschritt an und bestätigt den Abschluss.
- Schreiben und formatieren Sie Text selbst (Überschriften, Listen, Tabellen, Unterstreichung, Rückgängig/Wiederholen). Der Agent kann die Canvas direkt schreiben und bearbeiten — der Editor ist gesperrt, während der Agent arbeitet, und Änderungen erscheinen live, während sie erzeugt werden, mit GFM plus den von der Bereitstellung freigegebenen rohen HTML-Tags (z. B. `<u>` für Unterstreichung).
- Markieren Sie eine Textstelle, um sie in den Chat zu zitieren oder den Agenten zu bitten, genau diesen Text zu überarbeiten.
- Speichern Sie Versionen manuell und sehen Sie einen automatischen Verlauf der Agentenbearbeitungen ein. Das Wiederherstellen einer älteren Version ist zerstörungsfrei und lässt sich wie jede Bearbeitung rückgängig machen.
- Die Canvas wird mit der Konversation gespeichert, sodass Ihr Dokument Neuladevorgänge und Gerätewechsel übersteht.
- Text, den Sie vor Ihrer ersten Nachricht eingeben, wird als separater Canvas-Entwurf aufbewahrt: Er übersteht Neuladevorgänge, das Wechseln zu anderen Chats, das Schließen des Browser-Tabs und sogar einen Browserneustart und wird (mit geöffneter Canvas) in jedem neuen Chat wiederhergestellt. Er wird verworfen, sobald Ihre erste Nachricht einen Chat dafür erstellt (und kehrt zurück, wenn diese erste Runde fehlschlägt) oder wenn Sie die Canvas vor dem Senden leeren; bestehende Chats verbergen ihn, behalten ihn aber für den nächsten neuen Chat vor. Der Entwurf wird niemals geräteübergreifend synchronisiert.
- Exportieren Sie das Dokument als Markdown, PDF, Word oder Excel (ein Tabellenblatt pro Tabelle).

## Assistenten erstellen

![Assistenten-Erstellung](../assistant_creator.png)
Entwerfen Sie Assistenten, die wiederkehrende Anweisungen, Tonalität, Einschränkungen und Modelleinstellungen festlegen. Fügen Sie optional Startvorschläge, Folgeaktionen und Werkzeuge hinzu. Private Assistenten bleiben Ihre; Sie entscheiden, wann Sie sie breiter freigeben.

## Assistenten teilen

![Assistenten teilen](../share_assistants.png)
Teilen Sie Assistenten mit ausgewählten Teams oder einem breiteren Publikum. MUCGPT macht Verantwortlichkeit, Geltungsbereich und Konfiguration transparent, damit Kolleginnen und Kollegen verstehen, was ein Assistent tut, bevor sie sich auf ihn verlassen.

## Erweiterbare Werkzeuge

![Werkzeuge](../tools.png)
Assistenten können eingebaute und erweiterbare Werkzeuge nutzen. Beispiele:

- Zusammenfassung, um lange Texte zu kondensieren.
- Brainstorming, um Mindmaps zu erzeugen, die exportiert und verfeinert werden können.
- Leichte Sprache, um komplexe Texte in einfachere Sprache zu übersetzen.

Diese Beispiele sind illustrativ — die Plattform ist darauf ausgelegt, mit weiteren Werkzeugen zu wachsen, wenn sich organisatorische Anforderungen weiterentwickeln.

## AI Governance und Compliance-Prüfungen

Systemprompts von Assistenten können vor dem Speichern gegen konfigurierte Hochrisiko-Anwendungsfälle des EU AI Act geprüft werden. Bei aktivierter Rechtsprüfung leiten Hochrisiko-Feststellungen die unveränderliche Assistentenversion an eine Warteschlange für die Prüfung durch Administratoren oder die Rechtsabteilung weiter. Details zu Ablaufdiagrammen, Konfiguration, Verifikationsregeln und dem Lebenszyklus der Prüfung finden Sie im [Leitfaden zu AI Governance und Compliance-Prüfungen](ai-governance.md).

## Startseite

![Startseite](../startpage.png)
Ein fokussierter Einstieg, um Assistenten zu entdecken, zu jüngsten Arbeiten zurückzukehren und Tutorials zu öffnen.

## Modellauswahl

![Modelle](../models.png)
Wählen Sie aus verfügbaren Modellen und passen Sie die Kreativität an die Aufgabe an. Die Modellwahl ist für Nutzer transparent.

## Speech-to-Text (Beta)

Diktieren Sie direkt in die Chat-Eingabe: Sobald Speech-to-Text aktiviert ist, erscheint eine Mikrofonschaltfläche neben dem Eingabefeld. Der transkribierte Text wird an das bereits Getippte angehängt, sodass Tippen und Diktieren frei kombiniert werden können.

- **Läuft vollständig auf Ihrem Gerät.** Audio wird lokal in Ihrem Browser transkribiert — keine Mikrofoneingabe verlässt Ihr Gerät. Das entstehende Transkript wird in die Chat-Eingabe eingefügt und kann über die normale Chat-Anfrage übermittelt werden.
- **Ein bereitstellungsweites Modell.** Ihr Administrator wählt das Transkriptionsmodell aus (einschließlich Downloadgröße und unterstützter Sprachen); eine Modellwahl pro Nutzer gibt es nicht. Ist das Modell noch nicht heruntergeladen, bleibt die Mikrofonschaltfläche ausgegraut und bietet den Download an. Modelle werden einmal heruntergeladen und im Browser zwischengespeichert.
- **Die Sprache folgt der Oberflächensprache.** Deutsche Oberfläche → deutsche Transkription, mit automatischer Spracherkennung, wo das Modell sie unterstützt.
- **Sprachaktivitätserkennung.** Die Aufnahme stoppt automatisch nach einer Pause; Segmente werden transkribiert, während Sie sprechen.

Die Beispielbereitstellung wird mit **NVIDIA Parakeet Ultra** ausgeliefert — 25 Sprachen mit automatischer Erkennung (einschließlich Ukrainisch), Zeichensetzung und Groß-/Kleinschreibung, ausgeführt auf CPU/WASM. Die volle Modellpalette, aus der ein Administrator wählen kann (Whisper, Canary und die anderen Parakeet-Varianten), ist im [Leitfaden zu Modellen im Browser](operations/transcription.md#verfugbare-modelle) dokumentiert.

Die Funktion muss pro Bereitstellung aktiviert werden; fehlt die Mikrofonschaltfläche, hat Ihr Administrator sie noch nicht aktiviert.

## Tutorials

![Tutorials](../tutorials.png)
Geführte Beispiele und Tipps, damit Erstnutzer wie erfahrene Nutzer schnell Nutzen finden.

## Dark Mode und i18n

![Dark Mode & i18n](../darkmode_i18n.png)
Barrierefreie Oberfläche mit Dark-Mode-Unterstützung und Internationalisierung.

## Allgemeine Funktionen

Generierter Text in verschiedenen Formaten wird korrekt dargestellt. Derzeit unterstützte Formate:

- Markdown
- PLAIN HTML
- Mermaid-Diagramme eingebettet in Markdown-Codeblöcken
- Mathematische Formeln in LaTeX, eingeschlossen in `$$ ... $$`-Begrenzern
