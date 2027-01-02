import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { tutorialsTranslations } from "./i18n.tutorials";
import { documentLibraryTranslations } from "./i18n.documents";
import { mcpToolsTranslations } from "./i18n.mcp-tools";
import { greetingTranslations } from "./i18n.greetings";

i18n
    // pass the i18n instance to react-i18next.
    .use(initReactI18next)
    // init i18next
    // for all options read: https://www.i18next.com/overview/configuration-options
    .init({
        debug: true,
        fallbackLng: "DE",
        interpolation: {
            escapeValue: false // not needed for react as it escapes by default
        },
        resources: {
            DE: {
                translation: {
                    external_link: {
                        title: "Externe Verbindung öffnen?",
                        description: "Diese Verlinkung führt zu einer Website außerhalb der zugelassenen Domänen.",
                        stripped_params: "Hinweis: Die Parameter der Verlinkung wurden aus Sicherheitsgründen entfernt.",
                        stripped_params_detail: "(Alles nach „?“ sowie der Anker hinter „#“.)",
                        open: "Öffnen",
                        cancel: "Abbrechen",
                        allow_session: "Für diese URL nicht mehr fragen (diese Sitzung)"
                    },
                    document_library: documentLibraryTranslations.DE,
                    greetings: greetingTranslations.DE,
                    header: {
                        nutzungsbedingungen: "Nutzungsbedingungen",
                        create_assistant: "Assistent erstellen",
                        go_to_tutorials_aria: "Zu Tutorials und Anleitungen navigieren",
                        go_to_tutorials: "Tutorials"
                    },
                    keyboard_shortcuts: {
                        title: "Tastenkürzel",
                        new_chat: "Neuen Chat starten",
                        toggle_sidebar: "Seitenleiste öffnen oder schließen",
                        assistant_switcher: "Assistent wechseln (im leeren Chat)",
                        focus_composer: "Zum Eingabefeld springen",
                        show_overview: "Tastenkürzel anzeigen",
                        keys: {
                            ctrl: "Strg",
                            shift: "Umschalt",
                            space: "Leertaste",
                            escape: "Esc"
                        }
                    },
                    chat_header: {
                        free_chat: "Freier Chat",
                        switch_description: "Assistent wechseln",
                        new_chat_description: "Neuen Chat starten, frei oder mit Assistent",
                        picker_label: "Assistent auswählen",
                        search_placeholder: "Assistenten suchen",
                        recent: "Zuletzt genutzt",
                        own: "Eigene Assistenten",
                        subscribed: "Abonnierte Assistenten",
                        no_results: "Keine passenden Assistenten gefunden",
                        results_count_one: "1 Assistent gefunden",
                        results_count_other: "{{count}} Assistenten gefunden",
                        loading: "Assistenten werden geladen …",
                        load_error: "Assistenten konnten nicht geladen werden.",
                        discover_all: "Alle Assistenten entdecken",
                        restart_selection: "Neuer Chat",
                        hint: {
                            title: "Neu: Assistent direkt hier wählen",
                            text: "Hier wechselst du zwischen freiem Chat und deinen Assistenten. In einem laufenden Chat startest du damit einen neuen Chat.",
                            got_it: "Verstanden",
                            open_switcher: "Auswahl öffnen",
                            close: "Hinweis schließen"
                        }
                    },
                    app_sidebar: {
                        home: "Startseite",
                        assistants: "Assistenten",
                        new_chat: "Neuer Chat",
                        go_home: "Zur Startseite navigieren",
                        go_assistants: "Zur Assistenten-Übersicht navigieren",
                        start_new_chat: "Neuen Chat starten",
                        preferences_and_help: "Einstellungen und Hilfe",
                        open_navigation: "Seitenleiste öffnen",
                        close_navigation: "Seitenleiste schließen",
                        resize_navigation: "Navigation an der Kante umschalten",
                        legal_review: "Rechtliche Prüfung",
                        go_legal_review: "Rechtliche Prüfungen öffnen",
                        admin_assistants: "Alle Assistenten",
                        go_admin_assistants: "Alle Assistenten öffnen"
                    },
                    admin: {
                        legal_review: {
                            title: "Rechtliche Prüfungen",
                            subtitle: "Prüfen Sie Assistenten mit möglichen Hochrisiko-Anwendungsfällen.",
                            pending: "Prüfung ausstehend",
                            version: "Version {{version}}",
                            reason_label: "Entscheidungsnotiz",
                            reason_hint: "Dokumentieren Sie kurz die Grundlage Ihrer Entscheidung.",
                            approve: "Freigeben",
                            deactivate: "Deaktivieren",
                            empty: "Alle Assistenten sind geprüft.",
                            load_failed: "Die Prüfwarteschlange konnte nicht geladen werden.",
                            update_failed: "Die Prüfentscheidung konnte nicht gespeichert werden.",
                            conflict: "Der Assistent wurde inzwischen geändert. Die Warteschlange wurde aktualisiert."
                        },
                        assistants: {
                            title: "Alle Assistenten",
                            subtitle: "Überprüfen Sie Assistenten, deren Status, Zugriff und aktuelle Konfiguration.",
                            filters: "Assistenten filtern",
                            search_placeholder: "Assistenten nach Titel oder Beschreibung suchen",
                            all_states: "Alle Status",
                            state_active: "Aktiv",
                            state_pending: "Rechtliche Prüfung ausstehend",
                            state_inactive: "Inaktiv",
                            all_compliance: "Alle Compliance-Ergebnisse",
                            compliance_passed: "Prüfung bestanden",
                            compliance_high_risk: "Hochrisiko erkannt",
                            compliance_error: "Prüfung fehlgeschlagen",
                            compliance_not_checked: "Nicht geprüft",
                            all_access: "Alle Zugriffsarten",
                            access_private: "Privat",
                            access_public: "Öffentlich",
                            access_hierarchical: "Hierarchisch geteilt",
                            department_label: "Abteilung",
                            department_hint: "Berücksichtigt Assistenten dieser Abteilung und übergeordneter Einheiten.",
                            department_placeholder: "z. B. ITM",
                            sort_by: "Sortieren nach",
                            sort_order: "Sortierreihenfolge",
                            sort_updated: "Zuletzt aktualisiert",
                            sort_title: "Name",
                            sort_subscriptions: "Abonnements",
                            sort_desc: "Absteigend",
                            sort_asc: "Aufsteigend",
                            clear_filters: "Filter zurücksetzen",
                            load_failed: "Die Assistentenliste konnte nicht geladen werden.",
                            empty: "Keine Assistenten entsprechen den aktuellen Filtern.",
                            results: "Assistenten",
                            no_description: "Keine Beschreibung vorhanden.",
                            version: "Version {{version}}",
                            updated: "Aktualisiert {{date}}",
                            subscribers: "{{count}} Abonnements",
                            unknown_owner: "Unbekannte:r Ersteller:in",
                            hierarchy: "Freigegeben für",
                            open_legal_review: "Rechtliche Prüfung öffnen",
                            load_more: "Weitere Assistenten laden",
                            featured: "Empfohlen",
                            remove_featured: "Empfohlen entfernen",
                            mark_featured: "Als empfohlen markieren",
                            manage_owners: "Besitzer verwalten",
                            deactivate: "Deaktivieren",
                            reactivate: "Reaktivieren",
                            deactivate_title: "Assistent deaktivieren",
                            reactivate_title: "Assistent reaktivieren",
                            deactivate_message:
                                "„{{name}}“ kann danach von niemandem mehr für Chats verwendet werden. Chats, Abonnements und die Konfiguration bleiben erhalten.",
                            reactivate_message: "„{{name}}“ steht nach der Reaktivierung wieder gemäß seiner Freigabe zur Verfügung.",
                            state_reason_label: "Begründung",
                            state_reason_hint: "Die Begründung wird im Aktivitätsverlauf gespeichert und ist nur für Administratoren sichtbar.",
                            state_reason_required: "Bitte geben Sie eine Begründung an.",
                            state_update_failed: "Der Status konnte nicht geändert werden.",
                            state_update_conflict: "Der Assistent wurde inzwischen geändert. Die Liste wurde aktualisiert.",
                            owner_hint: "Fügen Sie Besitzer-IDs hinzu oder entfernen Sie sie. Mindestens ein Besitzer ist erforderlich.",
                            owner_id: "Besitzer-ID",
                            owner_id_hint: "Geben Sie eine Benutzer-ID ein und fügen Sie sie der Besitzerliste hinzu.",
                            add_owner: "Hinzufügen",
                            remove_owner: "Entfernen",
                            owner_required: "Mindestens ein Besitzer ist erforderlich.",
                            owner_directory_unavailable: "Keine LDAP-Details verfügbar.",
                            owners_update_failed: "Die Besitzer konnten nicht aktualisiert werden.",
                            audit_history: "Aktivitätsverlauf",
                            audit_actions: {
                                created: "Erstellt",
                                version_created: "Version erstellt",
                                owners_updated: "Besitzer aktualisiert",
                                admin_tags_updated: "Admin-Tags aktualisiert",
                                duplicated: "Dupliziert",
                                state_updated: "Status aktualisiert"
                            }
                        },
                        mcp_tools: mcpToolsTranslations.DE
                    },
                    empty_chat: {
                        recent_assistants: "Zuletzt genutzt",
                        recommended_assistants: "Empfohlene Assistenten",
                        all_assistants: "Alle Assistenten",
                        recommended_badge: "Empfohlen"
                    },
                    chat: {
                        prompt: "Stelle eine Frage oder lade ein Dokument hoch",
                        prompt_no_upload: "Stelle eine Frage",
                        answer_loading: "Erstelle Antwort",
                        activity_running_tool: "Nutze {{tool}}",
                        activity_steps_one: "1 Schritt",
                        activity_steps_other: "{{count}} Schritte",
                        activity_step_failed: "fehlgeschlagen",
                        activity_step_rejected: "abgelehnt",
                        activity_rejected_count: "{{count}} abgelehnt",
                        tool_approval_title: "MUCGPT möchte {{tool}} verwenden",
                        tool_approval_position: "{{current}} von {{total}}",
                        tool_approval_sent: "Diese Angaben werden gesendet",
                        tool_approval_classification_public: "{{tool}} ist nur für öffentliche Daten freigegeben",
                        tool_approval_classification_internal: "{{tool}} ist für interne Daten freigegeben, nicht für vertrauliche",
                        tool_approval_classification_confidential: "{{tool}} ist auch für vertrauliche Daten freigegeben",
                        tool_approval_approve: "Senden",
                        tool_approval_reject: "Nicht senden",
                        tool_approval_approve_label: "Anfrage an {{tool}} senden",
                        tool_approval_reject_label: "Anfrage an {{tool}} nicht senden",
                        image_show: "Bild anzeigen",
                        image_hide: "Nicht anzeigen",
                        image_load_failed:
                            "Das Bild konnte nicht angezeigt werden. Die Bild-Adresse ist möglicherweise aus Sicherheitsgründen gekürzt oder das Bild existiert dort nicht mehr.",
                        image_load_too_small: "Das Bild ist zu klein, um angezeigt zu werden.",
                        activity_failed_count: "{{count}} fehlgeschlagen",
                        activity_duration: "{{seconds}} s",
                        activity_evaluating: "Werte die Ergebnisse aus",
                        activity_thinking_stages: ["Denke nach", "Denke noch nach", "Das ist knifflig – gleich hab ich's"],
                        show_ag_ui_events: "AG-UI-Events anzeigen",
                        usage_context: "Auslastung",
                        usage_context_summary: "Auslastung: {{used}} / {{max}} Tokens ({{percent}}%)",
                        usage_context_summary_no_max: "Auslastung: {{used}} Tokens",
                        usage_cost: "Kosten (geschätzt): {{cost}}",
                        usage_help_context:
                            "Der Kontextspeicher enthält die letzten Nachrichten. Wenn er voll ist, kann MUCGPT keine neuen Nachrichten mehr annehmen, bis du einen neuen Chat startest.",
                        usage_help_context_warning_lead: "Der Kontext wird knapp.",
                        usage_help_context_warning_detail:
                            "Wenn er voll ist, kann MUCGPT keine neuen Nachrichten mehr annehmen, bis du einen neuen Chat startest.",
                        usage_nudge_warning_detail:
                            "Ein neuer Chat übernimmt den bisherigen Verlauf nicht. Du kannst auch einfach weiterschreiben, bis der Kontext voll ist. Danach kann MUCGPT keine neuen Nachrichten mehr annehmen.",
                        usage_help_context_critical_lead: "Der Kontext ist fast voll.",
                        usage_help_context_critical_detail: "Bald kann MUCGPT keine neuen Nachrichten mehr annehmen. Überlege, einen neuen Chat zu starten.",
                        usage_full_warning_lead: "Der Kontext ist voll.",
                        usage_full_warning_detail: "MUCGPT kann keine neuen Nachrichten mehr annehmen. Starte einen neuen Chat, um weiterzuschreiben.",
                        usage_nudge_title: "Dieser Chat wird sehr lang.",
                        usage_nudge_description: "MUCGPT kann frühere Inhalte bald nicht mehr berücksichtigen.",
                        usage_nudge_later: "Später",
                        usage_warning_title: "Dieser Chat ist sehr lang.",
                        usage_warning_description:
                            "Ein neuer Chat übernimmt den bisherigen Verlauf nicht, gibt MUCGPT aber wieder vollen Kontext für neue Nachrichten.",
                        usage_start_new_chat: "Neuen Chat starten",
                        usage_dismiss_warning: "Hinweis schließen",
                        follow_up_actions: {
                            shorter: "Kürzer",
                            longer: "Länger",
                            formal: "Förmlicher",
                            informal: "Informeller",
                            shorter_prompt:
                                "Formuliere deine letzte Nachricht zu einem neuen kürzeren Text, der den ursprünglichen Inhalt in einer kürzeren und prägnanteren Form wiedergibt. Dieser Text sollte die wichtigsten Informationen enthalten und das Verständnis des Lesers verbessern.",
                            longer_prompt:
                                "Formuliere deine letzte Nachricht zu einem neuen längeren Text, der den ursprünglichen Inhalt erweitert und mit mehr Details und Hintergrundinformationen versehen ist. Dieser Text sollte das Verständnis des Lesers vertiefen und eine umfassendere Perspektive auf das Thema bieten.",
                            formal_prompt:
                                "Formuliere deine letzte Nachricht zu einem neuen formellen Text, der den ursprünglichen Inhalt in einer akademischen Schreibweise präsentiert. Dieser Text sollte eine klare Struktur aufweisen, präzise und sachliche Ausdrucksweise verwenden und dem Leser ein professionelles Leseerlebnis bieten.",
                            informal_prompt:
                                "Formuliere deine letzte Nachricht zu einem neuen informelleren Text, der den ursprünglichen Inhalt in einer lockeren Schreibweise wiedergibt. Dieser Text soll dem Leser ein ungezwungenes Leseerlebnis bieten, indem er leicht verständliche Sprache und gegebenenfalls auch humorvolle Elemente verwendet."
                        }
                    },
                    canvas: {
                        toggle: "Canvas öffnen",
                        panel_title: "Canvas",
                        status_writing: "Agent schreibt…",
                        limit_warning: "Text zu lang: der ausgegraute Bereich wird nicht vom Agenten gelesen, bleibt aber im Chat gespeichert.",
                        limit_reject_blocked:
                            "Die Änderung konnte nicht verworfen werden. Kürze den Text außerhalb der markierten Änderungen und versuche es erneut.",
                        limit_persist_notice:
                            "Das Dokument übersteigt das Speichern-Limit. Es bleibt lesbar und exportierbar, aber der Agent bearbeitet es nicht — verkleinere den Inhalt, um die Bearbeitung wieder zu aktivieren.",
                        split_divider: "Canvas-Breite anpassen",
                        empty_state: "Leeres Canvas",
                        empty_state_hint: "Schreibe hier deinen Entwurf oder überlasse dem Agenten den ersten Text.",
                        context_menu: {
                            open: "Canvas-Aktionen",
                            insert_into_chat: "In Chat übernehmen",
                            agent_revise: "Agent soll das überarbeiten",
                            agent_revise_template: "Bitte überarbeite den folgenden markierten Text aus dem Canvas:\n\n{{selection}}"
                        },
                        review: {
                            pending_one: "1 Änderung zu prüfen",
                            pending_other: "{{count}} Änderungen zu prüfen",
                            hint: "Klicke neu markierten Text an, um die Änderung zu übernehmen. Durchgestrichenen entfernten Text anklicken, um ihn abzulehnen. Die Schaltflächen ✓ und ✕ an jeder Änderung erledigen dies auch per Tastatur. Nicht geprüfte Änderungen werden bei der nächsten Nachricht an den Assistenten automatisch übernommen.",
                            accept_all: "Alle übernehmen",
                            reject_all: "Alle ablehnen",
                            added_text: "Hinzugefügter Text:",
                            removed_text: "Entfernter Text:",
                            accept_new: "Neuen Text übernehmen",
                            keep_old: "Alten Text behalten",
                            remove_old: "Alten Text entfernen",
                            remove_new: "Neuen Text entfernen"
                        },
                        toolbar: {
                            label: "Canvas-Werkzeuge",
                            undo: "Rückgängig",
                            redo: "Wiederherstellen",
                            bold: "Fett",
                            italic: "Kursiv",
                            underline: "Unterstrichen",
                            heading_1: "Überschrift 1",
                            heading_2: "Überschrift 2",
                            heading_3: "Überschrift 3",
                            bullet_list: "Aufzählung",
                            ordered_list: "Nummerierte Liste",
                            insert_table: "Tabelle einfügen",
                            table_add_row_above: "Zeile oberhalb einfügen",
                            table_add_row_below: "Zeile unterhalb einfügen",
                            table_add_column_before: "Spalte davor einfügen",
                            table_add_column_after: "Spalte danach einfügen",
                            table_delete_row: "Zeile löschen",
                            table_delete_column: "Spalte löschen",
                            table_delete_table: "Tabelle löschen",
                            save_version: "Version speichern",
                            export: "Export",
                            export_md: "Markdown (.md)",
                            export_pdf: "PDF (.pdf)",
                            export_word: "Word (.docx)",
                            export_excel: "Excel (.xlsx)",
                            export_failed: "Export fehlgeschlagen",
                            export_started: "Export erstellt – '{{filename}}' wurde in deine Downloads gespeichert.",
                            export_failed_message: "Der Export nach {{target}} ist fehlgeschlagen. Bitte versuche es erneut.",
                            export_images_failed_title: "Einige Bilder fehlen im Export '{{filename}}'",
                            export_images_failed_intro: "Diese Bilder konnten nicht in den Export aufgenommen werden:",
                            export_images_failure_forbidden_one: "1 Bild durfte nicht automatisch heruntergeladen werden",
                            export_images_failure_forbidden_other: "{{count}} Bilder durften nicht automatisch heruntergeladen werden",
                            export_images_failure_unsupported_one: "1 Bild hat einen in diesem Export nicht unterstützten Dateityp",
                            export_images_failure_unsupported_other: "{{count}} Bilder haben einen in diesem Export nicht unterstützten Dateityp",
                            export_images_failure_too_large_one: "1 Bild ist für den Export zu groß",
                            export_images_failure_too_large_other: "{{count}} Bilder sind für den Export zu groß",
                            export_images_failure_error_one: "1 Bild-URL konnte wegen eines Fehlers nicht heruntergeladen werden",
                            export_images_failure_error_other: "{{count}} Bild-URLs konnten wegen eines Fehlers nicht heruntergeladen werden",
                            export_images_failure_load_failed_one: "1 Bild-URL konnte nicht geladen werden",
                            export_images_failure_load_failed_other: "{{count}} Bild-URLs konnten nicht geladen werden",
                            close: "Canvas schließen"
                        },
                        fragment: {
                            title: "Canvas",
                            copy: "In Canvas übernehmen",
                            copy_tooltip: "Öffnet den Canvas und ersetzt dessen Inhalt durch diesen Text"
                        },
                        versions: {
                            title: "Versionen",
                            manual_group: "Gespeicherte Versionen",
                            auto_group: "Verlauf",
                            restore: "Wiederherstellen",
                            close: "Versionen schließen",
                            diff_caption: "Unterschied zum aktuellen Text",
                            no_difference: "Kein Unterschied zum aktuellen Text",
                            empty: "Noch keine Versionen gespeichert.",
                            source_manual: "Manuell gespeichert",
                            source_agent: "Vor Agent-Änderung",
                            source_agent_result: "Nach Agent-Änderung",
                            source_restore: "Wiederhergestellt",
                            source_restore_before: "Vor Wiederherstellung",
                            source_autosave: "Automatische Sicherung",
                            source_cleared: "Geleert",
                            source_local: "Nur lokal (überschrieben)"
                        }
                    },
                    version: {
                        header: "Was gibt's Neues?",
                        added: "Neu",
                        fixed: "Fehler behoben",
                        changed: "Änderungen"
                    },
                    common: {
                        open_menu: "Menü öffnen",
                        close_menu: "Menü schließen",
                        info_link_button_label: "Weitere Informationen zu {{name}} (öffnet in neuem Tab)",
                        skip_to_content: "Zum Hauptinhalt springen",
                        main_navigation: "Hauptnavigation",
                        home_link: "Zur Startseite",
                        environment_label: "Umgebung: {{env}}",
                        footer_credit: "Made with ❤️ & ☕ by",
                        user_settings: "Benutzereinstellungen",
                        my_profile: "Mein Profil",
                        main_content: "Hauptinhalt",
                        settings: "Einstellungen",
                        language: "Sprache",
                        close: "Schließen",
                        messages: "Nachrichten",
                        starter_prompts: "Startvorschläge",
                        sidebar_show: "Sidebar anzeigen",
                        sidebar_hide: "Sidebar ausblenden",
                        cancel: "Abbrechen",
                        create: "Erstellen",
                        back: "Zurück",
                        ok: "OK",
                        next: "Weiter",
                        loading: "Lade Konfiguration...",
                        language_names: {
                            DE: "Deutsch",
                            EN: "Englisch",
                            BA: "Bairisch",
                            FR: "Französisch",
                            UK: "Ukrainisch"
                        },
                        edit: "Bearbeiten",
                        delete: "Löschen",
                        errors: {
                            config_not_loaded: "Konfiguration konnte nicht geladen werden.",
                            failed_to_load_config: "Fehler beim Laden der Konfiguration.",
                            configuration_error: "Konfigurationsfehler",
                            unauthorized_title: "Zugriff verweigert",
                            unauthorized_message: "Hallo {{name}}, Sie haben keine Berechtigung, auf diese Anwendung zuzugreifen.",
                            assistants_busy:
                                "Assistenten sind derzeit aufgrund hoher Anfragezahlen nicht verfügbar. Bitte versuchen Sie es in einigen Minuten erneut.",
                            unauthorized_link_text: "Zugriff beantragen ",
                            provider: {
                                details: "Details anzeigen",
                                details_title: "Fehlerdetails",
                                copy_details: "Details kopieren",
                                details_copied: "Kopiert",
                                details_copy_failed: "Kopieren fehlgeschlagen",
                                close_details: "Schließen",
                                unknown: "Im Chat ist ein Fehler aufgetreten. Bitte versuchen Sie es erneut.",
                                document_unavailable:
                                    "Mindestens ein angehängtes Dokument ist nicht mehr verfügbar. Prüfen Sie den Status Ihrer Dokumente unter „{{documents}}“.",
                                content_filter: "Die Antwort wurde vom Inhaltsfilter blockiert. Der Chat kann an dieser Stelle nicht fortgesetzt werden.",
                                rate_limited: "Der KI-Dienst ist derzeit stark ausgelastet. Bitte versuchen Sie es in Kürze erneut.",
                                authentication: "Die Anmeldung beim KI-Dienst ist fehlgeschlagen. Bitte wenden Sie sich an den Support.",
                                permission_denied: "MUCGPT darf dieses Modell nicht nutzen. Bitte wenden Sie sich an den Support.",
                                model_not_found: "Das ausgewählte Modell ist beim KI-Dienst nicht verfügbar. Bitte wählen Sie ein anderes Modell.",
                                context_length_exceeded:
                                    "Die Unterhaltung ist zu lang für dieses Modell. Beginnen Sie einen neuen Chat oder kürzen Sie die Nachricht.",
                                request_timeout: "Der KI-Dienst hat nicht rechtzeitig geantwortet. Bitte versuchen Sie es erneut.",
                                connection_error: "Der KI-Dienst ist derzeit nicht erreichbar. Bitte versuchen Sie es später erneut.",
                                server_error: "Der KI-Dienst meldet einen internen Fehler. Bitte versuchen Sie es später erneut."
                            }
                        }
                    },
                    components: {
                        table_renderer: {
                            download_csv: "Als CSV herunterladen",
                            table_aria_label: "Datentabelle"
                        },
                        assistant_chat: {
                            actions: "Aktionen",

                            load_assistant_failed: "Assistent konnte nicht geladen werden",
                            assistant_not_found: "Assistent wurde nicht gefunden",
                            load_assistant_failed_message: "Beim Laden des Assistenten ist ein Fehler aufgetreten",
                            load_chat_failed: "Chat konnte nicht geladen werden",
                            load_chat_failed_message: "Beim Laden des Chat-Verlaufs ist ein Fehler aufgetreten",

                            delete_assistant_success: "Assistent wurde gelöscht",
                            delete_assistant_success_message: "Der Assistent '{{title}}' wurde erfolgreich gelöscht",
                            delete_assistant_failed: "Assistent konnte nicht gelöscht werden",
                            delete_assistant_failed_message: "Beim Löschen des Assistenten ist ein Fehler aufgetreten",

                            update_assistant_success: "Assistent wurde aktualisiert",
                            update_assistant_success_message: "Der Assistent '{{title}}' wurde erfolgreich aktualisiert",
                            update_assistant_failed: "Assistent konnte nicht aktualisiert werden",
                            update_assistant_failed_message: "Beim Aktualisieren des Assistenten ist ein Fehler aufgetreten",

                            default_model_unavailable: "Standard-Modell nicht verfügbar",
                            default_model_unavailable_message:
                                "Das konfigurierte Standard-Modell '{{modelName}}' ist nicht mehr verfügbar. Bitte wählen Sie ein anderes Modell aus."
                        },
                        assistant_stats: {
                            title: "Assistenten-Statistiken",
                            visibility_label: "Sichtbarkeit:",
                            visibility_visible: "Sichtbar",
                            visibility_invisible: "Unsichtbar",
                            publication_label: "Veröffentlichung:",
                            publication_public: "Öffentlich",
                            publication_departments: "Sichtbar für {{count}} Abteilungen",
                            subscriptions_label: "Abonnements:",
                            version_label: "Version:"
                        },
                        not_subscribed_dialog: {
                            subscribe_title: "Assistent abonnieren",
                            subscribe_message: "Sie haben den Assistenten '{{assistantTitle}}' noch nicht abonniert. Möchten Sie ihn jetzt abonnieren?",
                            subscribe_info: "Durch das Abonnieren erhalten Sie Zugriff auf alle Funktionen dieses Assistenten.",
                            subscribe_button: "Abonnieren",
                            subscribe_success: "Erfolgreich abonniert",
                            subscribe_success_message: "Sie haben den Assistenten '{{assistantTitle}}' erfolgreich abonniert",
                            no_access_title: "Kein Zugriff",
                            no_access_message: "Sie haben keinen Zugriff auf den Assistenten '{{assistantTitle}}'.",
                            no_access_info: "Bitte wenden Sie sich an den Ersteller des Assistenten, um Zugriff zu erhalten."
                        },
                        department_dropdown: {
                            placeholder: "Suche Abteilung...",
                            no_matches: "Keine Treffer",
                            own_department_label: "(Ihre Abteilung)",
                            load_error: "Konnte Verzeichnis nicht laden",
                            collapse: "Einklappen",
                            expand: "Ausklappen",
                            me: "Ich",
                            loading: "Lädt...",
                            loading_short: "...",
                            clear_all: "Alle entfernen",
                            remove_department: "Abteilung {{name}} entfernen"
                        },
                        terms_of_use: {
                            label: "Nutzungsbedingungen",
                            acceptance_required: "Nutzungsbedingungen (Zustimmung erforderlich)",
                            accept: "Zustimmen"
                        },
                        versioninfo: {
                            label: "Version",
                            details: "Versionsdetails",
                            whats_new: "Was gibt's neues?"
                        },
                        feedback: {
                            aria_label: "Feedback per E-Mail senden",
                            label: "Feedback"
                        },
                        faqbutton: {
                            label: "Fragen & Antworten",
                            aria_label: "Fragen und Antworten öffnen"
                        },
                        announcements: {
                            info: "Hinweis",
                            warning: "Warnung",
                            dismiss_info: "Hinweis schließen",
                            dismiss_warning: "Warnung schließen"
                        },
                        incident_report_button: {
                            label: "Störung melden",
                            aria_label: "Störung melden"
                        },
                        feature_request_button: {
                            label: "Verbesserungswünsche",
                            aria_label: "Verbesserungswünsche"
                        },
                        theme_selector: {
                            label: "Design",
                            light: "Hell",
                            dark: "Dunkel",
                            system: "System"
                        },
                        sumlength: {
                            sentences: "Zwei Sätze",
                            bullets: "Fünf Stichpunkte",
                            quarter: "1/4 der Länge"
                        },
                        answererror: {
                            retry: "Wiederholen"
                        },
                        answer: {
                            regenerate: "Antwort regenerieren",
                            copy: "Antwort kopieren",
                            unformat: "Unformatierte Antwort"
                        },
                        mermaid: {
                            download: "Diagramm herunterladen",
                            render: "Zeichne Diagramm...",
                            error: "Das Diagramm kann leider nicht dargestellt werden, da es Fehler enthält.",
                            zoomIn: "Vergrößern",
                            zoomOut: "Verkleinern",
                            resetZoom: "Zoom zurücksetzen",
                            panHint: "Ziehen zum Verschieben • Strg/Cmd+Mausrad zum Zoomen • Doppelklick zum Zurücksetzen",
                            zoomHint: "Strg+Mausrad zum Zoomen • Doppelklick zum Anpassen"
                        },
                        drawio: {
                            download: "Diagramm herunterladen",
                            render: "Zeichne Diagramm...",
                            error: "Das draw.io-Diagramm kann leider nicht dargestellt werden, da es Fehler enthält.",
                            charactersWritten: "Zeichen geschrieben"
                        },
                        mindmap: {
                            download: "Herunterladen",
                            reset: "Ansicht zurücksetzen",
                            source: "Datenansicht",
                            mindmap: "Mindmap-Ansicht",
                            exitFullscreen: "Beenden der Vollbildansicht",
                            fullscreen: "Vollbildansicht",
                            loading: "Mindmap wird geladen...",
                            errors: {
                                insufficientContent: "Zu wenig Inhalt für eine Mindmap",
                                transformationError: "Mindmap konnte nicht erstellt werden"
                            }
                        },
                        sumanswer: {
                            header: "Einzigartige Aspekte/Entitäten:",
                            alternative: "Zusammenfassung",
                            copy: "Zusammenfassung kopieren"
                        },
                        questioninput: {
                            tokensused: "Token verbraucht",
                            limit: ". Ältere Eingaben werden bei der Generierung nicht berücksichtigt!",
                            errorhint: "MUCGPT kann Fehler machen. Überprüfe wichtige Informationen.",
                            high_risk_hint: "Die Nutzung für <tutorial>Hochrisiko-Zwecke</tutorial> nach der KI-Verordnung ist nicht erlaubt.",
                            toolsselectorbutton_tooltip: "Werkzeuge auswählen",
                            tool_header: "Zusätzliche Werkzeuge wählen:",
                            send_question: "Frage senden",
                            tools: "Werkzeuge",
                            active_tools: "Aktive Werkzeuge: {{tools}}",
                            assistant_tools_section: "Vom Assistenten vorgegeben",
                            optional_tools_section: "Weitere Werkzeuge"
                        },
                        microphonebutton: {
                            record: "Spracheingabe starten",
                            stop: "Aufnahme beenden",
                            transcribing: "Transkribiere...",
                            loading_model: "Modell wird geladen..."
                        },
                        transcription: {
                            beta: "Beta",
                            setup_tooltip: "Sprachmodell herunterladen",
                            download: "Modell herunterladen",
                            retry: "Erneut versuchen",
                            redownload: "Neu herunterladen",
                            cancel_download: "Download abbrechen",
                            downloading: "Modell wird heruntergeladen ({{progress}} %{{mb}})",
                            loading: "Sprachmodell wird geladen …",
                            load_timeout: "Sprachmodell konnte nicht geladen werden (Zeitüberschreitung).",
                            not_downloaded_hint: "Läuft lokal im Browser · einmaliger Download nötig",
                            unverified:
                                "Das Sprachmodell ist bereits vorhanden, konnte aber nicht geladen werden. Der Zwischenspeicher könnte beschädigt sein.",
                            webgpu_only_error: "Dieses Modell erfordert WebGPU, das in deinem Browser nicht verfügbar ist.",
                            language_unsupported: "Die ausgewählte Sprache wird von diesem Sprachmodell nicht unterstützt.",
                            size_hint: "Größe: {{size}}",
                            delete_model: "Modell löschen"
                        },
                        suminput: {
                            tokensused: "Token verbraucht",
                            limit: ". Ältere Eingaben werden bei der Generierung nicht berücksichtigt!",
                            removedocument: "Dokument löschen"
                        },
                        assistantsettingsdrawer: {
                            expand: "Ansicht erweitern",
                            collapse: "Ansicht einklappen",
                            delete: "Assistent löschen",
                            edit: "Assistent bearbeiten",
                            finish_edit: "Bearbeitung abschließen",
                            show_configurations: "Konfigurationen anzeigen",
                            close_configurations: "Konfigurationen schließen",
                            "unpublish-button": "Veröffentlichung aufheben",
                            "remove-assistant": "Assistent entfernen",
                            publish: "Veröffentlichen",
                            unpublish: "Nicht mehr veröffentlichen",
                            export: "Exportieren",
                            export_failed: "Der Assistent konnte nicht exportiert werden",
                            deleted_warning: "Dieser Assistent wurde aus der Community gelöscht und ist nicht mehr verfügbar."
                        },
                        answericon: {
                            label: "MUCGPT Nachricht"
                        },
                        usericon: {
                            label: "Deine Nachricht"
                        },
                        example: {
                            label: "Beispiel"
                        },
                        deleteMessage: {
                            label: "Nachricht zurückziehen"
                        },
                        user_message: {
                            show_more: "Mehr anzeigen",
                            show_less: "Weniger anzeigen"
                        },
                        follow_up_action: {
                            name: "Vorgeschlagene Antworten"
                        },
                        history: {
                            history: "Historie",
                            recents_label: "Letzte Unterhaltungen",
                            newchat: "Gib dem Chat einen neuen Namen:",
                            options: "Chat-Optionen",
                            rename: "Chat umbenennen",
                            delete: "Chat löschen",
                            delete_confirm_title: "Chat „{{name}}“ löschen?",
                            delete_confirm_message: "Der gesamte Verlauf wird dauerhaft entfernt. Das kann nicht rückgängig gemacht werden.",
                            delete_success_title: "Chat gelöscht",
                            delete_success_message: '"{{name}}" wurde gelöscht.',
                            delete_chats_success_title: "Chats gelöscht",
                            delete_chats_success_message: "Die Chats des Assistenten wurden gelöscht.",
                            delete_failed_title: "Chat konnte nicht gelöscht werden",
                            delete_failed_message: '"{{name}}" konnte nicht gelöscht werden. Bitte versuchen Sie es erneut.',
                            rename_failed_title: "Chat konnte nicht umbenannt werden",
                            rename_failed_message: "Der Chat konnte nicht umbenannt werden. Bitte versuchen Sie es erneut.",
                            favorite_failed_title: "Chat konnte nicht aktualisiert werden",
                            favorite_failed_message: "Die Pin-Einstellung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
                            pin_chat: "Chat anpinnen",
                            unpin_chat: "Chat nicht mehr anpinnen",
                            loading: "Historie wird geladen",
                            empty: "Keine Chats vorhanden",
                            empty_assistant: "Keine Chats mit diesem Assistenten",
                            all_chats: "Alle",
                            current_assistant: "Dieser Assistent",
                            unnamed_chat: "Unbenannter Chat",
                            show_history: "Historie anzeigen"
                        },
                        add_assistant_button: {
                            add_assistant: "Neu erstellen"
                        },
                        import_assistant: {
                            import: "Importieren",
                            import_error: "Import fehlgeschlagen",
                            import_failed: "Die Datei konnte nicht importiert werden",
                            unsupported_filename:
                                "Nur Dateien mit genau einer Dateiendung .json können importiert werden. Dateien wie assistant.exe.json sind nicht erlaubt.",
                            malformed_json: "Die Datei enthält kein gültiges JSON. Exportiere den Assistenten erneut und versuche es noch einmal.",
                            invalid_structure:
                                "Die JSON-Datei ist gültig, enthält aber keinen unterstützten Assistenten-Export. Erforderliche Daten fehlen oder haben ein ungültiges Format.",
                            import_invalid_format: "Ungültiges Dateiformat. Die Datei muss einen Titel und System-Prompt enthalten.",
                            draft_exists_title: "Vorhandenen Entwurf überschreiben?",
                            draft_exists_message:
                                "Du hast bereits einen ungespeicherten Assistenten-Entwurf. Beim Importieren wird dieser Entwurf überschrieben.",
                            draft_exists_overwrite: "Überschreiben",
                            draft_exists_open: "Vorhandenen Entwurf öffnen"
                        },
                        assistant_preview: {
                            title: "Vorschau-Chat",
                            welcome: "Teste deinen Assistenten hier. Diese Unterhaltung wird nicht gespeichert.",
                            reset: "Chat leeren",
                            resize: "Vorschau-Breite anpassen",
                            hide: "Vorschau ausblenden",
                            show: "Vorschau anzeigen"
                        },
                        assistant_editor: {
                            // Page titles (differ between create and edit)
                            create_title: "Assistent erstellen",
                            edit_title: "Assistent bearbeiten",
                            page_helper_create:
                                "Erstellen Sie einen Assistenten für einen klaren Anwendungsfall. Legen Sie fest, was er tun soll, wie er sich verhält und welche Werkzeuge er nutzen darf.",
                            page_helper_edit:
                                "Bearbeiten Sie Aufgabe, Verhalten und Werkzeuge dieses Assistenten. Änderungen gelten für künftige Unterhaltungen.",
                            builder_main_label: "Assistent konfigurieren",
                            action_status_required_open: "Pflichtfelder offen",
                            action_status_ready_create: "Bereit zum Erstellen",
                            action_status_ready_save: "Bereit zum Speichern",
                            action_status_read_only: "Nur lesbar",
                            pending_review_notice:
                                "Dieser Assistent wird derzeit gemäß EU-AI-ACT rechtlich geprüft. Er kann weiterhin vom Ersteller oder der Erstellerin bearbeitet werden, steht jedoch bis zum Abschluss der Prüfung nicht zum Chatten zur Verfügung.",
                            inactive_notice: "Dieser Assistent wurde von Administratoren deaktiviert und kann momentan nicht zum Chatten verwendet werden.",
                            // Create-only: Mode selector
                            subtitle_mode_select: "Wähle, wie du starten möchtest",
                            create_manually: "Manuell erstellen",
                            create_manually_description: "Starte von Grund auf. Definiere Werkzeuge, Verhalten und Prompts selbst.",
                            create_manually_hint: "Für volle Kontrolle von Anfang an",
                            generate_with_mucgpt: "Mit MUCGPT generieren",
                            generate_with_mucgpt_description: "Beschreibe deine Anforderungen und lass MUCGPT die Konfiguration generieren.",
                            generate_with_mucgpt_hint: "Für einen schnellen ersten Entwurf",
                            recommended: "Empfohlen",

                            // Create-only: AI description input
                            subtitle_ai_input: "Beschreibe deinen Assistenten und erstelle einen ersten Entwurf",
                            ai_input_label: "Was soll dein Assistent tun?",
                            ai_input_placeholder: "Zum Beispiel: Der Assistent übersetzt den eingegebenen Text ins Englische.",
                            try_example: "BEISPIEL AUSPROBIEREN:",
                            generate_button: "Assistent generieren",
                            generating: "Generiere...",
                            description_required: "Bitte geben Sie eine Beschreibung ein, damit MUCGPT den Assistenten generieren kann",
                            example_one: "Sprache übersetzen",
                            example_two: "Email schreiben",
                            example_three: "Synonyme finden",
                            create_example_one: "Englisch Übersetzer: Der Assistent übersetzt den eingegebenen Text ins Englische.",
                            create_example_two:
                                "Der Assistent ist ein Mitarbeiter der Stadt München und antwortet höflich sowie individuell auf die eingehenden E-Mails.",
                            create_example_three:
                                "Der Assistent erstellt für das eingegebene Wort oder den eingegebenen Satz zehn verschiedene Umformulierungen oder Synonyme.",

                            // Shared field labels
                            title: "Titel",
                            title_placeholder: "Zum Beispiel: Englisch Übersetzer",
                            description: "Beschreibung",
                            description_placeholder: "Zum Beispiel: Der Assistent übersetzt den eingegebenen Text ins Englische.",
                            info_link: "Weiterführender Link",
                            info_link_placeholder: "https://wiki.beispiel.de/mein-assistent",
                            info_link_description: "Externe Seite mit weiteren Informationen zu diesem Assistenten, z. B. ein Team-Wiki oder ein Handbuch.",
                            info_link_invalid: "Bitte geben Sie eine gültige https-URL ein.",
                            default_assistant_title: "Assistent",
                            default_assistant_description: "Assistent",
                            system_prompt: "System-Prompt",
                            system_prompt_description:
                                "Die Grundanweisung für den Assistenten. Sie legt seine Rolle, Aufgaben und Verhaltensregeln für Antworten fest.",
                            system_prompt_locked_during_check: "Der System-Prompt ist gesperrt, solange die Prüfung läuft.",
                            prompt_placeholder:
                                "Du bist ein Assistent für E-Mails.\n\nAufgabe:\nSchreibe kurze und höfliche Entwürfe.\n\nRegeln:\n- Verwende die Höflichkeitsform (Sie).\n- Fasse dich kurz.",

                            // Settings section headers
                            section_basic: "Grundlegende Informationen",
                            section_instructions: "Instruktionen",
                            section_behaviour: "Modell & Generierung",
                            section_tools: "Werkzeuge",
                            section_conversation_options: "Unterhaltungsoptionen",
                            section_access: "Zugriff & Sichtbarkeit",
                            section_review: "Einhaltung des Hochrisiko-Verbots",

                            // Review section
                            review_confirmation_label:
                                "Ich bestätige, dass dieser Assistent nicht für einen in MUCGPT unzulässigen Hochrisiko-Zweck eingesetzt werden soll.",
                            review_required_hint: "Diese Bestätigung ist erforderlich, um den Assistenten zu erstellen oder zu speichern.",
                            review_intro_description:
                                "Hochrisiko-KI-Systeme sind nach der Verordnung über künstliche Intelligenz (KI-Verordnung) der Europäischen Union zwar nicht verboten, aber streng reguliert. Die Einhaltung der entsprechenden gesetzlichen Verpflichtungen ist in MUCGPT nicht umsetzbar. Daher ist es nach den {{termsLink}} nicht erlaubt, MUCGPT für Hochrisiko-Zwecke zu verwenden.",
                            review_terms_link: "Nutzungsbedingungen",
                            review_intro_description_2:
                                "Die KI-Verordnung stuft KI-Systeme unter anderem dann als Hochrisiko-KI-Systeme ein, wenn sie bestimmungsgemäß einem der in Anhang III KI-Verordnung aufgeführten Verwendungszwecke dienen sollen und ein erhebliches Risiko der Beeinträchtigung der Gesundheit, Sicherheit oder Grundrechte natürlicher Personen bergen.",
                            review_check_title: "Anweisungen prüfen",
                            review_check_description: "Prüfen Sie den Systemprompt des Assistenten auf mögliche Hochrisiko-Zwecke.",
                            review_check_learn_more: "Mehr über Hochrisiko-Zwecke erfahren",
                            review_check_supplement:
                                "Die Prüfung dient nur einer ersten ungefähren Orientierung, kann aber nicht die menschliche juristische Prüfung ersetzen. Bitte wenden Sie sich im Zweifelsfall an die für Ihren Bereich zuständige Rechtsabteilung oder sehen von dem Absenden des Prompts bzw. der Erstellung des Assistenten ab.",
                            review_check_start: "Prüfung starten",
                            review_check_recheck: "Erneut prüfen",
                            review_check_running: "Prüfung läuft...",
                            review_result_passed_title: "Alle Prüfungen bestanden",
                            review_result_passed_description:
                                "Es wurden keine Hinweise auf einen Hochrisiko-Zweck gefunden. Die Prüfung dient nur zur Orientierung. Bitte bestätigen Sie abschließend, dass der Assistent für keinen unzulässigen Hochrisiko-Zweck eingesetzt wird.",
                            review_result_warning_title: "Hinweis auf einen möglichen Hochrisiko-Zweck.",
                            review_result_warning_guidance:
                                "Bitte prüfen Sie den Systemprompt und ändern sie diesen gegebenfalls, so dass kein unzulässiger Hochrisiko-Zweck verfolgt wird.",
                            review_result_error_title: "Prüfung fehlgeschlagen",
                            review_result_error_description:
                                "Die Prüfung konnte nicht durchgeführt werden. Speichern ist erst nach einer erfolgreichen erneuten Prüfung möglich.",
                            review_result_outdated_title: "Ergebnis nicht mehr aktuell",
                            review_result_outdated_description:
                                "Der System-Prompt wurde nach dieser Prüfung geändert. Die Hinweise beziehen sich auf die vorherige Fassung. Starten Sie die Prüfung erneut, um ein aktuelles Ergebnis zu erhalten.",
                            review_confirmation_label_high_risk:
                                "Ich habe die Hinweise geprüft und bestätige, dass dieser Assistent nicht für einen in MUCGPT unzulässigen Hochrisiko-Zweck eingesetzt werden soll.",
                            review_category_migration_asylum_border: "Migration, Asyl und Grenzkontrolle",
                            review_category_public_services_access:
                                "Zugänglichkeit und Inanspruchnahme (grundlegender privater - nachfolgend ausgeklammert - und) grundlegender öffentlicher Dienste und Leistungen",
                            review_category_hr_employment: "Beschäftigung, Personalmanagement und Zugang zur Selbständigkeit",
                            review_category_education: "Allgemeine und berufliche Bildung",

                            // Advanced settings fields
                            creativity: "Antwortstil",
                            creativity_placeholder: "Wählen Sie einen Antwortstil...",
                            creativity_low: "Präzise",
                            creativity_medium: "Ausgewogen",
                            creativity_high: "Ideenreich",
                            creativity_description: "Legt fest, wie der Assistent formuliert.",
                            creativity_low_description: "Kurze, klare Antworten mit Fokus auf Fakten und Vorgaben.",
                            creativity_medium_description: "Verlässliche Antworten mit etwas Spielraum für bessere Formulierungen und Struktur.",
                            creativity_high_description:
                                "Mehr Vorschläge, Varianten und alternative Formulierungen, hält sich aber weniger strikt an Anweisungen.",
                            default_model: "Festgelegtes Modell",
                            default_model_description: "Dieses Modell wird für alle Unterhaltungen verwendet. Nutzer können kein anderes Modell auswählen.",
                            default_model_placeholder: "Wählen Sie ein Modell aus...",
                            no_default_model: "Im Chat wählbar",
                            no_default_model_description:
                                "Nutzer können im Chat frei aus allen aktuell verfügbaren Modellen wählen. Die Auswahl ist nicht auf ein Modell beschränkt.",
                            departments: "Abteilungen",
                            departments_info:
                                "Dies sind die Abteilungen, die Zugriff auf den Assistenten haben. Alle Abteilungen in der Hierarchie unter den ausgewählten Abteilungen haben ebenfalls Zugriff.",

                            // Follow-up actions
                            follow_up_actions: "Folgeaktionen",
                            follow_up_actions_description: "Aktionen, die nach einer Antwort als nächster Schritt angeboten werden.",
                            follow_up_action_label_placeholder: "z. B. Kürzer formulieren",
                            follow_up_action_display_text: "Anzeigetext",
                            follow_up_action_prompt: "Prompt",
                            follow_up_action_untitled: "Neue Folgeaktion",
                            finish_follow_up_action_edit: "Fertig",
                            follow_up_action_text_placeholder: "z. B. Formuliere die letzte Antwort kürzer und behalte die wichtigsten Punkte bei.",
                            add_follow_up_action: "Hinzufügen",
                            follow_up_actions_empty_title: "Keine Folgeaktionen",
                            follow_up_actions_empty_description:
                                "Fügen Sie Aktionen hinzu, die nach einer Antwort angeboten werden, zum Beispiel kürzen oder vereinfachen.",

                            // Starter prompts
                            starter_prompts: "Startvorschläge",
                            starter_prompts_description: "Typische Aufgaben, die beim Öffnen des Assistenten angezeigt werden.",
                            starter_prompt_display_text: "Anzeigetext",
                            starter_prompt_prompt: "Prompt",
                            starter_prompt_untitled: "Neuer Startvorschlag",
                            finish_starter_prompt_edit: "Fertig",
                            starter_prompt_text_placeholder: "z. B. E-Mail an Bürgerin formulieren",
                            starter_prompt_value_placeholder:
                                "z. B. Formuliere eine freundliche und verständliche E-Mail an eine Bürgerin, die nach dem Bearbeitungsstand ihres Antrags fragt. Erkläre, dass die Prüfung noch läuft, nenne keine konkreten Fristen und biete an, fehlende Unterlagen nachzureichen.",
                            add_starter_prompt: "Hinzufügen",
                            starter_prompts_empty_title: "Keine Startvorschläge",
                            starter_prompts_empty_description: "Fügen Sie typische Aufgaben hinzu, damit Nutzer schneller ins Gespräch kommen.",

                            // DnD / list controls
                            drag_to_reorder: "Ziehen zum Neu-Anordnen",
                            dnd_aria_label: "Element {{position}} von {{total}} neu anordnen",
                            move_up: "Nach oben",
                            move_down: "Nach unten",
                            remove: "Entfernen",

                            // Save feedback
                            save: "Speichern",
                            saved_successfully: "Erfolgreich gespeichert!",
                            assistant_saved_description: "Der Assistent {{assistantName}} wurde erfolgreich gespeichert.",
                            assistant_saved_success: "Assistent erfolgreich gespeichert!",
                            assistant_saved_message: 'Ihr Assistent "{{title}}" wurde erfolgreich erstellt und gespeichert.',

                            // Error messages
                            assistant_creation_failed: "Assistent konnte nicht erstellt werden",
                            save_config_failed: "Speichern der Assistenten-Konfiguration fehlgeschlagen",
                            assistant_save_failed: "Speichern des Assistenten fehlgeschlagen",
                            compliance_not_persisted_title: "Assistent gespeichert, Prüfungsergebnis nicht gespeichert",
                            compliance_not_persisted_message:
                                "Das letzte Prüfergebnis konnte serverseitig nicht verifiziert werden und wurde daher nicht mitgespeichert. Der Assistent wurde trotzdem gespeichert.",
                            compliance_verification_failed_actionable:
                                "Die Compliance-Prüfung konnte nicht serverseitig verifiziert werden. Bitte starten Sie die Prüfung erneut und speichern Sie erst nach erfolgreicher Prüfung. Wenn das Problem bestehen bleibt, kontaktieren Sie die Administration.",
                            assistant_generated_success: "Assistent erfolgreich generiert!",
                            assistant_generated_message: "Die Konfiguration Ihres Assistenten wurde generiert. Sie können sie jetzt überprüfen und anpassen.",
                            assistant_generation_failed: "Generierung der Assistenten-Konfiguration fehlgeschlagen",

                            // Discard confirmation
                            discard_title: "Änderungen verwerfen?",
                            discard_message: "Deine ungespeicherten Änderungen gehen verloren.",
                            discard_confirm_label: "Verwerfen",
                            discard_cancel_label: "Weiter bearbeiten"
                        },
                        expandable_textarea: {
                            default_title: "Bearbeiten"
                        },
                        publish_assistant_dialog: {
                            title: "Assistent veröffentlichen",
                            version: "Version",
                            assistant_info_title: "Unbenannter Assistent",
                            assistant_info_description: "Keine Beschreibung verfügbar",
                            important_info_title: "Wichtige Hinweise",
                            important_info_items: {
                                item1: "Der Assistent wird entsprechend Ihrer Auswahl verfügbar gemacht",
                                item2: "Veröffentlichte Assistenten können von den berechtigten Nutzern verwendet werden",
                                item3: "Die Veröffentlichung kann später geändert oder zurückgenommen werden"
                            },
                            publication_options_title: "Veröffentlichungsoptionen",
                            visibility_public: "Öffentlich sichtbar",
                            visibility_private: "Privat (nur über Link)",
                            visibility_public_description: "Assistent erscheint in der öffentlichen Assistent-Liste",
                            visibility_private_description: "Assistent ist nur über den direkten Link erreichbar",
                            direct_link_label: "Direkter Assistent-Link:",
                            copy_link_tooltip: "Link in Zwischenablage kopieren",
                            copy_link_aria: "Link kopieren",
                            departments_title: "Veröffentlichen für Abteilungen",
                            departments_description: "Wählen Sie die Abteilungen aus, für die der Assistent verfügbar sein soll:",
                            no_departments_selected:
                                "Keine Abteilungen ausgewählt – die Veröffentlichung wird verhindert, bis mindestens eine Abteilung ausgewählt wurde.",
                            cancel: "Abbrechen",
                            confirm: "Bestätigen",
                            publishing: "Veröffentliche...",
                            done: "Fertig",
                            publish_assistant_success: "Assistent erfolgreich veröffentlicht",
                            publish_assistant_success_message: "Der Assistent '{{title}}' wurde erfolgreich veröffentlicht"
                        },
                        search_assistant_button: {
                            search_assistants: "Assistenten suchen"
                        },
                        community_assistants: {
                            title: "Community Assistenten",
                            about: "Über", // Deutsch
                            search: "Assistenten nach Titel oder Beschreibung suchen.",
                            filter_by_tag: "Nach Tag filtern",
                            filter_all: "Community",
                            filter_yours: "Eigene",
                            filter_subscribed: "Abonniert",
                            my_assistants: "Meine Assistenten",
                            discover_community: "Community entdecken",
                            filter_my_all: "Alle",
                            filter_created_short: "Erstellt",
                            metadata_you: "Du",
                            owner_details: "Besitzer",
                            pending_review_badge: "Ausstehend",
                            inactive_badge: "Deaktiviert",
                            featured_badge: "Empfohlen",
                            pending_review_title: "Rechtliche Prüfung ausstehend",
                            pending_review_hint: "Dieser Assistent ist bis zum Abschluss der rechtlichen Prüfung für Chats deaktiviert.",
                            inactive_title: "Assistent deaktiviert",
                            inactive_hint: "Dieser Assistent ist derzeit für Chats deaktiviert.",
                            private_label: "Privat",
                            show_details: "Details anzeigen",
                            show_more_personal_assistants: "Mehr persönliche Assistenten anzeigen",
                            empty_search_title: "Keine passenden Assistenten gefunden",
                            empty_search_description: "Prüfen Sie den Suchbegriff oder setzen Sie die Suche zurück.",
                            empty_search_reset: "Suche zurücksetzen",
                            empty_my_title: "Ihre Bibliothek ist noch leer",
                            empty_my_description: "Erstellen Sie einen Assistenten für Aufgaben, die regelmäßig wiederkommen.",
                            empty_community_title: "Noch keine Community-Assistenten verfügbar",
                            empty_community_description: "Veröffentlichte Assistenten erscheinen hier, sobald sie mit der Organisation geteilt wurden.",
                            empty_create_own: "Eigenen Assistenten erstellen",
                            system_prompt_copy: "System-Prompt kopieren",
                            system_prompt_copied: "Kopiert",
                            show_more: "Mehr anzeigen",
                            show_more_count_one: "{{count}} weiteren anzeigen",
                            show_more_count_other: "{{count}} weitere anzeigen",
                            show_less: "Weniger anzeigen",
                            section_in_chat: "Im Chat",
                            section_configuration: "Konfiguration",
                            section_about: "Über diesen Assistenten",
                            visibility: "Sichtbarkeit",
                            share_link_copy: "Link zum Teilen kopieren",
                            share_link_copied: "Link kopiert",
                            share_link_copy_failed: "Link konnte nicht kopiert werden",
                            created_by: "Erstellt von",
                            subscribers: "Abonnent:innen",
                            responsible: "Verantwortliche",
                            version: "Version",
                            last_updated: "Zuletzt geändert",
                            sort_by: "Sortieren nach",
                            sort_title: "Name",
                            sort_last_used: "Zuletzt benutzt",
                            sort_updated: "Zuletzt aktualisiert",
                            sort_subscriptions: "Abonnements",
                            sort_popular: "Beliebteste",
                            sort_by_tooltip: "Sortierung der Assistenten ändern",
                            save: "Assistent speichern",

                            departments: "Zugelassene Bereiche",
                            departments_description: "Dieser Assistent ist für folgende Organisationseinheiten freigegeben:",
                            department_single: "Bereich",
                            departments_plural: "Bereiche",
                            public_access: "Öffentlich",
                            description: "Beschreibung",
                            tools: "Werkzeuge",
                            tool_single: "Werkzeug",
                            tools_plural: "Werkzeuge",
                            no_assistants_found: "Keine Assistenten gefunden, die Ihren Kriterien entsprechen.",
                            back_to_search: "Zurück zur Suche",
                            already_saved: "Bereits gespeichert",
                            assistant_already_saved: "Assistent ist bereits gespeichert!",
                            subscribe_success_title: "Assistent {{title}} erfolgreich abonniert",
                            subscribe_success_message: "Du hast den Assistenten erfolgreich abonniert.",
                            subscribe_failed_title: "Fehler beim Abonnieren des Assistenten {{title}}",
                            subscribe_failed_default: "Beim Abonnieren des Assistenten ist ein Fehler aufgetreten. Bitte versuche es erneut.",
                            times_subscribed: "mal abonniert",
                            owned_assistant: "Eigener Assistent",
                            subscribed_assistant: "Abonniert",
                            unsubscribe: "Abonnement entfernen",
                            unsubscribe_confirm_title: "Abonnement für „{{title}}“ entfernen?",
                            unsubscribe_confirm_message:
                                "Du kannst die Chats mit diesem Assistenten behalten oder zusammen mit dem Abonnement löschen. Gelöschte Chats können nicht wiederhergestellt werden.",
                            unsubscribe_and_delete_chats_action: "Abonnement und Chats löschen",
                            unsubscribe_success_title: "Abonnement entfernt",
                            unsubscribe_success_message: "Das Abonnement für „{{title}}“ wurde entfernt.",
                            unsubscribe_delete_chats_success_message: "Das Abonnement für „{{title}}“ wurde entfernt und seine Chats wurden gelöscht.",
                            unsubscribe_failed_title: "Abonnement konnte nicht entfernt werden",
                            unsubscribe_failed_message: "Beim Entfernen des Abonnements ist ein Fehler aufgetreten.",
                            unsubscribe_delete_chats_failed_title: "Chats konnten nicht gelöscht werden",
                            unsubscribe_delete_chats_failed_message:
                                "Das Abonnement wurde entfernt. Die Chats findest du weiterhin in der Seitenleiste unter „Letzte Unterhaltungen“ und kannst sie dort löschen.",
                            unsubscribed_state_title: "Assistent nicht abonniert",
                            unsubscribed_state_hint:
                                "Dein Chatverlauf bleibt erhalten und kann eingesehen werden. Abonniere den Assistenten erneut, um ihn weiterzuverwenden.",
                            revoked_state_title: "Kein Zugriff mehr auf diesen Assistenten",
                            revoked_state_hint:
                                "Der Assistent ist noch vorhanden, aber du hast keinen Zugriff mehr darauf. Dein Chatverlauf bleibt erhalten und kann eingesehen werden.",
                            orphaned_chats_heading: "Nicht mehr verfügbare Assistenten",
                            orphaned_deleted_title: "Gelöschter Assistent",
                            orphaned_deleted_description: "Der Assistent existiert nicht mehr. Dein Chatverlauf bleibt erhalten und kann eingesehen werden.",
                            orphaned_unsubscribed_description: "Der Assistent ist nicht mehr abonniert. Abonniere ihn erneut, um weiterzuarbeiten.",
                            orphaned_revoked_description: "Du hast keinen Zugriff mehr auf diesen Assistenten. Dein Chatverlauf bleibt erhalten.",
                            revoked_badge: "Kein Zugriff",
                            leftover_chats_cleanup_confirm_title: "Chats löschen?",
                            leftover_chats_cleanup_confirm_message:
                                "Alle verbleibenden Chats dieses Assistenten werden dauerhaft gelöscht. Das kann nicht rückgängig gemacht werden.",
                            leftover_chats_cleanup_confirm_action: "Chats löschen",
                            assistant_delete_chats_choice_message:
                                "Du kannst die Chats mit diesem Assistenten behalten oder zusammen mit ihm löschen. Das kann nicht rückgängig gemacht werden.",
                            assistant_delete_confirm_title: "Assistent „{{title}}“ löschen?",
                            delete_assistant_action: "Assistent löschen",
                            delete_assistant_and_chats_action: "Assistent und Chats löschen",
                            delete_chats_action: "Seine Chats löschen",
                            more_options: "Weitere Optionen",
                            local_badge: "Lokal",
                            local_state_title: "Dieser lokale Assistent ist veraltet",
                            discovery_local_hint:
                                "Dieser Assistent ist nur lokal in Ihrem Browser gesichert und geht verloren, falls Sie das Gerät wechseln. Sichern Sie ihn jetzt, damit er dauerhaft erhalten bleibt.",
                            local_chat_warning:
                                "Dieser Assistent ist nur lokal in Ihrem Browser gesichert und geht verloren, falls Sie das Gerät wechseln. Sichern Sie ihn jetzt, damit er dauerhaft erhalten bleibt.",
                            local_state_publish_action: "Sichern",
                            local_migration_confirm_title: "Assistent „{{title}}“ sichern?",
                            local_migration_confirm_message:
                                "Der Assistent ist bisher nur in diesem Browser gespeichert. Beim Sichern wird er privat in deinem Konto gespeichert, damit er nicht verloren geht. Teilen kannst du ihn danach in den Einstellungen.",
                            local_migration_confirm_action: "Sichern",
                            local_migration_success_title: "Assistent gesichert",
                            local_migration_success_message: 'Der Assistent "{{title}}" wurde gesichert.',
                            local_migration_failed_title: "Assistent konnte nicht gesichert werden",
                            local_migration_failed_default: "Beim Sichern des Assistenten ist ein Fehler aufgetreten.",
                            deleted_badge: "Gelöscht",
                            deleted_state_title: "Dieser Community-Assistent ist nicht mehr verfügbar",
                            deleted_state_body:
                                "Der ursprüngliche Assistent ist nicht mehr verfügbar und wird nicht mehr unterstützt. Sie können ihn nicht weiter direkt verwenden.",
                            deleted_state_body_continue:
                                "Wenn Sie mit dieser Konfiguration weiterarbeiten möchten, speichern Sie sie als eigenen Assistenten. Frühere Chats können Sie weiterhin nur lesend ansehen.",
                            discovery_deleted_hint:
                                "Dieser Community-Assistent wurde vom Ersteller gelöscht und ist nicht mehr verfügbar. Den bisherigen Chatverlauf können Sie weiterhin schreibgeschützt ansehen.",
                            deleted_chat_warning: "Dieser Assistent wurde gelöscht. Der Chatverlauf ist schreibgeschützt.",
                            missing_state_title: "Dieser Assistent ist nicht mehr verfügbar",
                            missing_chat_warning:
                                "Der Assistent wurde gelöscht. Dein Chatverlauf bleibt erhalten und kann eingesehen werden. Wenn du ihn nicht mehr brauchst, kannst du ihn löschen.",
                            deleted_state_history_action: "Chatverlauf",
                            deleted_state_no_history: "Für diesen Assistenten ist kein lokaler Chatverlauf verfügbar.",
                            legacy_state_title: "Veralteter Community-Assistent",
                            legacy_state_hint:
                                "Dieser Community-Assistent wird nicht mehr unterstützt. Alte Chatverläufe können weiterhin eingesehen werden. Bitte lösche diesen Assistenten, wenn du ihn nicht mehr brauchst."
                        },
                        toolsselector: {
                            title: "Verfügbare Werkzeuge",
                            select_all: "Alle auswählen",
                            none: "Keine Werkzeuge verfügbar.",
                            apply: "Übernehmen",
                            cancel: "Abbrechen"
                        },
                        globaltoasthandler: {
                            dismiss_aria_label: "Toast schließen"
                        },
                        llmSelector: {
                            title: "Sprachmodell Auswahl",
                            knowledge: "Wissensstand",
                            context: "Kontext",
                            context_description:
                                "Wie viel Text das Modell in einem Chat gleichzeitig berücksichtigen kann: Nachrichten, Antworten und Dokumente zusammen.",
                            cost: "Kosten",
                            locked_by_assistant: "Von diesem Assistenten festgelegt",
                            rating: "{{value}} von {{max}}"
                        }
                    },
                    discovery: {
                        title: "Assistenten",
                        subtitle: "Finde und verwalte Assistenten für deine wiederkehrenden Aufgaben.",
                        reset_mock_data: "Mock-Daten zurücksetzen",
                        reset_mock_data_confirm_title: "Mock-Daten zurücksetzen?",
                        reset_mock_data_confirm_message:
                            "Die Mock-Assistenten und Szenario-Daten werden auf den Ausgangszustand zurückgesetzt. Deine übrigen lokalen Assistenten und Chats bleiben erhalten."
                    },
                    ...tutorialsTranslations.DE
                }
            },
            EN: {
                translation: {
                    external_link: {
                        title: "Open external connection?",
                        description: "This link leads to a website outside the allowed domains.",
                        stripped_params: "Note: The parameters of the link have been removed for security reasons.",
                        stripped_params_detail: "(Everything after “?” and the anchor after “#”.)",
                        open: "Open",
                        cancel: "Cancel",
                        allow_session: "Don't ask again for this URL (this session)"
                    },
                    document_library: documentLibraryTranslations.EN,
                    greetings: greetingTranslations.EN,
                    header: {
                        nutzungsbedingungen: "Terms of use",
                        create_assistant: "Create assistant",
                        go_to_tutorials_aria: "Go to tutorials and guides",
                        go_to_tutorials: "Tutorials"
                    },
                    keyboard_shortcuts: {
                        title: "Keyboard shortcuts",
                        new_chat: "Start a new chat",
                        toggle_sidebar: "Open or close the sidebar",
                        assistant_switcher: "Switch assistant (in an empty chat)",
                        focus_composer: "Jump to the message field",
                        show_overview: "Show keyboard shortcuts",
                        keys: {
                            ctrl: "Ctrl",
                            shift: "Shift",
                            space: "Space",
                            escape: "Esc"
                        }
                    },
                    chat_header: {
                        free_chat: "Free chat",
                        switch_description: "Switch assistant",
                        new_chat_description: "Start a new chat, free or with an assistant",
                        picker_label: "Choose an assistant",
                        search_placeholder: "Search assistants",
                        recent: "Recently used",
                        own: "My assistants",
                        subscribed: "Subscribed assistants",
                        no_results: "No matching assistants found",
                        results_count_one: "1 assistant found",
                        results_count_other: "{{count}} assistants found",
                        loading: "Loading assistants …",
                        load_error: "Assistants could not be loaded.",
                        discover_all: "Discover all assistants",
                        restart_selection: "New chat",
                        hint: {
                            title: "New: choose an assistant right here",
                            text: "Switch here between free chat and your assistants. In an ongoing chat, this starts a new chat.",
                            got_it: "Got it",
                            open_switcher: "Open selection",
                            close: "Close hint"
                        }
                    },
                    app_sidebar: {
                        home: "Home",
                        assistants: "Assistants",
                        new_chat: "New Chat",
                        go_home: "Go to homepage",
                        go_assistants: "Go to assistants overview",
                        start_new_chat: "Start a new chat",
                        preferences_and_help: "Settings and help",
                        open_navigation: "Open sidebar",
                        close_navigation: "Close sidebar",
                        resize_navigation: "Toggle navigation from the edge handle",
                        legal_review: "Legal Review",
                        go_legal_review: "Open Legal Reviews",
                        admin_assistants: "All assistants",
                        go_admin_assistants: "Open all assistants"
                    },
                    admin: {
                        legal_review: {
                            title: "Legal Reviews",
                            subtitle: "Review assistants with possible high-risk use cases.",
                            pending: "Review Pending",
                            version: "Version {{version}}",
                            reason_label: "Decision Note",
                            reason_hint: "Briefly document the basis of your decision.",
                            approve: "Approve",
                            deactivate: "Deactivate",
                            empty: "All assistants have been reviewed.",
                            load_failed: "The review queue could not be loaded.",
                            update_failed: "The review decision could not be saved.",
                            conflict: "The assistant has been changed in the meantime. The queue has been updated."
                        },
                        assistants: {
                            title: "All assistants",
                            subtitle: "Review assistants, their status, access, and current configuration.",
                            filters: "Filter assistants",
                            search_placeholder: "Search assistants by title or description",
                            all_states: "All states",
                            state_active: "Active",
                            state_pending: "Legal review pending",
                            state_inactive: "Inactive",
                            all_compliance: "All compliance results",
                            compliance_passed: "Check passed",
                            compliance_high_risk: "High risk detected",
                            compliance_error: "Check failed",
                            compliance_not_checked: "Not checked",
                            all_access: "All access types",
                            access_private: "Private",
                            access_public: "Public",
                            access_hierarchical: "Hierarchy shared",
                            department_label: "Department",
                            department_hint: "Includes assistants assigned to this department and its parent units.",
                            department_placeholder: "For example, ITM",
                            sort_by: "Sort by",
                            sort_order: "Sort order",
                            sort_updated: "Last updated",
                            sort_title: "Name",
                            sort_subscriptions: "Subscriptions",
                            sort_desc: "Descending",
                            sort_asc: "Ascending",
                            clear_filters: "Clear filters",
                            load_failed: "The assistant list could not be loaded.",
                            empty: "No assistants match the current filters.",
                            results: "Assistants",
                            no_description: "No description provided.",
                            version: "Version {{version}}",
                            updated: "Updated {{date}}",
                            subscribers: "{{count}} subscriptions",
                            unknown_owner: "Unknown owner",
                            hierarchy: "Shared with",
                            open_legal_review: "Open legal review",
                            load_more: "Load more assistants",
                            featured: "Featured",
                            remove_featured: "Remove Featured",
                            mark_featured: "Mark as Featured",
                            manage_owners: "Manage owners",
                            deactivate: "Deactivate",
                            reactivate: "Reactivate",
                            deactivate_title: "Deactivate assistant",
                            reactivate_title: "Reactivate assistant",
                            deactivate_message:
                                "“{{name}}” will no longer be available to anyone for chats. Chats, subscriptions and the configuration remain.",
                            reactivate_message: "“{{name}}” will be available again according to its sharing settings after reactivation.",
                            state_reason_label: "Reason",
                            state_reason_hint: "The reason is stored in the activity history and visible to administrators only.",
                            state_reason_required: "Enter a reason.",
                            state_update_failed: "The status could not be changed.",
                            state_update_conflict: "The assistant has been changed in the meantime. The list has been updated.",
                            owner_hint: "Add or remove owner user IDs. At least one owner is required.",
                            owner_id: "Owner user ID",
                            owner_id_hint: "Enter a user ID and add it to the owner list.",
                            add_owner: "Add",
                            remove_owner: "Remove",
                            owner_required: "At least one owner is required.",
                            owner_directory_unavailable: "LDAP details unavailable",
                            owners_update_failed: "The owners could not be updated.",
                            audit_history: "Activity history",
                            audit_actions: {
                                created: "Created",
                                version_created: "Version created",
                                owners_updated: "Owners updated",
                                admin_tags_updated: "Admin tags updated",
                                duplicated: "Duplicated",
                                state_updated: "State updated"
                            }
                        },
                        mcp_tools: mcpToolsTranslations.EN
                    },
                    empty_chat: {
                        recent_assistants: "Recently used",
                        recommended_assistants: "Recommended assistants",
                        all_assistants: "All assistants",
                        recommended_badge: "Recommended"
                    },
                    chat: {
                        prompt: "Ask a question or upload a document",
                        prompt_no_upload: "Ask a question",
                        answer_loading: "Generating answer",
                        activity_running_tool: "Using {{tool}}",
                        activity_steps_one: "1 step",
                        activity_steps_other: "{{count}} steps",
                        activity_step_failed: "failed",
                        activity_step_rejected: "rejected",
                        activity_rejected_count: "{{count}} rejected",
                        tool_approval_title: "MUCGPT wants to use {{tool}}",
                        tool_approval_position: "{{current}} of {{total}}",
                        tool_approval_sent: "These details will be sent",
                        tool_approval_classification_public: "{{tool}} is approved for public data only",
                        tool_approval_classification_internal: "{{tool}} is approved for internal data, not for confidential data",
                        tool_approval_classification_confidential: "{{tool}} is also approved for confidential data",
                        tool_approval_approve: "Send",
                        tool_approval_reject: "Don't send",
                        tool_approval_approve_label: "Send request to {{tool}}",
                        tool_approval_reject_label: "Don't send request to {{tool}}",
                        image_show: "Show image",
                        image_hide: "Don't show",
                        image_load_failed:
                            "The image could not be displayed. Its address may have been shortened for security reasons, or the image no longer exists there.",
                        image_load_too_small: "The image is too small to be displayed.",
                        activity_failed_count: "{{count}} failed",
                        activity_duration: "{{seconds}} s",
                        activity_evaluating: "Reviewing the results",
                        activity_thinking_stages: ["Thinking", "Still thinking", "This one is tricky – almost there"],
                        show_ag_ui_events: "Show AG-UI events",
                        usage_context: "Usage",
                        usage_context_summary: "Usage: {{used}} / {{max}} tokens ({{percent}}%)",
                        usage_context_summary_no_max: "Usage: {{used}} tokens",
                        usage_cost: "Cost (estimated): {{cost}}",
                        usage_help_context:
                            "The context window holds the most recent messages. Once it's full, MUCGPT can't accept new messages until you start a new chat.",
                        usage_help_context_warning_lead: "The context is getting tight.",
                        usage_help_context_warning_detail: "Once it's full, MUCGPT can't accept new messages until you start a new chat.",
                        usage_nudge_warning_detail:
                            "Starting a new chat won't carry over this history. You can also just keep writing until the context is full, after that MUCGPT can't accept new messages.",
                        usage_help_context_critical_lead: "The context is nearly full.",
                        usage_help_context_critical_detail: "Soon MUCGPT won't be able to accept new messages. Consider starting a new chat.",
                        usage_full_warning_lead: "The context is full.",
                        usage_full_warning_detail: "MUCGPT can't accept new messages. Start a new chat to keep going.",
                        usage_nudge_title: "This chat is getting very long.",
                        usage_nudge_description: "MUCGPT may soon be unable to take earlier content into account.",
                        usage_nudge_later: "Later",
                        usage_warning_title: "This chat is very long.",
                        usage_warning_description:
                            "Starting a new chat won't carry over this history, but it gives MUCGPT full context for new messages again.",
                        usage_start_new_chat: "Start a new chat",
                        usage_dismiss_warning: "Dismiss notice",
                        follow_up_actions: {
                            shorter: "Less detail",
                            longer: "More detail",
                            formal: "More formal",
                            informal: "More informal",
                            shorter_prompt:
                                "Rewrite your last message into a new, shorter text that conveys the original content in a more concise and impactful way. This text should include the most important information and improve the reader's understanding.",
                            longer_prompt:
                                "Rewrite your last message into a new, longer text that expands upon the original content with more details and background information. This text should deepen the reader's understanding and provide a more comprehensive perspective on the topic.",
                            formal_prompt:
                                "Rewrite your last message into a new formal text that presents the original content in an academic writing style. This text should have a clear structure, use precise and factual language, and provide the reader with a professional reading experience.",
                            informal_prompt:
                                "Rewrite your last message into a new, more informal text that conveys the original content in a casual writing style. This text should provide the reader with a relaxed reading experience by using easily understandable language and, if appropriate, incorporating humorous elements."
                        }
                    },
                    canvas: {
                        toggle: "Open canvas",
                        panel_title: "Canvas",
                        status_writing: "Agent is writing…",
                        limit_warning: "Text too long: the greyed-out section is not read by the agent but stays saved with the chat.",
                        limit_reject_blocked: "The change could not be rejected. Shorten the text outside the marked changes and try again.",
                        limit_persist_notice:
                            "The document exceeds the persistence limit. It stays readable and exportable, but the agent will not edit it — reduce the content to re-enable agent editing.",
                        split_divider: "Resize canvas",
                        empty_state: "Empty canvas",
                        empty_state_hint: "Write your draft here or let the agent start the first text.",
                        context_menu: {
                            open: "Canvas actions",
                            insert_into_chat: "Transfer to chat",
                            agent_revise: "Let the agent revise this",
                            agent_revise_template: "Please revise the following selected passage from the canvas:\n\n{{selection}}"
                        },
                        review: {
                            pending_one: "1 change to review",
                            pending_other: "{{count}} changes to review",
                            hint: "Click highlighted new text to accept a change. Click struck-through removed text to reject it. The ✓ and ✕ buttons next to each change can also be operated via the keyboard. Unreviewed changes are applied automatically with the next message to the assistant.",
                            accept_all: "Accept all",
                            reject_all: "Reject all",
                            added_text: "Added text:",
                            removed_text: "Removed text:",
                            accept_new: "Accept new text",
                            keep_old: "Keep old text",
                            remove_old: "Remove old text",
                            remove_new: "Remove new text"
                        },
                        toolbar: {
                            label: "Canvas tools",
                            undo: "Undo",
                            redo: "Redo",
                            bold: "Bold",
                            italic: "Italic",
                            underline: "Underline",
                            heading_1: "Heading 1",
                            heading_2: "Heading 2",
                            heading_3: "Heading 3",
                            bullet_list: "Bullet list",
                            ordered_list: "Numbered list",
                            insert_table: "Insert table",
                            table_add_row_above: "Add row above",
                            table_add_row_below: "Add row below",
                            table_add_column_before: "Add column before",
                            table_add_column_after: "Add column after",
                            table_delete_row: "Delete row",
                            table_delete_column: "Delete column",
                            table_delete_table: "Delete table",
                            save_version: "Save version",
                            export: "Export",
                            export_md: "Markdown (.md)",
                            export_pdf: "PDF (.pdf)",
                            export_word: "Word (.docx)",
                            export_excel: "Excel (.xlsx)",
                            export_failed: "Export failed",
                            export_started: "Export created – '{{filename}}' was saved to your downloads.",
                            export_failed_message: "Exporting to {{target}} failed. Please try again.",
                            export_images_failed_title: "Some images are missing in the export '{{filename}}'",
                            export_images_failed_intro: "These images could not be included in the export:",
                            export_images_failure_forbidden_one: "1 image was not allowed to be downloaded automatically",
                            export_images_failure_forbidden_other: "{{count}} images were not allowed to be downloaded automatically",
                            export_images_failure_unsupported_one: "1 image has a file type not supported by this export",
                            export_images_failure_unsupported_other: "{{count}} images have a file type not supported by this export",
                            export_images_failure_too_large_one: "1 image is too large for the export",
                            export_images_failure_too_large_other: "{{count}} images are too large for the export",
                            export_images_failure_error_one: "1 image URL could not be downloaded due to an error",
                            export_images_failure_error_other: "{{count}} image URLs could not be downloaded due to an error",
                            export_images_failure_load_failed_one: "1 image URL could not be loaded",
                            export_images_failure_load_failed_other: "{{count}} image URLs could not be loaded",
                            close: "Close canvas"
                        },
                        fragment: {
                            title: "Canvas",
                            copy: "Copy into Canvas",
                            copy_tooltip: "Opens the canvas and replaces its content with this text"
                        },
                        versions: {
                            title: "Versions",
                            manual_group: "Saved versions",
                            auto_group: "History",
                            restore: "Restore",
                            close: "Close versions",
                            diff_caption: "Difference from the current text",
                            no_difference: "No difference from the current text",
                            empty: "No versions saved yet.",
                            source_manual: "Manually saved",
                            source_agent: "Before agent change",
                            source_agent_result: "After agent change",
                            source_restore: "Restored",
                            source_restore_before: "Before restore",
                            source_autosave: "Automatic backup",
                            source_cleared: "Cleared",
                            source_local: "Local only (replaced)"
                        }
                    },
                    version: {
                        header: "Whats new?",
                        added: "Added",
                        fixed: "Fixed",
                        changed: "Changed"
                    },
                    common: {
                        open_menu: "Open menu",
                        close_menu: "Close menu",
                        info_link_button_label: "More information about {{name}} (opens in a new tab)",
                        main_navigation: "Main navigation",
                        home_link: "Go to homepage",
                        environment_label: "Environment: {{env}}",
                        footer_credit: "Made with ❤️ & ☕ by",
                        user_settings: "User settings",
                        my_profile: "My Profile",
                        main_content: "Main content",
                        settings: "Settings",
                        language: "Language",
                        messages: "Messages",
                        starter_prompts: "Starter prompts",
                        sidebar_show: "Show sidebar",
                        sidebar_hide: "Hide sidebar",
                        cancel: "Cancel",
                        close: "Close",
                        create: "Create",
                        back: "Back",
                        ok: "OK",
                        next: "Next",
                        loading: "Loading...",
                        language_names: {
                            DE: "German",
                            EN: "English",
                            BA: "Bavarian",
                            FR: "French",
                            UK: "Ukrainian"
                        },
                        edit: "Edit",
                        delete: "Delete",
                        errors: {
                            config_not_loaded: "Configuration could not be loaded.",
                            failed_to_load_config: "Failed to load configuration.",
                            configuration_error: "Configuration error",
                            unauthorized_title: "Access Denied",
                            unauthorized_message: "Hello {{name}}, you do not have permission to access this application.",
                            assistants_busy: "Assistants are currently not available due to high amount of requests, please try again in a few minutes.",
                            unauthorized_link_text: "Get permission",
                            provider: {
                                details: "Show details",
                                details_title: "Error details",
                                copy_details: "Copy details",
                                details_copied: "Copied",
                                details_copy_failed: "Copy failed",
                                close_details: "Close",
                                unknown: "A chat error occurred. Please try again.",
                                document_unavailable:
                                    'At least one attached document is no longer available. Check the status of your documents under "{{documents}}".',
                                content_filter: "The response was blocked by the content filter. The chat cannot continue here.",
                                rate_limited: "The AI service is currently under heavy load. Please try again shortly.",
                                authentication: "Sign-in to the AI service failed. Please contact support.",
                                permission_denied: "MUCGPT is not permitted to use this model. Please contact support.",
                                model_not_found: "The selected model is not available on the AI service. Please choose another model.",
                                context_length_exceeded: "This conversation is too long for the model. Start a new chat or shorten your message.",
                                request_timeout: "The AI service did not respond in time. Please try again.",
                                connection_error: "The AI service is currently unreachable. Please try again later.",
                                server_error: "The AI service reported an internal error. Please try again later."
                            }
                        }
                    },
                    components: {
                        table_renderer: {
                            download_csv: "Download as CSV",
                            table_aria_label: "Data table"
                        },
                        assistant_chat: {
                            actions: "Actions",

                            load_assistant_failed: "Assistant could not be loaded",
                            assistant_not_found: "Assistant was not found",
                            load_assistant_failed_message: "An error occurred while loading the assistant",
                            load_chat_failed: "Chat could not be loaded",
                            load_chat_failed_message: "An error occurred while loading the chat history",

                            delete_assistant_success: "Assistant has been deleted",
                            delete_assistant_success_message: "The assistant '{{title}}' has been successfully deleted",
                            delete_assistant_failed: "Assistant could not be deleted",
                            delete_assistant_failed_message: "An error occurred while deleting the assistant",

                            update_assistant_success: "Assistant has been updated",
                            update_assistant_success_message: "The assistant '{{title}}' has been successfully updated",
                            update_assistant_failed: "Assistant could not be updated",
                            update_assistant_failed_message: "An error occurred while updating the assistant",

                            default_model_unavailable: "Default model unavailable",
                            default_model_unavailable_message:
                                "The configured default model '{{modelName}}' is no longer available. Please select a different model."
                        },
                        assistant_stats: {
                            title: "Assistant Statistics",
                            visibility_label: "Visibility:",
                            visibility_visible: "Visible",
                            visibility_invisible: "Invisible",
                            publication_label: "Publication:",
                            publication_public: "Public",
                            publication_departments: "Visible to {{count}} departments",
                            subscriptions_label: "Subscriptions:",
                            version_label: "Version:"
                        },
                        not_subscribed_dialog: {
                            subscribe_title: "Subscribe to Assistant",
                            subscribe_message: "You have not yet subscribed to the assistant '{{assistantTitle}}'. Would you like to subscribe now?",
                            subscribe_info: "By subscribing, you gain access to all features of this assistant.",
                            subscribe_button: "Subscribe",
                            subscribe_success: "Successfully subscribed",
                            subscribe_success_message: "You have successfully subscribed to the assistant '{{assistantTitle}}'",
                            no_access_title: "No Access",
                            no_access_message: "You do not have access to the assistant '{{assistantTitle}}'.",
                            no_access_info: "Please contact the creator of the assistant to gain access."
                        },
                        department_dropdown: {
                            placeholder: "Search department...",
                            no_matches: "No matches",
                            own_department_label: "(Your department)",
                            load_error: "Could not load directory",
                            collapse: "Collapse",
                            expand: "Expand",
                            me: "Me",
                            loading: "Loading...",
                            loading_short: "...",
                            clear_all: "Clear all",
                            remove_department: "Remove department {{name}}"
                        },
                        terms_of_use: {
                            label: "Terms of use",
                            acceptance_required: "Terms of use (acceptance required)",
                            accept: "Accept"
                        },
                        versioninfo: {
                            label: "Version",
                            details: "Version details",
                            whats_new: "What's new?"
                        },
                        feedback: {
                            aria_label: "Send feedback via email",
                            label: "Feedback"
                        },
                        faqbutton: {
                            label: "FAQ",
                            aria_label: "Open FAQ"
                        },
                        announcements: {
                            info: "Notice",
                            warning: "Warning",
                            dismiss_info: "Dismiss notice",
                            dismiss_warning: "Dismiss warning"
                        },
                        incident_report_button: {
                            label: "Report incident",
                            aria_label: "Report an incident"
                        },
                        feature_request_button: {
                            label: "Request feature",
                            aria_label: "Request feature"
                        },
                        theme_selector: {
                            label: "Appearance",
                            light: "Light",
                            dark: "Dark",
                            system: "System"
                        },
                        sumlength: {
                            sentences: "Two sentences",
                            bullets: "Five bullet points",
                            quarter: "1/4 of the length"
                        },
                        answererror: {
                            retry: "Retry"
                        },
                        answer: {
                            regenerate: "Regenerate response",
                            copy: "Copy response",
                            unformat: "Unformatted response"
                        },
                        mindmap: {
                            download: "Download",
                            reset: "Reset view",
                            source: "Source view",
                            mindmap: "Mindmap view",
                            exitFullscreen: "Exit fullscreen view",
                            fullscreen: "Fullscreen view",
                            loading: "Loading mindmap...",
                            errors: {
                                insufficientContent: "Not enough content for a mindmap",
                                transformationError: "Mindmap could not be created"
                            }
                        },
                        mermaid: {
                            download: "Download diagram",
                            render: "Draw diagram...",
                            error: "Unfortunately, the diagram cannot be displayed as it contains errors.",
                            zoomIn: "Zoom In",
                            zoomOut: "Zoom Out",
                            resetZoom: "Reset Zoom",
                            panHint: "Drag to pan • Ctrl+Scroll to zoom • Double-click to reset",
                            zoomHint: "Ctrl+Scroll to zoom • Double-click to fit"
                        },
                        drawio: {
                            download: "Download diagram",
                            render: "Draw diagram...",
                            error: "Unfortunately, the draw.io diagram cannot be displayed as it contains errors.",
                            charactersWritten: "Characters written"
                        },
                        sumanswer: {
                            header: "Unique entities/aspects:",
                            alternative: "Summary ",
                            copy: "Copy summary"
                        },
                        questioninput: {
                            tokensused: "Token used",
                            limit: ". Previous inputs are not considered during generation!",
                            errorhint: "MUCGPT can make errors. Verify important information.",
                            high_risk_hint: "Use for <tutorial>high-risk purposes</tutorial> under the EU AI Act is not permitted.",
                            toolsselectorbutton_tooltip: "Select tools",
                            tool_header: "Choose additional tools:",
                            send_question: "Send question",
                            tools: "Tools",
                            active_tools: "Active tools: {{tools}}",
                            assistant_tools_section: "Provided by the assistant",
                            optional_tools_section: "Additional tools"
                        },
                        microphonebutton: {
                            record: "Start speech input",
                            stop: "Stop recording",
                            transcribing: "Transcribing...",
                            loading_model: "Loading model..."
                        },
                        transcription: {
                            beta: "Beta",
                            setup_tooltip: "Download the speech model",
                            download: "Download model",
                            retry: "Try again",
                            redownload: "Download again",
                            cancel_download: "Cancel download",
                            downloading: "Model is downloading ({{progress}} %{{mb}})",
                            loading: "Loading speech model …",
                            load_timeout: "The speech model could not be loaded (timeout).",
                            not_downloaded_hint: "Runs locally in your browser · one-time download required",
                            unverified: "The speech model is already present but could not be loaded. The cache might be corrupted.",
                            webgpu_only_error: "This model requires WebGPU, which is not available in your browser.",
                            language_unsupported: "The selected language is not supported by this speech model.",
                            size_hint: "Size: {{size}}",
                            delete_model: "Delete model"
                        },
                        suminput: {
                            tokensused: "Token used",
                            limit: ". Previous inputs are not considered during generation!",
                            removedocument: "Delete document"
                        },
                        assistantsettingsdrawer: {
                            expand: "Expand view",
                            collapse: "Collapse view",
                            delete: "Delete assistant",
                            edit: "Edit Assistant",
                            finish_edit: "Finish Edit",
                            show_configurations: "Show configurations",
                            close_configurations: "Close configurations",
                            "unpublish-button": "Unpublish",
                            "remove-assistant": "Remove Assistant",
                            publish: "Publish",
                            unpublish: "Unpublish",
                            export: "Export",
                            export_failed: "Assistant could not be exported",
                            deleted_warning: "This assistant has been deleted from the community and is no longer available."
                        },
                        answericon: {
                            label: "MUCGPT message"
                        },
                        usericon: {
                            label: "Your message"
                        },
                        example: {
                            label: "Example"
                        },
                        deleteMessage: {
                            label: "Retract message"
                        },
                        user_message: {
                            show_more: "Show more",
                            show_less: "Show less"
                        },
                        follow_up_action: {
                            name: "Recommended answers"
                        },
                        history: {
                            history: "History",
                            recents_label: "Recent chats",
                            newchat: "Enter new name for the chat:",
                            options: "Chat-Options",
                            rename: "Rename chat",
                            delete: "Delete chat",
                            delete_confirm_title: 'Delete chat "{{name}}"?',
                            delete_confirm_message: "The entire chat history will be permanently deleted. This cannot be undone.",
                            delete_success_title: "Chat deleted",
                            delete_success_message: '"{{name}}" was deleted.',
                            delete_chats_success_title: "Chats deleted",
                            delete_chats_success_message: "The assistant's chats were deleted.",
                            delete_failed_title: "Chat could not be deleted",
                            delete_failed_message: '"{{name}}" could not be deleted. Please try again.',
                            rename_failed_title: "Chat could not be renamed",
                            rename_failed_message: "The chat could not be renamed. Please try again.",
                            favorite_failed_title: "Chat could not be updated",
                            favorite_failed_message: "The pin setting could not be saved. Please try again.",
                            pin_chat: "Pin Chat",
                            unpin_chat: "Unpin Chat",
                            loading: "Loading history",
                            empty: "No chats yet",
                            empty_assistant: "No chats with this assistant",
                            all_chats: "All",
                            current_assistant: "This assistant",
                            unnamed_chat: "Unnamed chat",
                            show_history: "Show history"
                        },
                        add_assistant_button: {
                            add_assistant: "Create New"
                        },
                        import_assistant: {
                            import: "Import",
                            import_error: "Import failed",
                            import_failed: "The file could not be imported",
                            unsupported_filename:
                                "Only files with exactly one .json extension can be imported. Files such as assistant.exe.json are not allowed.",
                            malformed_json: "The file does not contain valid JSON. Export the assistant again and try again.",
                            invalid_structure:
                                "The JSON file is valid but is not a supported assistant export. Required data is missing or has an invalid format.",
                            import_invalid_format: "Invalid file format. The file must contain a title and system prompt.",
                            draft_exists_title: "Overwrite existing draft?",
                            draft_exists_message: "You already have an unsaved assistant draft. Importing will overwrite this draft.",
                            draft_exists_overwrite: "Overwrite",
                            draft_exists_open: "Open existing draft"
                        },
                        assistant_preview: {
                            title: "Preview Chat",
                            welcome: "Test your assistant here. This conversation is not saved.",
                            reset: "Clear chat",
                            resize: "Adjust preview width",
                            hide: "Hide preview",
                            show: "Show preview"
                        },
                        assistant_editor: {
                            // Page titles (differ between create and edit)
                            create_title: "Create Assistant",
                            edit_title: "Edit Assistant",
                            page_helper_create:
                                "Create an assistant for a clear use case. Define what it should do, how it should behave, and which tools it may use.",
                            page_helper_edit: "Edit this assistant's task, behavior, and tools. Changes apply to future conversations.",
                            builder_main_label: "Configure assistant",
                            action_status_required_open: "Required fields open",
                            action_status_ready_create: "Ready to create",
                            action_status_ready_save: "Ready to save",
                            action_status_read_only: "Read only",
                            pending_review_notice:
                                "This assistant is currently undergoing a legal review in accordance with the EU AI Act. The creator can continue to edit it, but it cannot be used for chatting until the review is complete.",
                            inactive_notice: "This assistant has been deactivated by administrators and is currently unavailable for chatting.",

                            // Create-only: Mode selector
                            subtitle_mode_select: "Choose how you want to start",
                            create_manually: "Create Manually",
                            create_manually_description: "Start from scratch. Define tools, behavior and prompts yourself.",
                            create_manually_hint: "For full control from the beginning",
                            generate_with_mucgpt: "Generate with MUCGPT",
                            generate_with_mucgpt_description: "Describe your requirements and let MUCGPT generate the configuration.",
                            generate_with_mucgpt_hint: "For a quick first draft",
                            recommended: "Recommended",

                            // Create-only: AI description input
                            subtitle_ai_input: "Describe your assistant and create a first draft",
                            ai_input_label: "What should your assistant do?",
                            ai_input_placeholder: "For example: The assistant translates the entered text into English.",
                            try_example: "TRY AN EXAMPLE:",
                            generate_button: "Generate Assistant",
                            generating: "Generating...",
                            description_required: "Please enter a description so MUCGPT can generate the assistant",
                            example_one: "Example 1: Translator",
                            example_two: "Example 2: Email",
                            example_three: "Example 3: Synonyms",
                            create_example_one: "English translator: The assistant translates the text entered into English.",
                            create_example_two: "The assistant is an employee of the City of Munich and responds politely and individually to incoming emails.",
                            create_example_three: "The assistant creates ten different rephrasings or synonyms for the word or sentence entered.",

                            // Shared field labels
                            title: "Title",
                            title_placeholder: "For example: English Translator",
                            description: "Description",
                            description_placeholder: "For example: The assistant translates the entered text into English.",
                            info_link: "Further information link",
                            info_link_placeholder: "https://wiki.example.com/my-assistant",
                            info_link_description: "External page with more information about this assistant, e.g. a team wiki or a manual.",
                            info_link_invalid: "Please enter a valid https URL.",
                            default_assistant_title: "Assistant",
                            default_assistant_description: "Assistant",
                            system_prompt: "System Prompt",
                            system_prompt_description:
                                "The basic instruction for the assistant. It defines its role, tasks, and rules of behavior for responses.",
                            system_prompt_locked_during_check: "The system prompt is locked while the check is running.",
                            prompt_placeholder:
                                "You are an email assistant.\n\nTask:\nWrite short and polite drafts.\n\nRules:\n- Use formal language (you/your).\n- Keep it concise.",

                            // Settings section headers
                            section_basic: "Basic Information",
                            section_instructions: "Instructions",
                            section_behaviour: "Model & Generation",
                            section_tools: "Tools",
                            section_conversation_options: "Conversation Options",
                            section_access: "Access & Visibility",
                            section_review: "Compliance with the high-risk ban",

                            // Review section
                            review_confirmation_label:
                                "I confirm that this assistant is not intended to be used for a high-risk purpose that is not permitted in MUCGPT.",
                            review_required_hint: "This confirmation is required in order to create or save the assistant.",
                            review_intro_description:
                                "High-risk AI systems are not prohibited under the European Union's Artificial Intelligence Act, but they are strictly regulated. MUCGPT cannot implement the corresponding legal obligations. Therefore, the MUCGPT {{termsLink}} do not permit using MUCGPT for high-risk purposes.",
                            review_terms_link: "terms of use",
                            review_intro_description_2:
                                "This prohibition applies to purposes that cause AI systems to be classified as high-risk AI systems under the AI Act. Among other things, the AI Act classifies AI systems as high-risk when they are intended to serve one of the purposes listed in Annex III and pose a significant risk of harm to the health, safety or fundamental rights of natural persons. The purposes listed in Annex III include areas such as education, employment, public services and migration.",
                            review_check_title: "Check instructions",
                            review_check_description: "Check the assistant's system prompt for indications of possible high-risk purposes.",
                            review_check_learn_more: "Learn more about high-risk purposes",
                            review_check_supplement:
                                "The check is only a first, approximate guide and cannot replace a human legal review. If in doubt, contact the legal department responsible for your area or refrain from submitting the prompt or creating the assistant.",
                            review_check_start: "Start check",
                            review_check_recheck: "Check again",
                            review_check_running: "Check in progress...",
                            review_result_passed_title: "All checks passed",
                            review_result_passed_description:
                                "No indications of a high-risk purpose were found. The check is for guidance only. Please confirm below that the assistant is not used for any impermissible high-risk purpose.",
                            review_result_warning_title: "Indication of a possible high-risk purpose.",
                            review_result_warning_guidance:
                                "Please review the system prompt and change it if necessary so that no impermissible high-risk purpose is pursued.",
                            review_result_error_title: "Check failed",
                            review_result_error_description: "The check could not be performed. Saving is blocked until a successful re-check is available.",
                            review_result_outdated_title: "Result no longer up to date",
                            review_result_outdated_description:
                                "The system prompt was changed after this check. The findings refer to the previous version. Run the check again to get an up-to-date result.",
                            review_confirmation_label_high_risk:
                                "I have reviewed the findings and confirm that this assistant is not intended for a high-risk purpose that is not permitted in MUCGPT.",
                            review_category_migration_asylum_border: "Migration, asylum and border control",
                            review_category_public_services_access: "Access to public services",
                            review_category_hr_employment: "Employment and personnel",
                            review_category_education: "Education and vocational training",

                            // Advanced settings fields
                            creativity: "Answer style",
                            creativity_placeholder: "Select an answer style...",
                            creativity_low: "Precise",
                            creativity_medium: "Balanced",
                            creativity_high: "Creative",
                            creativity_description: "Controls how freely the assistant phrases answers and develops suggestions.",
                            creativity_low_description: "Precise: Answers stay close to the task and avoid unnecessary variation.",
                            creativity_medium_description: "Balanced: A good balance between reliable answers and flexible wording.",
                            creativity_high_description:
                                "Creative: More room for ideas, alternative wording, and less obvious suggestions, but may follow instructions less strictly.",
                            default_model: "Fixed Model",
                            default_model_description: "This model is used for all conversations. Users cannot choose a different model.",
                            default_model_placeholder: "Select a model...",
                            no_default_model: "Selectable in chat",
                            no_default_model_description:
                                "Users can freely choose from all currently available models in the chat. The choice is not limited to one model.",
                            departments: "Departments",
                            departments_info:
                                "These are the departments that have access to the assistant. All departments in the hierarchy below the selected departments also have access.",

                            // Follow-up actions
                            follow_up_actions: "Follow-up Actions",
                            follow_up_actions_description: "Actions offered after an answer as the next step.",
                            follow_up_action_label_placeholder: "e.g. Make it shorter",
                            follow_up_action_display_text: "Display text",
                            follow_up_action_prompt: "Prompt",
                            follow_up_action_untitled: "New follow-up action",
                            finish_follow_up_action_edit: "Done",
                            follow_up_action_text_placeholder: "e.g. Rewrite the last answer more concisely and keep the key points.",
                            add_follow_up_action: "Add",
                            follow_up_actions_empty_title: "No follow-up actions",
                            follow_up_actions_empty_description: "Add actions that are offered after an answer, such as shorten or simplify.",

                            // Starter prompts
                            starter_prompts: "Starter Prompts",
                            starter_prompts_description: "Typical tasks shown when users open the assistant.",
                            starter_prompt_display_text: "Display text",
                            starter_prompt_prompt: "Prompt",
                            starter_prompt_untitled: "New starter prompt",
                            finish_starter_prompt_edit: "Done",
                            starter_prompt_text_placeholder: "e.g. Draft an email to a citizen",
                            starter_prompt_value_placeholder:
                                "e.g. Draft a friendly and easy-to-understand email to a female citizen asking about the status of her application. Explain that the review is still ongoing, do not mention specific deadlines, and offer the option to submit missing documents.",
                            add_starter_prompt: "Add",
                            starter_prompts_empty_title: "No starter prompts",
                            starter_prompts_empty_description: "Add typical tasks so users can start the conversation faster.",

                            // DnD / list controls
                            drag_to_reorder: "Drag to reorder",
                            dnd_aria_label: "Reorder item {{position}} of {{total}}",
                            move_up: "Move up",
                            move_down: "Move down",
                            remove: "Remove",

                            // Save feedback
                            save: "Save",
                            saved_successfully: "Successfully saved!",
                            assistant_saved_description: "The assistant {{assistantName}} has been successfully saved.",
                            assistant_saved_success: "Assistant saved successfully!",
                            assistant_saved_message: 'Your assistant "{{title}}" has been created and saved.',

                            // Error messages
                            assistant_creation_failed: "Assistant could not be created",
                            save_config_failed: "Failed to save assistant configuration",
                            assistant_save_failed: "Failed to save assistant",
                            compliance_not_persisted_title: "Assistant saved, compliance result not saved",
                            compliance_not_persisted_message:
                                "The latest compliance check result could not be verified by the server and was not persisted. The assistant was saved successfully.",
                            compliance_verification_failed_actionable:
                                "The compliance check could not be verified by the server. Please run the check again and save only after a successful check. If the problem persists, contact an administrator.",
                            assistant_generated_success: "Assistant generated successfully!",
                            assistant_generated_message: "Your assistant configuration has been generated. You can now review and customize it.",
                            assistant_generation_failed: "Failed to generate assistant configuration",

                            // Discard confirmation
                            discard_title: "Discard changes?",
                            discard_message: "Your unsaved changes will be lost.",
                            discard_confirm_label: "Discard",
                            discard_cancel_label: "Keep editing"
                        },
                        expandable_textarea: {
                            default_title: "Edit"
                        },
                        publish_assistant_dialog: {
                            title: "Publish Assistant",
                            version: "Version",
                            assistant_info_title: "Unnamed Assistant",
                            assistant_info_description: "No description available",
                            important_info_title: "Important Information",
                            important_info_items: {
                                item1: "The assistant will be made available according to your selection",
                                item2: "Published assistants can be used by authorized users",
                                item3: "Publication can be changed or withdrawn later"
                            },
                            publication_options_title: "Publication Options",
                            visibility_public: "Publicly visible",
                            visibility_private: "Private (link only)",
                            visibility_public_description: "Assistant appears in the public assistant list",
                            visibility_private_description: "Assistant is only accessible via direct link",
                            direct_link_label: "Direct assistant link:",
                            copy_link_tooltip: "Copy link to clipboard",
                            copy_link_aria: "Copy link",
                            departments_title: "Publish for departments",
                            departments_description: "Select the departments for which the assistant should be available:",
                            no_departments_selected: "No departments selected — publishing will be prevented until at least one department is chosen.",
                            cancel: "Cancel",
                            confirm: "Confirm",
                            publishing: "Publishing...",
                            done: "Done",
                            publish_assistant_success: "Assistant published successfully",
                            publish_assistant_success_message: "The assistant '{{title}}' has been published successfully"
                        },
                        search_assistant_button: {
                            search_assistants: "Search assistants"
                        },
                        community_assistants: {
                            title: "Community Assistants",
                            about: "About", // Englisch
                            search: "Search assistants by title or description.",
                            filter_by_tag: "Filter by tag",
                            filter_all: "Community",
                            filter_yours: "Yours",
                            filter_subscribed: "Subscribed",
                            my_assistants: "My assistants",
                            discover_community: "Discover community",
                            filter_my_all: "All",
                            filter_created_short: "Created",
                            metadata_you: "You",
                            pending_review_badge: "Pending",
                            inactive_badge: "Inactive",
                            featured_badge: "Featured",
                            pending_review_title: "Legal review pending",
                            pending_review_hint: "This assistant is unavailable for chat until legal review is complete.",
                            inactive_title: "Assistant inactive",
                            inactive_hint: "This assistant is currently unavailable for chat.",
                            owner_details: "Owners",
                            private_label: "Private",
                            show_details: "Show details",
                            show_more_personal_assistants: "Show more personal assistants",
                            empty_search_title: "No matching assistants found",
                            empty_search_description: "Check your search term or reset the search.",
                            empty_search_reset: "Reset search",
                            empty_my_title: "Your library is empty",
                            empty_my_description: "Create an assistant for tasks that come up regularly.",
                            empty_community_title: "No community assistants available yet",
                            empty_community_description: "Published assistants appear here as soon as they are shared with the organization.",
                            empty_create_own: "Create your own assistant",
                            system_prompt_copy: "Copy system prompt",
                            system_prompt_copied: "Copied",
                            show_more: "Show more",
                            show_more_count_one: "Show {{count}} more",
                            show_more_count_other: "Show {{count}} more",
                            show_less: "Show less",
                            section_in_chat: "In the chat",
                            section_configuration: "Configuration",
                            section_about: "About this assistant",
                            visibility: "Visibility",
                            share_link_copy: "Copy link to share",
                            share_link_copied: "Link copied",
                            share_link_copy_failed: "Link could not be copied",
                            created_by: "Created by",
                            subscribers: "Subscribers",
                            responsible: "Responsible",
                            version: "Version",
                            last_updated: "Last changed",
                            sort_by: "Sort by",
                            sort_title: "Name",
                            sort_last_used: "Last used",
                            sort_updated: "Last updated",
                            sort_subscriptions: "Subscriptions",
                            sort_popular: "Most popular",
                            sort_by_tooltip: "Change sorting of assistants",
                            save: "Save assistant",

                            departments: "Authorized Departments",
                            departments_description: "This assistant is authorized for the following organizational units:",
                            department_single: "Department",
                            departments_plural: "Departments",
                            public_access: "Public",
                            description: "Description",
                            tools: "Tools",
                            tool_single: "Tool",
                            tools_plural: "Tools",
                            no_assistants_found: "No assistants found matching your criteria.",
                            back_to_search: "Back to Search",
                            already_saved: "Already Saved",
                            assistant_already_saved: "Assistant is already saved!",
                            subscribe_success_title: "Assistant {{title}} successfully subscribed",
                            subscribe_success_message: "You have successfully subscribed to the assistant.",
                            subscribe_failed_title: "Error subscribing to {{title}}",
                            subscribe_failed_default: "An error occurred while subscribing to the assistant. Please try again.",
                            times_subscribed: "times subscribed",
                            owned_assistant: "Own Assistant",
                            subscribed_assistant: "Subscribed",
                            unsubscribe: "Remove subscription",
                            unsubscribe_confirm_title: 'Remove subscription for "{{title}}"?',
                            unsubscribe_confirm_message:
                                "You can keep the chats with this assistant or delete them along with the subscription. Deleted chats cannot be restored.",
                            unsubscribe_and_delete_chats_action: "Remove subscription and delete chats",
                            unsubscribe_success_title: "Subscription removed",
                            unsubscribe_success_message: 'The subscription for "{{title}}" was removed.',
                            unsubscribe_delete_chats_success_message: 'The subscription for "{{title}}" was removed and its chats were deleted.',
                            unsubscribe_failed_title: "Subscription could not be removed",
                            unsubscribe_failed_message: "An error occurred while removing the subscription.",
                            unsubscribe_delete_chats_failed_title: "Chats could not be deleted",
                            unsubscribe_delete_chats_failed_message:
                                'The subscription was removed. You can still find the chats in the sidebar under "Recent chats" and delete them there.',
                            unsubscribed_state_title: "Assistant not subscribed",
                            unsubscribed_state_hint:
                                "Your chat history is preserved and can still be viewed. Subscribe to the assistant again to continue using it.",
                            revoked_state_title: "No more access to this assistant",
                            revoked_state_hint:
                                "The assistant still exists, but you no longer have access to it. Your chat history is preserved and can still be viewed.",
                            orphaned_chats_heading: "Assistants no longer available",
                            orphaned_deleted_title: "Deleted assistant",
                            orphaned_deleted_description: "The assistant no longer exists. The chat history is preserved and can still be viewed.",
                            orphaned_unsubscribed_description: "The assistant is no longer subscribed. Subscribe to it again to continue working with it.",
                            orphaned_revoked_description: "You no longer have access to this assistant. Your chat history is preserved.",
                            revoked_badge: "No access",
                            leftover_chats_cleanup_confirm_title: "Delete chats?",
                            leftover_chats_cleanup_confirm_message: "All remaining chats of this assistant will be permanently deleted. This cannot be undone.",
                            leftover_chats_cleanup_confirm_action: "Delete chats",
                            assistant_delete_chats_choice_message:
                                "You can keep the chats with this assistant or delete them along with it. This cannot be undone.",
                            assistant_delete_confirm_title: 'Delete assistant "{{title}}"?',
                            delete_assistant_action: "Delete assistant",
                            delete_assistant_and_chats_action: "Delete assistant and chats",
                            delete_chats_action: "Delete its chats",
                            more_options: "More options",
                            local_badge: "Local",
                            local_state_title: "This local assistant is deprecated",
                            discovery_local_hint:
                                "This assistant is only saved locally in your browser and will be lost if you switch devices. Save it now so it remains available.",
                            local_chat_warning:
                                "This assistant is only saved locally in your browser and will be lost if you switch devices. Save it now so it remains available.",
                            local_state_publish_action: "Save",
                            local_migration_confirm_title: 'Save assistant "{{title}}"?',
                            local_migration_confirm_message:
                                "This assistant is currently only stored in this browser. Saving stores it privately in your account so it is not lost. You can share it afterwards in the settings.",
                            local_migration_confirm_action: "Save",
                            local_migration_success_title: "Assistant saved",
                            local_migration_success_message: 'The assistant "{{title}}" was saved.',
                            local_migration_failed_title: "Assistant could not be saved",
                            local_migration_failed_default: "An error occurred while saving the assistant.",
                            deleted_badge: "Deleted",
                            deleted_state_title: "This community assistant is no longer available",
                            deleted_state_body: "The original assistant is no longer available or supported. You can no longer continue using it directly.",
                            deleted_state_body_continue:
                                "If you want to keep using this setup, save it as your own assistant. You can still inspect previous chats in read-only mode.",
                            discovery_deleted_hint:
                                "This community assistant was deleted by its creator and is no longer available. You can still view the previous chat history in read-only mode.",
                            deleted_chat_warning: "This assistant was deleted. The chat history is read-only.",
                            missing_state_title: "This assistant is no longer available",
                            missing_chat_warning:
                                "The assistant was deleted. Your chat history is preserved and can still be viewed. If you no longer need it, you can delete it.",
                            deleted_state_history_action: "Chat history",
                            deleted_state_no_history: "No local chat history is available for this assistant.",
                            legacy_state_title: "Deprecated Community Assistant",
                            legacy_state_hint:
                                "This community assistant is no longer supported. Past chat histories can still be viewed. Please delete this assistant if you no longer need it."
                        },
                        toolsselector: {
                            title: "Available tools",
                            select_all: "Select all",
                            none: "No tools available.",
                            apply: "Apply",
                            cancel: "Cancel"
                        },
                        globaltoasthandler: {
                            dismiss_aria_label: "Dismiss toast"
                        },
                        llmSelector: {
                            title: "Language Model Selection",
                            knowledge: "Knowledge cutoff",
                            context: "Context",
                            context_description: "How much text the model can take into account at once in a chat: messages, answers, and documents combined.",
                            cost: "Cost",
                            locked_by_assistant: "Set by this assistant",
                            rating: "{{value}} of {{max}}"
                        }
                    },
                    discovery: {
                        title: "Assistants",
                        subtitle: "Find and manage assistants for your recurring tasks.",
                        reset_mock_data: "Reset mock data",
                        reset_mock_data_confirm_title: "Reset mock data?",
                        reset_mock_data_confirm_message:
                            "The mock assistants and scenario data will be restored to their initial state. Your other local assistants and chats are kept."
                    },
                    ...tutorialsTranslations.EN
                }
            },
            BA: {
                translation: {
                    external_link: {
                        title: "Externe Verbindung affanga?",
                        description: "Der Link führt auf a Seitn außerhalb von de erlaubten Domänen.",
                        stripped_params: "Hinweis: Die Parameter von dera Verlinkung san aus Sicherheitsgründn entfernt worn.",
                        stripped_params_detail: "(Oiss noch „?“ und da Anker hinta „#“.)",
                        open: "Affanga",
                        cancel: "Obbrecha",
                        allow_session: "Für die URL nimmer nagfrong (dere Sitzung)"
                    },
                    document_library: documentLibraryTranslations.BA,
                    greetings: greetingTranslations.BA,
                    header: {
                        nutzungsbedingungen: "Gebrauchsvorschriftn",
                        create_assistant: "Assistenten erstoin",
                        go_to_tutorials_aria: "Zu de Tutorials und Anleitungen navigiern",
                        go_to_tutorials: "Tutorials"
                    },
                    keyboard_shortcuts: {
                        title: "Tastenkürzl",
                        new_chat: "Neian Chat startn",
                        toggle_sidebar: "Seitnleisten aufmacha oder zuamacha",
                        assistant_switcher: "Assistent wechsln (im laarn Chat)",
                        focus_composer: "Zum Eingabefeld springa",
                        show_overview: "Tastenkürzl ozoagn",
                        keys: {
                            ctrl: "Strg",
                            shift: "Umschalt",
                            space: "Leertastn",
                            escape: "Esc"
                        }
                    },
                    chat_header: {
                        free_chat: "Freier Chat",
                        switch_description: "Assistent wechsln",
                        new_chat_description: "Neian Chat startn, frei oder mit Assistent",
                        picker_label: "Assistent aussuacha",
                        search_placeholder: "Assistentn suacha",
                        recent: "Zletzt gnutzt",
                        own: "Eigene Assistentn",
                        subscribed: "Abonnierte Assistentn",
                        no_results: "Koane passendn Assistentn gfundn",
                        results_count_one: "1 Assistent gfundn",
                        results_count_other: "{{count}} Assistentn gfundn",
                        loading: "Assistentn wern glodn …",
                        load_error: "Assistentn ham ned glodn wern kenna.",
                        discover_all: "Olle Assistentn entdeckn",
                        restart_selection: "Neia Chat",
                        hint: {
                            title: "Nei: Assistent glei do aussuacha",
                            text: "Do wechslst zwischn freiem Chat und deine Assistentn. In am laffadn Chat startst damit an neian Chat.",
                            got_it: "Passt",
                            open_switcher: "Auswahl aufmacha",
                            close: "Hinweis zuamacha"
                        }
                    },
                    app_sidebar: {
                        home: "Home",
                        assistants: "Assistentn",
                        new_chat: "Neia Chat",
                        go_home: "Zruck auf d’Startseit navigiern",
                        go_assistants: "Zur Assistentn-Übersicht navigiern",
                        start_new_chat: "Neian Chat startn",
                        preferences_and_help: "Einstellungen und Hilfe",
                        open_navigation: "Seitnleisten aufmacha",
                        close_navigation: "Seitnleisten zuamacha",
                        resize_navigation: "Navigation am Rand umschoitn",
                        legal_review: "Rechtliche Obacht",
                        go_legal_review: "Rechtliche Obacht aufmacha",
                        admin_assistants: "Olle Assistenten",
                        go_admin_assistants: "Olle Assistenten aufmacha"
                    },
                    admin: {
                        legal_review: {
                            title: "Rechtliche Obacht’n",
                            subtitle: "Schau da Assistenten o, bei denen a möglicher Hochrisiko-Anwendungsfall vorliegen könnt.",
                            pending: "Obacht steht no aus",
                            version: "Version {{version}}",
                            reason_label: "Entscheidungs-Notiz",
                            reason_hint: "Schreib kurz hi, warumst des so entschieden host.",
                            approve: "Freigeben",
                            deactivate: "Deaktiviern",
                            empty: "All Assistenten san scho obacht word’n.",
                            load_failed: "D’Obacht-Warteschlang konnt ned g’lad’n werd’n.",
                            update_failed: "D’Obacht-Entscheidung konnt ned g’speichert werd’n.",
                            conflict: "Da Assistent is zwischendrin g’ändert word’n. D’Warteschlang is jetzt aktuell."
                        },
                        assistants: {
                            title: "Olle Assistenten",
                            subtitle: "Schau dir Assistenten, ihren Status, Zugriff und de aktuelle Konfiguration o.",
                            filters: "Assistenten filtern",
                            search_placeholder: "Assistenten nach Titel oder Beschreibung suacha",
                            all_states: "Olle Status",
                            state_active: "Aktiv",
                            state_pending: "Rechtliche Obacht steht aus",
                            state_inactive: "Inaktiv",
                            all_compliance: "Olle Compliance-Ergebnisse",
                            compliance_passed: "Prüfung bestanden",
                            compliance_high_risk: "Hochrisiko erkannt",
                            compliance_error: "Prüfung fehlgschlagn",
                            compliance_not_checked: "Ned geprüft",
                            all_access: "Olle Zugriffsarten",
                            access_private: "Privat",
                            access_public: "Öffentlich",
                            access_hierarchical: "Hierarchisch geteilt",
                            department_label: "Abteilung",
                            department_hint: "Berücksichtigt Assistenten aus dera Abteilung und übergeordneten Einheiten.",
                            department_placeholder: "Zum Beispiel: ITM",
                            sort_by: "Sortieren nach",
                            sort_order: "Sortierreihenfolge",
                            sort_updated: "Zuletzt aktualisiert",
                            sort_title: "Name",
                            sort_subscriptions: "Abos",
                            sort_desc: "Absteigend",
                            sort_asc: "Aufsteigend",
                            clear_filters: "Filter zurücksetzen",
                            load_failed: "De Assistentenliste konnt ned g’lad’n werd’n.",
                            empty: "Koane Assistenten passen zu de aktuellen Filter.",
                            results: "Assistenten",
                            no_description: "Koane Beschreibung vorhanden.",
                            version: "Version {{version}}",
                            updated: "Aktualisiert {{date}}",
                            subscribers: "{{count}} Abos",
                            unknown_owner: "Unbekannter Ersteller",
                            hierarchy: "Freigegeben für",
                            open_legal_review: "Rechtliche Obacht aufmacha",
                            load_more: "Weitere Assistenten laden",
                            featured: "Empfohlen",
                            remove_featured: "Empfohlen wegnehmen",
                            mark_featured: "Als empfohlen markieren"
                        },
                        mcp_tools: mcpToolsTranslations.BA
                    },
                    empty_chat: {
                        recent_assistants: "Zletzt gnutzt",
                        recommended_assistants: "Empfohlene Assistentn",
                        all_assistants: "Olle Assistentn",
                        recommended_badge: "Empfohlen"
                    },
                    chat: {
                        prompt: "Stell a Froog oder lad a Dokument hoch",
                        prompt_no_upload: "Stell a Froog",
                        answer_loading: "I bearbeit grad de Frog",
                        activity_running_tool: "Nimm grad {{tool}}",
                        activity_steps_one: "1 Schritt",
                        activity_steps_other: "{{count}} Schritt",
                        activity_step_failed: "ned highaut",
                        activity_step_rejected: "abglehnt",
                        activity_rejected_count: "{{count}} abglehnt",
                        tool_approval_title: "MUCGPT mog {{tool}} nutzn",
                        tool_approval_position: "{{current}} vo {{total}}",
                        tool_approval_sent: "De Angabn wern gschickt",
                        tool_approval_classification_public: "{{tool}} is nur für öffentliche Datn freigem",
                        tool_approval_classification_internal: "{{tool}} is für interne Datn freigem, ned für vertrauliche",
                        tool_approval_classification_confidential: "{{tool}} is a für vertrauliche Datn freigem",
                        tool_approval_approve: "Schicka",
                        tool_approval_reject: "Ned schicka",
                        tool_approval_approve_label: "Anfrog an {{tool}} schicka",
                        tool_approval_reject_label: "Anfrog an {{tool}} ned schicka",
                        image_show: "Bild zoagn",
                        image_hide: "Ned zoagn",
                        image_load_failed:
                            "Des Bild konnt ned ozoagt worn. D'Bild-Adress is vielleicht aus Sicherheitsgrindn gekirzt oda des Bild existeiat do nimma.",
                        image_load_too_small: "Des Bild is zu klean, dammas ozoagt.",
                        activity_failed_count: "{{count}} ned highaut",
                        activity_duration: "{{seconds}} s",
                        activity_evaluating: "I schau ma de Ergebnisse o",
                        activity_thinking_stages: ["I denk nach", "I denk no nach", "Des is a harte Nuss – glei hob i's"],
                        show_ag_ui_events: "AG-UI-Events ozoang",
                        usage_context: "Auslastung",
                        usage_context_summary: "Auslastung: {{used}} / {{max}} Tokens ({{percent}}%)",
                        usage_context_summary_no_max: "Auslastung: {{used}} Tokens",
                        usage_cost: "Kosten (geschätzt): {{cost}}",
                        usage_help_context:
                            "Im Kontextspeicher steckn de letzten Nachrichten. Wenn er vui is, ko MUCGPT koa neuchn Nachrichten mehr annehma, bis du an neuen Chat startest.",
                        usage_help_context_warning_lead: "Da Kontext wird knapp.",
                        usage_help_context_warning_detail: "Wenn er vui is, ko MUCGPT koa neuchn Nachrichten mehr annehma, bis du an neuen Chat startest.",
                        usage_nudge_warning_detail:
                            "An neuer Chat übernimmt den bisherigen Verlauf ned. Du kannst aa oafach weiterschreim, bis da Kontext vui is. Danach ko MUCGPT koa neuchn Nachrichten mehr annehma.",
                        usage_help_context_critical_lead: "Da Kontext is fast vui.",
                        usage_help_context_critical_detail: "Bald ko MUCGPT koa neuchn Nachrichten mehr annehma. Überleg dir, an neuen Chat zu starten.",
                        usage_full_warning_lead: "Da Kontext is vui.",
                        usage_full_warning_detail: "MUCGPT ko koa neuchn Nachrichten mehr annehma. Start an neuen Chat, wennst weiterschreim wuist.",
                        usage_nudge_title: "Der Chat werd scho recht lang.",
                        usage_nudge_description: "MUCGPT ko frühere Inhalte bald nimmer berücksichtigen.",
                        usage_nudge_later: "Später",
                        usage_warning_title: "Der Chat is sehr lang.",
                        usage_warning_description:
                            "An neuer Chat übernimmt den bisherigen Verlauf ned, gibt MUCGPT aber wieder vollen Kontext für neue Nachrichten.",
                        usage_start_new_chat: "Neian Chat startn",
                        usage_dismiss_warning: "Hinweis zumacha",
                        follow_up_actions: {
                            shorter: "Kürzer",
                            longer: "Länger",
                            formal: "Förmlicher",
                            informal: "Informeller",
                            shorter_prompt:
                                "Formulier dei letzte Nachricht zu am neuen kürzeren Text, der an ursprünglichen Inhalt in a kürzere und prägnantere Form wiedagibt. Der Text soidad die wichtigsten Informationen enthalten und as Verständnis des Lesers verbessern.",
                            longer_prompt:
                                "Formuliere dei letzte Nachricht zu am neuen längeren Text, der an ursprünglichen Inhalt erweitert und mit mehr Details und Hintergrundinformationen versehen is. Der Text soidad as Verständnis des Lesers vertiefen und a umfassendere Perspektive auf das Thema bieten.",
                            formal_prompt:
                                "Formuliere dei letzte Nachricht zu am neuen formellen Text, der an ursprünglichen Inhalt in na akademischen Schreibweise präsentiert. Der Text soidad a klare Struktur aufweisen, präzise und sachliche Ausdrucksweise benutzn und am Leser a professionelles Leseerlebnis bieten",
                            informal_prompt:
                                "Formuliere dei letzte Nachricht zu am neuen informelleren Text, der an ursprünglichen Inhalt in a lockeren Schreibweise wiedagibt. Dieser Text soi am Leser a ungezwungenes Leseerlebnis bieten, indem er leicht verständliche Sprache und gegebenenfalls auch humorvolle Elemente benutzt."
                        }
                    },
                    common: {
                        open_menu: "Menü aufmachn",
                        close_menu: "Menü zumachn",
                        info_link_button_label: "Weitere Informationen zu {{name}} (öffnet in neiem Tab)",
                        skip_to_content: "Glei zum Hauptinhalt hupfa",
                        main_navigation: "Haupt-Navigation",
                        home_link: "Zruck auf d’Startseit",
                        environment_label: "Umgebung: {{env}}",
                        footer_credit: "Made with ❤️ & ☕ by",
                        user_settings: "Nutzereinstellungen",
                        my_profile: "Mei Profil",
                        main_content: "Hauptinhalt",
                        settings: "Konfiguration",
                        language: "Sproch",
                        messages: "Nochrichten",
                        starter_prompts: "Startvorschläge",
                        sidebar_show: "Sidebar zoagn",
                        sidebar_hide: "Sidebar ausblenden",
                        cancel: "Obbrecha",
                        close: "Schließn",
                        create: "Anlegn",
                        back: "Zruck",
                        ok: "OK",
                        next: "Weida",
                        loading: "Lade Konfiguration...",
                        language_names: {
                            DE: "Deitsch",
                            EN: "Englisch",
                            BA: "Boarisch",
                            FR: "Französisch",
                            UK: "Ukrainisch"
                        },
                        edit: "Beorbeitn",
                        delete: "Löschn",
                        errors: {
                            config_not_loaded: "Konfiguration konnt ned g'laden werdn.",
                            failed_to_load_config: "Fehler beim Laden vo da Konfiguration.",
                            configuration_error: "Konfigurationsfehler",
                            unauthorized_title: "Zugriff verweigert",
                            unauthorized_message: "Servus {{name}}, du host koa Berechtigung, dass du auf desah Applikation zugreifen kannst.",
                            assistants_busy: "Assistenten san derzeit wenga hoicha Ofrong ned verfingbar. Bitte versuachs in a boar Minutn wieda.",
                            unauthorized_link_text: "Berechtigung holn",
                            provider: {
                                details: "Details zoagn",
                                details_title: "Fehlerdetails",
                                copy_details: "Details kopian",
                                details_copied: "Kopiat",
                                details_copy_failed: "Kopiern hod ned funkzioniart",
                                close_details: "Zuamacha",
                                unknown: "Im Chat is a Fejla aufgtret. Bitte versuach's amoi nei.",
                                document_unavailable:
                                    "Mindestns a oghängts Dokument is ned mehr verfügbar. Schau dn Status vo dei Dokumente unta „{{documents}}“ na.",
                                content_filter: "De Antwort is vom Inhaltsfilter blokiert worn. Da Chat ko an der Stej ned weitermachn.",
                                rate_limited: "Da KI-Diest is grad staak ausglastet. Bitte versuach's noch a Weile amoi.",
                                authentication: "De Ammedung beim KI-Diest is fehlgschlogt. Bitte wend di on'n Support.",
                                permission_denied: "MUCGPT deaf des Modell ned vawendn. Bitte wend di on'n Support.",
                                model_not_found: "Des ausewölte Modell is beim KI-Diest ned verfügbar. Bitte wöhä eir onders Modell.",
                                context_length_exceeded: "De Untaholting is z'lang fer des Modell. Ofang a naichn Chat oda künz de Nochricht.",
                                request_timeout: "Da KI-Diest hot ned rechtzeitig geantwortet. Bitte versuach's amoi nei.",
                                connection_error: "Da KI-Diest is grad ned erreichbor. Bitte versuach's spader noi.",
                                server_error: "Da KI-Diest mödt on inern Fejla. Bitte versuach's spader noi."
                            }
                        }
                    },
                    canvas: {
                        toggle: "Canvas aufmacha",
                        panel_title: "Canvas",
                        status_writing: "Agent schreibt…",
                        limit_warning: "Text zu lang: da ausgegraute Bereich wird vom Agenten ned glesen, bleibts aber im Chat gspeichert.",
                        limit_reject_blocked: "Di Änderung hod ned verworfn werne köna. Kiaz den Text außahoib vo de markiertn Änderunga und versuachs nomoi.",
                        limit_persist_notice:
                            "Des Dokument is gräßer wias Speichan-Limit. Es bleibd lesbar und exportierbar, oba da Agent bearbatd es ned — mach an Inhalt kleana, damid da Agent wida bearbatn ko.",
                        split_divider: "Canvas-Breit apassn",
                        empty_state: "Loarer Canvas",
                        empty_state_hint: "Schreib do dein Entwurf hi oda loss den Agenten an easchtn Text macha.",
                        context_menu: {
                            open: "Canvas-Aktionen",
                            insert_into_chat: "In Chat übernehma",
                            agent_revise: "Agent soi des überarbeite",
                            agent_revise_template: "Bitte überarbeit da folgende markierte Text aus'm Canvas:\n\n{{selection}}"
                        },
                        review: {
                            pending_one: "1 Änderung zum Prüfa",
                            pending_other: "{{count}} Änderungen zum Prüfa",
                            hint: "Klick auf neu markiertn Text, um de Änderung z' übernehma. Auf durchgstrichna entfernten Text klicka, um eahm abz'lehna. De Schaltflächn ✓ und ✕ bei jeder Änderung machn des a per Tastatur. Ned ogschaugte Änderungen wern bei da nächstn Nochricht an Assistentn automatisch übernomma.",
                            accept_all: "Alle übernehma",
                            reject_all: "Alle ab'lehna",
                            added_text: "Dazugfügter Text:",
                            removed_text: "Entfernter Text:",
                            accept_new: "Neien Text übernehma",
                            keep_old: "Altn Text behoidn",
                            remove_old: "Altn Text entfern",
                            remove_new: "Neien Text entfern"
                        },
                        toolbar: {
                            label: "Canvas-Werkzeig",
                            undo: "Rückgängig",
                            redo: "Wiedaherstejn",
                            bold: "Fett",
                            italic: "Kursiv",
                            underline: "Unterstrichen",
                            heading_1: "Überschrift 1",
                            heading_2: "Überschrift 2",
                            heading_3: "Überschrift 3",
                            bullet_list: "Aufzählung",
                            ordered_list: "Nummerierte Listn",
                            insert_table: "Tabelle eifügn",
                            table_add_row_above: "Zeile obahoib eifügn",
                            table_add_row_below: "Zeile untahoib eifügn",
                            table_add_column_before: "Spoidn davoa eifügn",
                            table_add_column_after: "Spoidn danoch eifügn",
                            table_delete_row: "Zeile löschn",
                            table_delete_column: "Spoidn löschn",
                            table_delete_table: "Tabelle löschn",
                            save_version: "Version speichan",
                            export: "Export",
                            export_md: "Markdown (.md)",
                            export_pdf: "PDF (.pdf)",
                            export_word: "Word (.docx)",
                            export_excel: "Excel (.xlsx)",
                            export_failed: "Export is feigschlogn",
                            export_started: "Export erstellt – '{{filename}}' is in deine Downloads gspeichert worn.",
                            export_failed_message: "Da Export noch {{target}} is feigschlogn. Bitte versuach's no amoi.",
                            export_images_failed_title: "Einige Bilder fejn im Export '{{filename}}'",
                            export_images_failed_intro: "Dene Bilder konnt'n ned in an Export aufgnumma wer'n:",
                            export_images_failure_forbidden_one: "1 Bild derf ned automatisch obalada worn",
                            export_images_failure_forbidden_other: "{{count}} Bilder derf'n ned automatisch obalada worn",
                            export_images_failure_unsupported_one: "1 Bild hot an Dateityp, den da Export ned understitzt",
                            export_images_failure_unsupported_other: "{{count}} Bilder ham an Dateityp, den da Export ned understitzt",
                            export_images_failure_too_large_one: "1 Bild is for'n Export zu grouß",
                            export_images_failure_too_large_other: "{{count}} Bilder san for'n Export zu grouß",
                            export_images_failure_error_one: "1 Bild-URL konnt wega am Fehla ned obalada worn",
                            export_images_failure_error_other: "{{count}} Bild-URLs konnt'n wega am Fehla ned obalada worn",
                            export_images_failure_load_failed_one: "1 Bild-URL konnt ned glodn worn",
                            export_images_failure_load_failed_other: "{{count}} Bild-URLs konnt'n ned glodn worn",
                            close: "Canvas schließn"
                        },
                        fragment: {
                            title: "Canvas",
                            copy: "In Canvas übernehma",
                            copy_tooltip: "Macht den Canvas auf und setzt sein Inhalt auf den Text"
                        },
                        versions: {
                            title: "Versionen",
                            manual_group: "Gspeicherte Versionen",
                            auto_group: "Verlauf",
                            restore: "Wiedaherstejn",
                            close: "Versionen schliaßn",
                            diff_caption: "Untaschied zum aktuelln Text",
                            no_difference: "Koan Untaschied zum aktuelln Text",
                            empty: "No koane Versionen gspeichert.",
                            source_manual: "Manuell gspeichert",
                            source_agent: "Vor da Agent-Änderung",
                            source_agent_result: "Nach da Agent-Änderung",
                            source_restore: "Wiedahergstellt",
                            source_restore_before: "Vor da Wiederherstellung",
                            source_autosave: "Automatisch gsichert",
                            source_cleared: "Gleert",
                            source_local: "Nur lokal (überschrieben)"
                        }
                    },
                    version: {
                        header: "Wos gibts neis?",
                        added: "Nei",
                        fixed: "Fehla beseitigt",
                        changed: "Änderunga"
                    },
                    components: {
                        table_renderer: {
                            download_csv: "Als CSV runterladn",
                            table_aria_label: "Datentabell"
                        },
                        assistant_chat: {
                            actions: "Aktionen",

                            load_assistant_failed: "Assistent konnt ned geladen werd'n",
                            assistant_not_found: "Assistent wurde ned g'funden",
                            load_assistant_failed_message: "Beim Laden vom Assistenten is a Fehler aufgetreten",
                            load_chat_failed: "Chat konnt ned geladen werd'n",
                            load_chat_failed_message: "Beim Laden vom Chatverlauf is a Fehler aufgetreten",

                            delete_assistant_success: "Assistent is g'schufft worden",
                            delete_assistant_success_message: "Da Assistent '{{title}}' is erfolgreich g'schufft worden",
                            delete_assistant_failed: "Assistent konnt ned g'schufft werd'n",
                            delete_assistant_failed_message: "Beim Löschn vom Assistenten is a Fehler aufgetreten",

                            update_assistant_success: "Assistent is aktualisiert worden",
                            update_assistant_success_message: "Da Assistent '{{title}}' is erfolgreich aktualisiert worden",
                            update_assistant_failed: "Assistent konnt ned aktualisiert werd'n",
                            update_assistant_failed_message: "Beim Aktualisiern vom Assistent'n is a Fehla aufg'reng",
                            default_model_unavailable: "Standard-Modell ned verfügbar",
                            default_model_unavailable_message: "Des eigstellt Standard-Modell '{{modelName}}' gibts nimma. Bitte such da a anders Modell aus."
                        },
                        assistant_stats: {
                            title: "Assistenten-Statistikn",
                            visibility_label: "Sichtbarkeit:",
                            visibility_visible: "Sichtbar",
                            visibility_invisible: "Unsichtbar",
                            publication_label: "Veröffentlichung:",
                            publication_public: "Öffentlich",
                            publication_departments: "Sichtbar für {{count}} Abteilungen",
                            subscriptions_label: "Abonnements:",
                            version_label: "Version:"
                        },
                        not_subscribed_dialog: {
                            subscribe_title: "Assistenten abonnieren",
                            subscribe_message: "Du hosd'n Assistenten '{{assistantTitle}}' no ned abonniert. Möchst'n jetzt abonnieren?",
                            subscribe_info: "Durch's Abonnieren kriagst Zugriff auf alle Funktionen von dem Assistenten.",
                            subscribe_button: "Abonnieren",
                            subscribe_success: "Erfolgreich abonniert",
                            subscribe_success_message: "Du hosd'n Assistenten '{{assistantTitle}}' erfolgreich abonniert",
                            no_access_title: "Koa Zugriff",
                            no_access_message: "Du hosd koan Zugriff auf'n Assistenten '{{assistantTitle}}'.",
                            no_access_info: "Bitte wend di an'n Ersteller vom Assistenten, damit'd Zugriff kriagst."
                        },
                        department_dropdown: {
                            placeholder: "Suach Abteilung...",
                            no_matches: "Koin Treffer",
                            own_department_label: "(Dei Abteilung)",
                            load_error: "Konnte Verzeichnis ned lodn",
                            collapse: "Zammklappn",
                            expand: "Aufklappn",
                            me: "I",
                            loading: "Lodt...",
                            loading_short: "...",
                            clear_all: "Ois wecka",
                            remove_department: "Abteilung {{name}} wecka"
                        },
                        terms_of_use: {
                            label: "Nutzungsbedingunga",
                            acceptance_required: "Nutzungsbedingunga (Zustimmung erforderlich)",
                            accept: "Zustimm'n"
                        },
                        versioninfo: {
                            label: "Version",
                            details: "Versionsdetails",
                            whats_new: "Wos gibt's Nei's?"
                        },
                        feedback: {
                            aria_label: "Feedback per E-Mail schick'n",
                            label: "Feedback"
                        },
                        faqbutton: {
                            label: "Frogn & Antwortn",
                            aria_label: "Frogn und Antwortn aufmach'n"
                        },
                        announcements: {
                            info: "Hinweis",
                            warning: "Warnung",
                            dismiss_info: "Hinweis zuamacha",
                            dismiss_warning: "Warnung zuamacha"
                        },
                        incident_report_button: {
                            label: "Störung melden",
                            aria_label: "Störung melden"
                        },
                        feature_request_button: {
                            label: "Vobessarungswünsch",
                            aria_label: "Vobessarungswünsch"
                        },
                        theme_selector: {
                            label: "Design",
                            light: "Hell",
                            dark: "Dunkl",
                            system: "System"
                        },
                        sumlength: {
                            sentences: "Zwoa Sätzen",
                            bullets: "Fünf Stichpunkten",
                            quarter: "Viertl vo da Läng"
                        },
                        answererror: {
                            retry: "No amoi probiern",
                            copy: "Antwort kopieren",
                            unformat: "Unformatierte Antwort"
                        },
                        answer: {
                            regenerate: "No amoi probiern"
                        },
                        mindmap: {
                            download: "Obalada",
                            reset: "Oisicht zrucksetzn",
                            source: "Datenoisicht",
                            mindmap: "Mindmapoisicht",
                            exitFullscreen: "Vollbildmodus verlass'n",
                            fullscreen: "Vollbildmodus",
                            loading: "Lade Mindmap...",
                            errors: {
                                insufficientContent: "Zu wenig Inhalt für a Mindmap",
                                transformationError: "Mindmap konnt ned erstellt werd'n"
                            }
                        },
                        mermaid: {
                            download: "Schau-Buidl obalada",
                            render: "Zeichne Schau-Buidl...",
                            error: "Des Schau-Buidl ko leiwa net duagstellt wern, wei's Fehla håd.",
                            zoomIn: "Vergrößern",
                            zoomOut: "Verkleinern",
                            resetZoom: "Zoom zrucksetzn",
                            panHint: "Ziahn zum Veschibn • Strg+Mausradl zum Zoomen • Doppelklick zum Zrucksetzn",
                            zoomHint: "Strg+Mausradl zum Zoomen • Doppelklick zum Anpassn"
                        },
                        drawio: {
                            download: "Schau-Buidl obalada",
                            render: "Zeichne Schau-Buidl...",
                            error: "Des draw.io-Schau-Buidl ko leiwa net duagstellt wern, wei's Fehla håd.",
                            charactersWritten: "Zeichn gschriebn"
                        },
                        sumanswer: {
                            header: "Einzigartige Schwerpunkte:",
                            alternative: "Zsammanfassung ",
                            copy: "Zsammanfassung kopiern"
                        },
                        questioninput: {
                            tokensused: "Token vabrocht",
                            limit: ". Oide Eingabn wean bei da Generierung ned mit einbezogn!",
                            errorhint: "MUCGPT kann a Schmarrn macha. Schau oba wichtige Informationen stimma.",
                            high_risk_hint: "Für <tutorial>Hochrisiko-Zweck</tutorial> nach da KI-Verordnung derf ma MUCGPT ned hernehma.",
                            toolsselectorbutton_tooltip: "Werkzeig aussuachn",
                            tool_header: "Zusätzliche Werkzeig auswähln:",
                            send_question: "Froog senden",
                            tools: "Werkzeig",
                            active_tools: "Aktive Werkzeig: {{tools}}",
                            assistant_tools_section: "Vom Assistentn vorgem",
                            optional_tools_section: "Weiterne Werkzeig"
                        },
                        microphonebutton: {
                            record: "Sprocheingob startn",
                            stop: "Aufnahm beenden",
                            transcribing: "Transkribier...",
                            loading_model: "Modell wead gladn..."
                        },
                        transcription: {
                            beta: "Beta",
                            setup_tooltip: "Sprachmodell obaladn",
                            download: "Modell obaladn",
                            retry: "No amoi vasuacha",
                            redownload: "Nei obaladn",
                            cancel_download: "Download obbrecha",
                            downloading: "Modell wiad obaladn ({{progress}} %{{mb}})",
                            loading: "Sprachmodell wiad gladn …",
                            load_timeout: "Des Sprachmodell kunnt ned gladn wern (Zeitibaschreitung).",
                            not_downloaded_hint: "Lafft komplett im Browser · amoi obagladn nötig",
                            unverified: "Des Sprachmodell is scho do, konnt aber ned gladn wern. Da Zwischaspeicha kunnt beschädigt sei.",
                            webgpu_only_error: "Des Modell braucht WebGPU, des in deim Browser ned verfügbar is.",
                            language_unsupported: "De auswohde Sproch werd von dem Sprachmodell ned unterstützt.",
                            size_hint: "Greß: {{size}}",
                            delete_model: "Modell löschn"
                        },
                        suminput: {
                            tokensused: "Token vabrocht",
                            limit: ". Oide Eingabn wean bei da Generierung ned mit einbezogn!",
                            removedocument: "Dokument löschn"
                        },
                        assistantsettingsdrawer: {
                            expand: "Ansicht erweitern",
                            collapse: "Ansicht einklapp'n",
                            delete: "Assistent löschn",
                            edit: "Assistent bearbeit'n",
                            finish_edit: "Bearbeitung abschließ'n",
                            show_configurations: "Konfigurationen anzeigen",
                            close_configurations: "Konfigurationen schließen",
                            "unpublish-button": "Veröffentlichung aufheb'n",
                            "remove-assistant": "Assistent entfern'n",
                            publish: "Veröffentlich'n",
                            unpublish: "Nimma veröffentlich'n",
                            export: "Exportier'n",
                            export_failed: "Da Assistent konnt ned exportiert werd'n",
                            deleted_warning: "Der Assistent is aus da Community glöscht wordn und is nimma verfügbar."
                        },
                        answericon: {
                            label: "MUCGPT Nochricht"
                        },
                        usericon: {
                            label: "Dei Nochricht"
                        },
                        example: {
                            label: "Beispui"
                        },
                        deleteMessage: {
                            label: "Nachricht zruckziang"
                        },
                        user_message: {
                            show_more: "Mehr anzeign",
                            show_less: "Weniger anzeign"
                        },
                        follow_up_action: {
                            name: "Vogschlagene Antworten"
                        },
                        history: {
                            history: "Historie",
                            recents_label: "Letzte Chats",
                            newchat: "Gib dem Chat an nein Nama:",
                            options: "Chat-Optionen",
                            rename: "Chat Umbenenna",
                            delete: "Chat Löschn",
                            delete_confirm_title: "Chat „{{name}}“ löschen?",
                            delete_confirm_message: "Da ganze Verlauf wird dauerhaft glöscht. Des ko ned rückgängig gmacht werdn.",
                            delete_success_title: "Chat glöscht",
                            delete_success_message: '"{{name}}" is glöscht wordn.',
                            delete_chats_success_title: "Chats san glöscht wordn",
                            delete_chats_success_message: "De Chats vom Assistentn san glöscht wordn.",
                            delete_failed_title: "Chat konnt ned glöscht werdn",
                            delete_failed_message: '"{{name}}" konnt ned glöscht werdn. Probier es bitte no amoi.',
                            rename_failed_title: "Chat konnt ned umbenannt werdn",
                            rename_failed_message: "Der Chat konnt ned umbenannt werdn. Probier es bitte no amoi.",
                            favorite_failed_title: "Chat konnt ned aktualisiert werdn",
                            favorite_failed_message: "Die Pin-Einstellung konnt ned gspeichert werdn. Probier es bitte no amoi.",
                            pin_chat: "Chat anpinnen",
                            unpin_chat: "Chat nimmer anpinnen",
                            loading: "Historie werd glodn",
                            empty: "Koane Chats vorhanden",
                            empty_assistant: "Koane Chats mit dem Assistentn",
                            all_chats: "Alle",
                            current_assistant: "Der Assistent",
                            unnamed_chat: "Unbenannter Chat",
                            show_history: "Historie ozoang"
                        },
                        add_assistant_button: {
                            add_assistant: "Nei anlegn"
                        },
                        import_assistant: {
                            import: "Importiern",
                            import_error: "Import fehlgschlogn",
                            import_failed: "De Datei konnt ned importiert werdn",
                            unsupported_filename:
                                "Nua Dateien mit genau oana Dateiendung .json kennan importiert werdn. Dateien wia assistant.exe.json san ned erlaubt.",
                            malformed_json: "De Datei enthuit koa gültigs JSON. Exportier den Assistentn no amoi und probier's dann no amoi.",
                            invalid_structure:
                                "De JSON-Datei is gültig, oba koan unterstütztn Assistentn-Export. Erforderliche Daten fehln oda ham a ungültigs Format.",
                            import_invalid_format: "Ungültigs Dateiformat. De Datei muass an Titel und System-Prompt enthoidn.",
                            draft_exists_title: "Vorhandenen Entwurf überschreibn?",
                            draft_exists_message: "Du host scho an ungspeichertn Assistentn-Entwurf. Beim Importiern wead der Entwurf überschriebn.",
                            draft_exists_overwrite: "Überschreibn",
                            draft_exists_open: "Vorhandenen Entwurf aufmachn"
                        },
                        assistant_preview: {
                            title: "Vorschau-Chat",
                            welcome: "Probier deinen Assistentn do aus. De Unterhaltung wead ned gspeichert.",
                            reset: "Chat leeren",
                            resize: "Vorschau-Breitn oschtoin",
                            hide: "Vorschau ausblendn",
                            show: "Vorschau zoagn"
                        },
                        assistant_editor: {
                            // Page titles (differ between create and edit)
                            create_title: "An neia Assistentn o'legn",
                            edit_title: "Assistent bearbeiten",
                            page_helper_create:
                                "Erstell an Assistentn für an klaren Anwendungsfall. Leg fest, wos er doa soi, wia er se verhoit und welche Werkzeig er nutzen derf.",
                            page_helper_edit: "Bearbeit Aufgabe, Verhoitn und Werkzeig von dem Assistentn. Änderungen gelten für künftige Unterhaltungen.",
                            builder_main_label: "Assistent konfigurieren",
                            action_status_required_open: "Pflichtfelder offen",
                            action_status_ready_create: "Bereit zum Erstellen",
                            action_status_ready_save: "Bereit zum Speichern",
                            action_status_read_only: "Nur lesbar",
                            pending_review_notice:
                                "Da Assistent werd grad rechtlich obacht, wia’s da EU-AI-ACT vorgibt. Da Ersteller oder d’Erstellerin derf no weiter dran basteln, aber g’chatten derfst erst wieder, wenn d’Obacht vorbei is.",
                            inactive_notice: "Da Assistent is vo de Admins deaktiviert word’n und kann grad ned zum Ratschn verwendet werd’n.",

                            // Create-only: Mode selector
                            subtitle_mode_select: "Wia möchst da starten?",
                            create_manually: "Selber mocha",
                            create_manually_description: "Fang von vorn o. Leg Werkzeig, Verhoitn und Prompts selber fest.",
                            create_manually_hint: "Für volle Kontrolle von Anfang o",
                            generate_with_mucgpt: "Mit MUCGPT generieren",
                            generate_with_mucgpt_description: "Beschreib dei Anforderungen und lass MUCGPT de Konfiguration generieren.",
                            generate_with_mucgpt_hint: "Für an schnellen ersten Entwurf",
                            recommended: "Empfohlen",

                            // Create-only: AI description input
                            subtitle_ai_input: "Beschreib dei'n Assistenten und erstell an ersten Entwurf",
                            ai_input_label: "Was soi dei'n Assistent doa?",
                            ai_input_placeholder: "Zum Beispiel: Der Assistent übersetzt ois, was'd eam gibst, ins Englische.",
                            try_example: "BEISPUI AUSPROBIERN:",
                            generate_button: "Assistentn generieren",
                            generating: "Wird generiert...",
                            description_required: "Bittschön gib a Beschreibung ei, damit MUCGPT den Assistentn generieren ko",
                            example_one: "Beispui 1: Übersetzer",
                            example_two: "Beispui 2: Email",
                            example_three: "Beispui 3: Synonyme",
                            create_example_one: "Englisch Übersetzer: Dea Assistent übersetzt den eingemen Text ins Englische.",
                            create_example_two: "Der Assistent is a Mitarbatr dea Stod Minga und antwortet höflich sowie individuell af de eingehnden E-Mails.",
                            create_example_three:
                                "Der Assistent erstäit fia des eingeme Wort oda den eingemen Satz zehn verschiedene Umformulierungen oda Synonyme.",

                            // Shared field labels
                            title: "Titel",
                            title_placeholder: "Zum Beispiel: Englisch-Ibasatza",
                            description: "Beschreibung",
                            description_placeholder: "Zum Beispiel: Der Assistent übersetzt ois, was'd eam gibst, ins Englische.",
                            info_link: "Weiterführender Link",
                            info_link_placeholder: "https://wiki.beispiel.de/mein-assistent",
                            info_link_description: "Externe Seite mit weiteren Informationen zu diesem Assistenten, z. B. a Team-Wiki oder a Handbuch.",
                            info_link_invalid: "Bitte gib a gültige https-URL ei.",
                            default_assistant_title: "Assistent",
                            default_assistant_description: "Assistent",
                            system_prompt: "System-Prompt",
                            system_prompt_description:
                                "De Grundanweisung fürn Assistentn. Sie legt sei Rolle, Aufgabn und Verhoitensregeln für Antworten fest.",
                            system_prompt_locked_during_check: "Da System-Prompt is gsperrt, solang de Prüfung lafft.",
                            prompt_placeholder:
                                "Du bist a Assistent für E-Mails.\n\nAufgabe:\nSchreib kurze und feine Entwürfe.\n\nRegeln:\n- Verwende de Höflichkeitsform (Sie).\n- Fass di kurz.",

                            // Settings section headers
                            section_basic: "Grundlegnde Infos",
                            section_instructions: "Instruktiona",
                            section_behaviour: "Modell & Generierung",
                            section_tools: "Werkzeig",
                            section_conversation_options: "Unterhaltungsoptionen",
                            section_access: "Zugriff & Sichtbarkeit",
                            section_review: "Einhaltung vom Hochrisiko-Verbot",

                            // Review section
                            review_confirmation_label: "I bstätig, dass der Assistent net für an in MUCGPT unzulässign Hochrisiko-Zweck herghalten soi.",
                            review_required_hint: "De Bstätigung braucht ma, damit ma an Assistenten erstelln oda speichern ko.",
                            review_intro_description:
                                "Hochrisiko-KI-Systeme san nach da Verordnung über künstliche Intelligenz (KI-Verordnung) vo da Europäischen Union zwar ned verboten, oba streng geregelt. De Einhaltung vo de entsprechenden gesetzlichen Pflichten is in MUCGPT ned umsetzbar. Drum is es nach de {{termsLink}} ned erlaubt, MUCGPT für Hochrisiko-Zweck herzunehmen.",
                            review_terms_link: "Nutzungsbedingungen",
                            review_intro_description_2:
                                "Des Verbot bezieht si auf de Verwendungszweck, durch de KI-Systeme nach da KI-Verordnung ois Hochrisiko-KI-Systeme eingestuft wern. De KI-Verordnung stuft KI-Systeme unter anderem dann ois Hochrisiko-KI-Systeme ei, wenn's bestimmungsgemäß oan vo de in Anhang III aufgeführten Verwendungszweck dienen soi und a erhebliches Risiko für de Gesundheit, Sicherheit oder Grundrechte natürlicher Personen besteht. De in Anhang III aufgeführten Verwendungszweck betreffen unter anderem Bereiche wia Buidung, Personal, öffentliche Leistunga und Migration.",
                            review_check_title: "Anweisungen prüfa",
                            review_check_description: "Prüf den Systemprompt vom Assistentn auf mögliche Hochrisiko-Zweck.",
                            review_check_learn_more: "Mehr über Hochrisiko-Zweck erfahrn",
                            review_check_supplement:
                                "De Prüfung is bloß a erste, grobe Orientierung und koane menschliche juristische Prüfung ersetzen. Wennst da unsicher bist, wend di an de für dein Bereich zuständige Rechtsabteilung oder schick den Prompt ned o bzw. erstell den Assistenten ned.",
                            review_check_start: "Prüfung starten",
                            review_check_recheck: "Nochamoi prüfa",
                            review_check_running: "Prüfung lafft...",
                            review_result_passed_title: "Olle Prüfungen bestandn",
                            review_result_passed_description:
                                "Es san koane Hinweis auf an Hochrisiko-Zweck gfundn worn. De Prüfung is bloß a Orientierung. Bitte bestätig no, dass da Assistent für koan unzulässigen Hochrisiko-Zweck eigsetzt wird.",
                            review_result_warning_title: "Hinweis auf an möglichen Hochrisiko-Zweck.",
                            review_result_warning_guidance:
                                "Bitte prüf den Systemprompt und änder ihn gegebenenfalls, sodass koa unzulässiger Hochrisiko-Zweck verfolgt wird.",
                            review_result_error_title: "Prüfung fehlgschlogn",
                            review_result_error_description: "De Prüfung hod net klappt. Speichern geht erst noch ana erfolgreichen erneuten Prüfung.",
                            review_result_outdated_title: "Ergebnis nimma aktuell",
                            review_result_outdated_description:
                                "Da System-Prompt is noch der Prüfung gändert worn. De Hinweis ghean zua vorherign Fassung. Stort de Prüfung nochamoi, damitst a aktuells Ergebnis kriagst.",
                            review_confirmation_label_high_risk:
                                "I hob ma de Hinweis oogschaut und bestätig, dass der Assistent net für an in MUCGPT unzulässigen Hochrisiko-Zweck eigsetzt wern soi.",
                            review_category_migration_asylum_border: "Migration, Asyl und Grenzkontrolle",
                            review_category_public_services_access: "Zuagang zu öffentliche Leistunga",
                            review_category_hr_employment: "Beschäftigung und Personal",
                            review_category_education: "Buidung und Berufsbuidung",

                            // Advanced settings fields
                            creativity: "Antwortstil",
                            creativity_placeholder: "Wähl an Antwortstil...",
                            creativity_low: "Präzise",
                            creativity_medium: "Ausgewogen",
                            creativity_high: "Kreativ",
                            creativity_description: "Steuert, wie frei der Assistent formuliert und Vorschläge entwickelt.",
                            creativity_low_description: "Präzise: Antworten bleiben nah an der Aufgabe und vermeiden unnötige Varianten.",
                            creativity_medium_description: "Ausgewogen: Gute Balance aus verlässlichen Antworten und flexibler Formulierung.",
                            creativity_high_description:
                                "Kreativ: Mehr Spielraum für Ideen, alternative Formulierungen und ungewöhnlichere Vorschläge, hält sich aber weniger strikt an Anweisungen.",
                            default_model: "Festglegts Modell",
                            default_model_description: "Dieses Modell wird für alle Unterhaltungen verwendet. Nutzer können kein anderes Modell auswählen.",
                            default_model_placeholder: "Such da a Modell aus...",
                            no_default_model: "Im Chat wählbar",
                            no_default_model_description:
                                "D'Leit kenna im Chat frei aus olle grad verfügbaren Modelle wähln. D'Auswahl is ned auf oa Modell beschränkt.",
                            departments: "Abteilungen",
                            departments_info:
                                "Des san de Abteilungen, de Zugriff auf den Assistenten ham. Olle Abteilungen in da Hierarchie unter de ausgsuachten Abteilungen ham a Zugriff.",

                            // Follow-up actions
                            follow_up_actions: "Folgeaktionen",
                            follow_up_actions_description: "Aktionen, de nach ana Antwort ois nächster Schritt ogbotn werdn.",
                            follow_up_action_label_placeholder: "z. B. Kürzer macha",
                            follow_up_action_display_text: "Anzeigetext",
                            follow_up_action_prompt: "Prompt",
                            follow_up_action_untitled: "Neue Folgeaktion",
                            finish_follow_up_action_edit: "Fertig",
                            follow_up_action_text_placeholder: "z. B. Formulier de letzte Antwort kürzer und behalt de wichtigsten Punkte bei.",
                            add_follow_up_action: "Hinzufügn",
                            follow_up_actions_empty_title: "Koane Folgeaktionen",
                            follow_up_actions_empty_description:
                                "Füg Aktionen hinzu, de nach ana Antwort ogbotn werdn, zum Beispiel kürzen oder einfacher macha.",

                            // Starter prompts
                            starter_prompts: "Startvorschläge",
                            starter_prompts_description: "Typische Aufgaben, de beim Öffnen vom Assistenten ozoagt werdn.",
                            starter_prompt_display_text: "Anzeigetext",
                            starter_prompt_prompt: "Prompt",
                            starter_prompt_untitled: "Neuer Startvorschlag",
                            finish_starter_prompt_edit: "Fertig",
                            starter_prompt_text_placeholder: "z. B. E-Mail an Bürgerin formuliern",
                            starter_prompt_value_placeholder:
                                "z. B. Formulier a freundliche und verständliche E-Mail an a Bürgerin, de nachm Bearbeitungsstand von ihrm Antrag fragt. Erklär, dass de Prüfung no lafft, nenn koane konkretn Fristn und biet o, fehlende Unterlagen nachzureichn.",
                            add_starter_prompt: "Hinzufügn",
                            starter_prompts_empty_title: "Koane Startvorschläge",
                            starter_prompts_empty_description: "Füg typische Aufgaben hinzu, damit Nutzende schneller ins Gespräch kemma.",

                            // DnD / list controls
                            drag_to_reorder: "Ziagn zum Nei-Ordna",
                            dnd_aria_label: "Element {{position}} vo {{total}} nei ordna",
                            move_up: "Nach obm",
                            move_down: "Nach untn",
                            remove: "Entfernen",

                            // Save feedback
                            save: "Speichan",
                            saved_successfully: "Erfolgreich gspeichert!",
                            assistant_saved_description: "Der Assistent {{assistantName}} is jetzt erfolgreich g'speichert.",
                            assistant_saved_success: "Assistent erfolgreich gspeichert!",
                            assistant_saved_message: 'Dei Assistent "{{title}}" is erfolgreich erstellt und gspeichert wordn.',

                            // Error messages
                            assistant_creation_failed: "Assistent konnt ned erstellt werdn",
                            save_config_failed: "Speichern vo da Assistenten-Konfiguration is fehlgschlogn",
                            assistant_save_failed: "Speichern vom Assistenten is fehlgschlogn",
                            compliance_not_persisted_title: "Assistent gspeichert, Prüfergebnis ned gspeichert",
                            compliance_not_persisted_message:
                                "Des letzde Prüfergebnis hod da Server ned verifiziern kenna und hods drum ned mitgspreichert. Da Assistent is trotzdem gspeichert worn.",
                            compliance_verification_failed_actionable:
                                "De Compliance-Prüfung hod da Server ned verifiziern kenna. Bitte stoat de Prüfung noamoi und speicher erst noch ana erfolgreichen Prüfung. Wenn's Problem bleibt, meld di bei da Administration.",
                            assistant_generated_success: "Assistent erfolgreich generiert!",
                            assistant_generated_message: "Dei Assistent-Konfiguration is generiert wordn. Du kannst sie jetzt überprüfn und anpassn.",
                            assistant_generation_failed: "Generierung vo da Assistenten-Konfiguration is fehlgschlogn",

                            // Discard confirmation
                            discard_title: "Änderungen verwerfn?",
                            discard_message: "Dei ungspeichertn Änderungen gengan verlorn.",
                            discard_confirm_label: "Verwerfn",
                            discard_cancel_label: "Weida bearbeitn"
                        },
                        expandable_textarea: {
                            default_title: "Bearbeiten"
                        },
                        publish_assistant_dialog: {
                            title: "Assistent veröffentlcha",
                            version: "Version",
                            assistant_info_title: "Unbenannter Assistent",
                            assistant_info_description: "Koa Beschreibung verfügbar",
                            important_info_title: "Wichtige Hinweise",
                            important_info_items: {
                                item1: "Da Assistent wird entsprechend vo deiner Auswahl verfügbar gmacht",
                                item2: "Veröffentlichte Assistentn können vo de berechtigten Nutzer verwendet werdn",
                                item3: "De Veröffentlichung ko später geändert oder zruckgnomma werdn"
                            },
                            publication_options_title: "Veröffentlichungsoptionen",
                            visibility_public: "Öffentlich sichtbar",
                            visibility_private: "Privat (nur üba Link)",
                            visibility_public_description: "Assistent erscheint in da öffentlichen Assistent-Liste",
                            visibility_private_description: "Assistent is nur üba'n direkten Link erreichbar",
                            direct_link_label: "Direkter Assistent-Link:",
                            copy_link_tooltip: "Link in Zwischenablage kopiern",
                            copy_link_aria: "Link kopiern",
                            departments_title: "Veröffentlcha für Abteilungen",
                            departments_description: "Such de Abteilungen aus, für de da Assistent verfügbar sei soll:",
                            no_departments_selected:
                                "Koane Abteilungen ausgewählt – de Veröffentlichung werd verhindert, bis mindestens a Abteilung ausgewählt wurd.",
                            cancel: "Obbrecha",
                            confirm: "Bestätigen",
                            publishing: "Veröffentlche...",
                            done: "Fertig",
                            publish_assistant_success: "Assistent erfolgreich veröffentlicht",
                            publish_assistant_success_message: "Da Assistent '{{title}}' is erfolgreich veröffentlicht worn"
                        },
                        search_assistant_button: {
                            search_assistants: "Assistentn durchschaun"
                        },
                        community_assistants: {
                            title: "Community Assistentn", // Bairisch
                            about: "Über",
                            search: "Assistentn noch Titel oder Beschreibung durchschaun.",
                            filter_by_tag: "Noch Tag filtern",
                            filter_all: "Community",
                            filter_yours: "Eigne",
                            filter_subscribed: "Abonniert",
                            my_assistants: "Meine Assistenten",
                            discover_community: "Community entdecken",
                            filter_my_all: "Alle",
                            filter_created_short: "Erstellt",
                            metadata_you: "Du",
                            owner_details: "Besitzer",
                            private_label: "Privat",
                            show_details: "Details anzeigen",
                            show_more_personal_assistants: "Mehr persönliche Assistentn anzeigen",
                            empty_search_title: "Koane passenden Assistentn gfundn",
                            empty_search_description: "Prüf dein Suchbegriff oder setz de Such zruck.",
                            empty_search_reset: "Such zrucksetzn",
                            empty_my_title: "Dei Bibliothek is no leer",
                            empty_my_description: "Erstell an Assistentn für Aufgaben, de regelmäßig wiederkemma.",
                            empty_community_title: "No koane Community-Assistentn verfügbar",
                            empty_community_description: "Veröffentlichte Assistentn erscheina do, sobald's mit da Organisation teilt worn san.",
                            empty_create_own: "Eignen Assistentn erstellen",
                            system_prompt_copy: "System-Prompt kopiern",
                            system_prompt_copied: "Kopiert",
                            show_more: "Mehr anzeign",
                            show_more_count_one: "{{count}} weiteren anzeign",
                            show_more_count_other: "{{count}} weitere anzeign",
                            show_less: "Weniger anzeign",
                            section_in_chat: "Im Ratsch",
                            section_configuration: "Konfiguration",
                            section_about: "Über den Assistentn",
                            visibility: "Sichtbarkeit",
                            share_link_copy: "Link zum Teiln kopiern",
                            share_link_copied: "Link kopiert",
                            share_link_copy_failed: "Link hod ned kopiert werdn kenna",
                            created_by: "Erstellt vo",
                            subscribers: "Abonnent:innen",
                            responsible: "Verantwortliche",
                            version: "Version",
                            last_updated: "Zuletzt g'ändert",
                            sort_by: "Sortieren noch",
                            sort_title: "Name",
                            sort_last_used: "Zuletzt benutzt",
                            sort_updated: "Zletzt aktualisiert",
                            sort_subscriptions: "Abonnements",
                            sort_popular: "Beliebteste",
                            sort_by_tooltip: "Sortierung vo de Assistentn ändern",
                            save: "Assistent speichan",

                            departments: "Zuglassene Bereiche",
                            departments_description: "Der Assistent is für de foigenden Organisationseinheitn freigem:",
                            department_single: "Bereich",
                            departments_plural: "Bereiche",
                            public_access: "Öffentlich",
                            description: "Beschreibung",
                            tools: "Werkzeig",
                            tool_single: "Werkzeig",
                            tools_plural: "Werkzeig",
                            no_assistants_found: "Koane Assistentn gfundn, de zu deine Kriterien passn.",
                            back_to_search: "Zruck zur Such",
                            already_saved: "Scho gspeichert",
                            assistant_already_saved: "Assistent is scho gspeichert!",
                            subscribe_success_title: "Assistent {{title}} erfolgreich abonniert",
                            subscribe_success_message: "Du host den Assistent erfolgreich abonniert.",
                            subscribe_failed_title: "Fehler beim Abonnieren vom Assistentn {{title}}",
                            subscribe_failed_default: "Beim Abonnieren vom Assistentn is a Fehler aufgtretn. Bitte versuch's amoi.",
                            times_subscribed: "moi abonniert",
                            owned_assistant: "Eigener Assistent",
                            subscribed_assistant: "Abonniert",
                            unsubscribe: "Abo entfernen",
                            unsubscribe_confirm_title: "Abo für „{{title}}“ entfernen?",
                            unsubscribe_confirm_message:
                                "Du kannst de Chats mit dem Assistentn behaltn oder mitm Abo zamm leschn. Glöschte Chats kemma ned wiederherstelln.",
                            unsubscribe_and_delete_chats_action: "Abo und Chats leschn",
                            unsubscribe_success_title: "Abo entfernt",
                            unsubscribe_success_message: "Des Abo für „{{title}}“ is entfernt worn.",
                            unsubscribe_delete_chats_success_message: "Des Abo für „{{title}}“ is entfernt und seine Chats san glöscht worn.",
                            unsubscribe_failed_title: "Abo konnt ned entfernt werdn",
                            unsubscribe_failed_message: "Beim Entfernen vom Abo is a Fehler aufgetreten.",
                            unsubscribe_delete_chats_failed_title: "Chats kenntn ned glöscht werdn",
                            unsubscribe_delete_chats_failed_message:
                                "Des Abo is entfernt. De Chats findst weidahin in da Seitnleistn unter „Letzte Chats“ und kannst es do leschn.",
                            unsubscribed_state_title: "Assistent ned abonniert",
                            unsubscribed_state_hint: "Dei Chatverlauf bleibt erhaltn und ko ogschaut wern. Abonniere den Assistentn wieder, um weitazumacha.",
                            revoked_state_title: "Koa Zugriff mehr auf den Assistentn",
                            revoked_state_hint:
                                "Da Assistent exisdiert noch, aber du host koan Zugriff mehr darauf. Dei Chatverlauf bleibt erhaltn und ko ogschaut wern.",
                            orphaned_chats_heading: "Assistentn, de nimmer verfuegbar san",
                            orphaned_deleted_title: "Glöschter Assistent",
                            orphaned_deleted_description: "Da Assistent exisdiert ned mehr. Dei Chatverlauf bleibt erhaltn und ko ogschaut wern.",
                            orphaned_unsubscribed_description: "Da Assistent is nimma abonniert. Abonniere ihn wieder, um weidazumacha.",
                            orphaned_revoked_description: "Du host koan Zugriff mehr auf den Assistentn. Dei Chatverlauf bleibt erhaltn.",
                            revoked_badge: "Koa Zugriff",
                            leftover_chats_cleanup_confirm_title: "Chats leschn?",
                            leftover_chats_cleanup_confirm_message:
                                "Olle verbleibenden Chats von dem Assistentn werdn dauerhaft glöscht. Des ko ned rückgängig gmacht werdn.",
                            leftover_chats_cleanup_confirm_action: "Chats leschn",
                            assistant_delete_chats_choice_message:
                                "Du kannst de Chats mit dem Assistentn behaltn oder mit eam zamm leschn. Des ko ned rückgängig gmacht werdn.",
                            assistant_delete_confirm_title: "Assistent „{{title}}“ leschn?",
                            delete_assistant_action: "Assistent leschn",
                            delete_assistant_and_chats_action: "Assistent und Chats leschn",
                            delete_chats_action: "Sei Chats leschn",
                            more_options: "Weitere Optionen",
                            local_badge: "Lokal",
                            pending_review_badge: "Ausstehend",
                            inactive_badge: "Deaktiviert",
                            featured_badge: "Empfohlen",
                            local_state_title: "Der lokale Assistent is veraltet",
                            discovery_local_hint:
                                "Der Assistent is bloß lokal in deim Browser gesichert und geht verloren, wennst des Gerät wechselst. Sicher eam jetzt, damit a dauerhaft erhalten bleibt.",
                            local_chat_warning:
                                "Der Assistent is bloß lokal in deim Browser gesichert und geht verloren, wennst des Gerät wechselst. Sicher eam jetzt, damit a dauerhaft erhalten bleibt.",
                            local_state_publish_action: "Sichern",
                            local_migration_confirm_title: "Assistent „{{title}}“ sichern?",
                            local_migration_confirm_message:
                                "Da Assistent is bis jetzt bloß in dem Browser gspeichert. Beim Sichern wird a privat in deim Konto gspeichert, damit a ned verlorn geht. Teiln kannst eam danach in de Einstellungen.",
                            local_migration_confirm_action: "Sichern",
                            local_migration_success_title: "Assistent gesichert",
                            local_migration_success_message: 'Da Assistent "{{title}}" is gesichert worn.',
                            local_migration_failed_title: "Assistent hod ned gesichert wern kina",
                            local_migration_failed_default: "Beim Sichern vom Assistentn is a Fehler aufgtretn.",
                            deleted_badge: "Glascht",
                            deleted_state_title: "Der Community-Assistent is nimmer verfuegbar",
                            deleted_state_body:
                                "Da urspruengliche Assistent is nimmer verfuegbar und werd aa nimmer unterstuetzt. Direkt weiternutzn geht nimmer.",
                            deleted_state_body_continue:
                                "Wennst mit dera Konfiguration weitermacha mogst, speicherst as ois dein eigenen Assistenten. Fruahere Chats koanst weiterhin nur lesend anschaugn.",
                            discovery_deleted_hint:
                                "Der Community-Assistent is vom Ersteller glascht worn und nimmer verfuegbar. Den oidn Chatverlauf konnst weiterhin schreibgschützt oschaun.",
                            deleted_chat_warning: "Da Assistent is glascht worn. Da Chatverlauf is nur lesend.",
                            missing_state_title: "Da Assistent is nimma verfuegbar",
                            missing_chat_warning:
                                "Da Assistent is glascht worn. Dei Chatverlauf bleibt erhaltn und ko ogschaut wern. Wennst en nimma brauchst, koanst en leschn.",
                            deleted_state_history_action: "Chatverlauf",
                            deleted_state_no_history: "Fuer den Assistenten gibt's koan lokalen Chatverlauf.",
                            legacy_state_title: "Veralteter Community-Assistent",
                            legacy_state_hint:
                                "Der Community-Assistent werd nimmer unterstuetzt. Oide Chatverlauf ko mo weiterhin aschaugn. Bitte loesch den Assistenten, wennst en nimma brauchst."
                        },
                        toolsselector: {
                            title: "Verfügbare Werkzeig",
                            select_all: "Olle aussuachn",
                            none: "Koane Werkzeig verfügbar.",
                            apply: "Ibernemma",
                            cancel: "Obbrecha"
                        },
                        globaltoasthandler: {
                            dismiss_aria_label: "Toast schließn"
                        },
                        llmSelector: {
                            title: "Sprachmodell-Auswahl",
                            knowledge: "Wissensstand",
                            context: "Kontext",
                            context_description: "Wia vui Text des Modell in am Chat auf oamoi berücksichtign ko: Nachrichtn, Antwortn und Dokumente zamm.",
                            cost: "Kostn",
                            locked_by_assistant: "Vo dem Assistentn festglegt",
                            rating: "{{value}} vo {{max}}"
                        }
                    },
                    discovery: {
                        title: "Assistentn",
                        subtitle: "Find und verwalt Assistentn für deine wiederkehrenden Aufgabn.",
                        reset_mock_data: "Mock-Datn zrucksetzn",
                        reset_mock_data_confirm_title: "Mock-Datn zrucksetzn?",
                        reset_mock_data_confirm_message:
                            "De Mock-Assistentn und Szenario-Datn wern auf an Ausgangszustand zruckgsetzt. Deine andern lokaln Assistentn und Chats bleibn erhaltn."
                    },
                    ...tutorialsTranslations.BA
                }
            },
            FR: {
                translation: {
                    external_link: {
                        title: "Ouvrir le lien externe ?",
                        description: "Ce lien mène à un site en dehors des domaines autorisés.",
                        stripped_params: "Remarque: les paramètres du lien ont été supprimés pour des raisons de sécurité.",
                        stripped_params_detail: "(Tout ce qui suit « ? » ainsi que l'ancre après « # ».)",
                        open: "Ouvrir",
                        cancel: "Annuler",
                        allow_session: "Ne plus demander pour cette URL (cette session)"
                    },
                    document_library: documentLibraryTranslations.FR,
                    greetings: greetingTranslations.FR,
                    header: {
                        nutzungsbedingungen: "Conditions d'utilisation",
                        create_assistant: "Créer un assistant",
                        go_to_tutorials_aria: "Aller aux tutoriels et guides",
                        go_to_tutorials: "Tutoriels"
                    },
                    keyboard_shortcuts: {
                        title: "Raccourcis clavier",
                        new_chat: "Démarrer un nouveau chat",
                        toggle_sidebar: "Ouvrir ou fermer la barre latérale",
                        assistant_switcher: "Changer d’assistant (dans un chat vide)",
                        focus_composer: "Aller au champ de saisie",
                        show_overview: "Afficher les raccourcis clavier",
                        keys: {
                            ctrl: "Ctrl",
                            shift: "Maj",
                            space: "Espace",
                            escape: "Échap"
                        }
                    },
                    chat_header: {
                        free_chat: "Chat libre",
                        switch_description: "Changer d’assistant",
                        new_chat_description: "Démarrer un nouveau chat, libre ou avec un assistant",
                        picker_label: "Choisir un assistant",
                        search_placeholder: "Rechercher des assistants",
                        recent: "Utilisés récemment",
                        own: "Mes assistants",
                        subscribed: "Assistants abonnés",
                        no_results: "Aucun assistant correspondant",
                        results_count_one: "1 assistant trouvé",
                        results_count_other: "{{count}} assistants trouvés",
                        loading: "Chargement des assistants …",
                        load_error: "Les assistants n’ont pas pu être chargés.",
                        discover_all: "Découvrir tous les assistants",
                        restart_selection: "Nouveau chat",
                        hint: {
                            title: "Nouveau : choisissez un assistant directement ici",
                            text: "Basculez ici entre le chat libre et vos assistants. Dans un chat en cours, cela démarre un nouveau chat.",
                            got_it: "Compris",
                            open_switcher: "Ouvrir la sélection",
                            close: "Fermer l'astuce"
                        }
                    },
                    app_sidebar: {
                        home: "Accueil",
                        assistants: "Assistants",
                        new_chat: "Nouveau chat",
                        go_home: "Aller à la page d’accueil",
                        go_assistants: "Aller à la vue des assistants",
                        start_new_chat: "Démarrer un nouveau chat",
                        preferences_and_help: "Paramètres et aide",
                        open_navigation: "Ouvrir la barre latérale",
                        close_navigation: "Fermer la barre latérale",
                        resize_navigation: "Basculer la navigation depuis le bord",
                        legal_review: "Revue juridique",
                        go_legal_review: "Ouvrir les revues juridiques",
                        admin_assistants: "Tous les assistants",
                        go_admin_assistants: "Ouvrir tous les assistants"
                    },
                    admin: {
                        legal_review: {
                            title: "Revues juridiques",
                            subtitle: "Examinez les assistants présentant de possibles cas d’usage à haut risque.",
                            pending: "Revue en attente",
                            version: "Version {{version}}",
                            reason_label: "Note de décision",
                            reason_hint: "Documentez brièvement la base de votre décision.",
                            approve: "Approuver",
                            deactivate: "Désactiver",
                            empty: "Tous les assistants ont été examinés.",
                            load_failed: "La file d’attente des revues n’a pas pu être chargée.",
                            update_failed: "La décision de revue n’a pas pu être enregistrée.",
                            conflict: "L’assistant a été modifié entre-temps. La file d’attente a été mise à jour."
                        },
                        assistants: {
                            title: "Tous les assistants",
                            subtitle: "Consultez les assistants, leur statut, leur accès et leur configuration actuelle.",
                            filters: "Filtrer les assistants",
                            search_placeholder: "Rechercher un assistant par titre ou description",
                            all_states: "Tous les statuts",
                            state_active: "Actif",
                            state_pending: "Révision juridique en attente",
                            state_inactive: "Inactif",
                            all_compliance: "Tous les résultats de conformité",
                            compliance_passed: "Vérification réussie",
                            compliance_high_risk: "Risque élevé détecté",
                            compliance_error: "Échec de la vérification",
                            compliance_not_checked: "Non vérifié",
                            all_access: "Tous les types d’accès",
                            access_private: "Privé",
                            access_public: "Public",
                            access_hierarchical: "Partagé dans la hiérarchie",
                            department_label: "Direction",
                            department_hint: "Inclut les assistants de cette direction et des unités qui lui sont supérieures.",
                            department_placeholder: "Par exemple, ITM",
                            sort_by: "Trier par",
                            sort_order: "Ordre de tri",
                            sort_updated: "Dernière mise à jour",
                            sort_title: "Nom",
                            sort_subscriptions: "Abonnements",
                            sort_desc: "Décroissant",
                            sort_asc: "Croissant",
                            clear_filters: "Réinitialiser les filtres",
                            load_failed: "La liste des assistants n’a pas pu être chargée.",
                            empty: "Aucun assistant ne correspond aux filtres actuels.",
                            results: "Assistants",
                            no_description: "Aucune description disponible.",
                            version: "Version {{version}}",
                            updated: "Mis à jour le {{date}}",
                            subscribers: "{{count}} abonnements",
                            unknown_owner: "Créateur inconnu",
                            hierarchy: "Partagé avec",
                            open_legal_review: "Ouvrir la révision juridique",
                            load_more: "Charger plus d’assistants",
                            featured: "À la une",
                            remove_featured: "Retirer de la une",
                            mark_featured: "Mettre à la une"
                        },
                        mcp_tools: mcpToolsTranslations.FR
                    },
                    empty_chat: {
                        recent_assistants: "Utilisés récemment",
                        recommended_assistants: "Assistants recommandés",
                        all_assistants: "Tous les assistants",
                        recommended_badge: "Recommandé"
                    },
                    chat: {
                        prompt: "Posez une question ou téléchargez un document",
                        prompt_no_upload: "Posez une question",
                        answer_loading: "Créer une réponse",
                        activity_running_tool: "Utilise {{tool}}",
                        activity_steps_one: "1 étape",
                        activity_steps_other: "{{count}} étapes",
                        activity_step_failed: "échec",
                        activity_step_rejected: "refusé",
                        activity_rejected_count: "{{count}} refusé(s)",
                        tool_approval_title: "MUCGPT souhaite utiliser {{tool}}",
                        tool_approval_position: "{{current}} sur {{total}}",
                        tool_approval_sent: "Ces informations seront envoyées",
                        tool_approval_classification_public: "{{tool}} est autorisé uniquement pour les données publiques",
                        tool_approval_classification_internal: "{{tool}} est autorisé pour les données internes, pas pour les données confidentielles",
                        tool_approval_classification_confidential: "{{tool}} est également autorisé pour les données confidentielles",
                        tool_approval_approve: "Envoyer",
                        tool_approval_reject: "Ne pas envoyer",
                        tool_approval_approve_label: "Envoyer la demande à {{tool}}",
                        tool_approval_reject_label: "Ne pas envoyer la demande à {{tool}}",
                        image_show: "Afficher l'image",
                        image_hide: "Ne pas afficher",
                        image_load_failed:
                            "L'image n'a pas pu être affichée. Son adresse a peut-être été raccourcie pour des raisons de sécurité, ou l'image n'existe plus à cet endroit.",
                        image_load_too_small: "L'image est trop petite pour être affichée.",
                        activity_failed_count: "{{count}} en échec",
                        activity_duration: "{{seconds}} s",
                        activity_evaluating: "J'analyse les résultats",
                        activity_thinking_stages: ["Je réfléchis", "Je réfléchis encore", "C'est épineux – j'y suis presque"],
                        show_ag_ui_events: "Afficher les événements AG-UI",
                        usage_context: "Utilisation",
                        usage_context_summary: "Utilisation : {{used}} / {{max}} jetons ({{percent}}%)",
                        usage_context_summary_no_max: "Utilisation : {{used}} jetons",
                        usage_cost: "Coût (estimé) : {{cost}}",
                        usage_help_context:
                            "La fenêtre de contexte contient les derniers messages. Une fois pleine, MUCGPT ne peut plus accepter de nouveaux messages tant que vous ne démarrez pas une nouvelle conversation.",
                        usage_help_context_warning_lead: "Le contexte commence à se remplir.",
                        usage_help_context_warning_detail:
                            "Une fois plein, MUCGPT ne peut plus accepter de nouveaux messages tant que vous ne démarrez pas une nouvelle conversation.",
                        usage_nudge_warning_detail:
                            "Démarrer une nouvelle conversation ne conserve pas l'historique actuel. Vous pouvez aussi continuer à écrire jusqu'à ce que le contexte soit plein, ensuite MUCGPT ne pourra plus accepter de nouveaux messages.",
                        usage_help_context_critical_lead: "Le contexte est presque plein.",
                        usage_help_context_critical_detail:
                            "Bientôt, MUCGPT ne pourra plus accepter de nouveaux messages. Pensez à démarrer une nouvelle conversation.",
                        usage_full_warning_lead: "Le contexte est plein.",
                        usage_full_warning_detail: "MUCGPT ne peut plus accepter de nouveaux messages. Démarrez une nouvelle conversation pour continuer.",
                        usage_nudge_title: "Cette conversation devient très longue.",
                        usage_nudge_description: "MUCGPT risque bientôt de ne plus pouvoir prendre en compte les contenus antérieurs.",
                        usage_nudge_later: "Plus tard",
                        usage_warning_title: "Cette conversation est très longue.",
                        usage_warning_description:
                            "Démarrer une nouvelle conversation ne conserve pas l'historique actuel, mais redonne à MUCGPT tout le contexte pour les nouveaux messages.",
                        usage_start_new_chat: "Démarrer une nouvelle conversation",
                        usage_dismiss_warning: "Fermer l'avis",
                        follow_up_actions: {
                            shorter: "Plus court",
                            longer: "Plus long",
                            formal: "Plus formel",
                            informal: "Plus informel",
                            shorter_prompt:
                                "Formulez votre dernier message en un nouveau texte plus court qui reflète le contenu original sous une forme plus courte et plus concise. Ce texte doit contenir les informations les plus importantes et améliorer la compréhension du lecteur.",
                            longer_prompt:
                                "Formulez votre dernier message en un nouveau texte plus long qui développe le contenu original et ajoute plus de détails et d'informations de contexte. Ce texte doit approfondir la compréhension du lecteur et offrir une perspective plus complète sur le sujet.",
                            formal_prompt:
                                "Formulez votre dernier message en un nouveau texte formel qui présente le contenu original dans un style académique. Ce texte doit avoir une structure claire, utiliser une expression précise et factuelle et offrir au lecteur une expérience de lecture professionnelle",
                            informal_prompt:
                                "Formulez votre dernier message en un nouveau texte plus informel qui reflète le contenu original dans un style plus décontracté. Ce texte doit offrir au lecteur une expérience de lecture détendue en utilisant un langage facile à comprendre et, le cas échéant, des éléments humoristiques."
                        }
                    },
                    canvas: {
                        toggle: "Ouvrir le canvas",
                        panel_title: "Canvas",
                        status_writing: "L'agent écrit…",
                        limit_warning: "Texte trop long : la partie grisée n'est pas lue par l'agent mais reste enregistrée avec le chat.",
                        limit_reject_blocked: "La modification n'a pas pu être rejetée. Raccourcissez le texte hors des modifications marquées et réessayez.",
                        limit_persist_notice:
                            "Le document dépasse la limite de persistance. Il reste lisible et exportable, mais l'agent ne le modifiera pas — réduisez le contenu pour réactiver l'édition par l'agent.",
                        split_divider: "Redimensionner le canvas",
                        empty_state: "Canvas vide",
                        empty_state_hint: "Écrivez votre brouillon ici ou laissez l'agent rédiger le premier texte.",
                        context_menu: {
                            open: "Actions du canvas",
                            insert_into_chat: "Transférer dans le chat",
                            agent_revise: "Faire réviser par l'agent",
                            agent_revise_template: "Veuillez réviser le passage suivant sélectionné dans le canvas :\n\n{{selection}}"
                        },
                        review: {
                            pending_one: "1 modification à examiner",
                            pending_other: "{{count}} modifications à examiner",
                            hint: "Cliquez sur le nouveau texte surligné pour accepter une modification. Cliquez sur le texte supprimé et barré pour la rejeter. Les boutons ✓ et ✕ à côté de chaque modification font de même au clavier. Les modifications non examinées sont appliquées automatiquement lors du prochain message à l'assistant.",
                            accept_all: "Tout accepter",
                            reject_all: "Tout rejeter",
                            added_text: "Texte ajouté :",
                            removed_text: "Texte supprimé :",
                            accept_new: "Accepter le nouveau texte",
                            keep_old: "Garder l'ancien texte",
                            remove_old: "Supprimer l'ancien texte",
                            remove_new: "Supprimer le nouveau texte"
                        },
                        toolbar: {
                            label: "Outils du canvas",
                            undo: "Annuler",
                            redo: "Rétablir",
                            bold: "Gras",
                            italic: "Italique",
                            underline: "Souligné",
                            heading_1: "Titre 1",
                            heading_2: "Titre 2",
                            heading_3: "Titre 3",
                            bullet_list: "Liste à puces",
                            ordered_list: "Liste numérotée",
                            insert_table: "Insérer un tableau",
                            table_add_row_above: "Insérer une ligne au-dessus",
                            table_add_row_below: "Insérer une ligne en dessous",
                            table_add_column_before: "Insérer une colonne avant",
                            table_add_column_after: "Insérer une colonne après",
                            table_delete_row: "Supprimer la ligne",
                            table_delete_column: "Supprimer la colonne",
                            table_delete_table: "Supprimer le tableau",
                            save_version: "Enregistrer la version",
                            export: "Exporter",
                            export_md: "Markdown (.md)",
                            export_pdf: "PDF (.pdf)",
                            export_word: "Word (.docx)",
                            export_excel: "Excel (.xlsx)",
                            export_failed: "Échec de l'export",
                            export_started: "Export créé – '{{filename}}' a été enregistré dans vos téléchargements.",
                            export_failed_message: "L'export vers {{target}} a échoué. Veuillez réessayer.",
                            export_images_failed_title: "Certaines images manquent dans l'export '{{filename}}'",
                            export_images_failed_intro: "Ces images n'ont pas pu être incluses dans l'export :",
                            export_images_failure_forbidden_one: "1 image n'a pas pu être téléchargée automatiquement",
                            export_images_failure_forbidden_other: "{{count}} images n'ont pas pu être téléchargées automatiquement",
                            export_images_failure_unsupported_one: "1 image a un type de fichier non pris en charge par cet export",
                            export_images_failure_unsupported_other: "{{count}} images ont un type de fichier non pris en charge par cet export",
                            export_images_failure_too_large_one: "1 image est trop volumineuse pour l'export",
                            export_images_failure_too_large_other: "{{count}} images sont trop volumineuses pour l'export",
                            export_images_failure_error_one: "1 URL d'image n'a pas pu être téléchargée en raison d'une erreur",
                            export_images_failure_error_other: "{{count}} URL d'images n'ont pas pu être téléchargées en raison d'une erreur",
                            export_images_failure_load_failed_one: "1 URL d'image n'a pas pu être chargée",
                            export_images_failure_load_failed_other: "{{count}} URL d'images n'ont pas pu être chargées",
                            close: "Fermer le canvas"
                        },
                        fragment: {
                            title: "Canvas",
                            copy: "Copier dans le canvas",
                            copy_tooltip: "Ouvre le canvas et remplace son contenu par ce texte"
                        },
                        versions: {
                            title: "Versions",
                            manual_group: "Versions enregistrées",
                            auto_group: "Historique",
                            restore: "Restaurer",
                            close: "Fermer les versions",
                            diff_caption: "Différence avec le texte actuel",
                            no_difference: "Aucune différence avec le texte actuel",
                            empty: "Aucune version enregistrée pour le moment.",
                            source_manual: "Enregistré manuellement",
                            source_agent: "Avant la modification par l'agent",
                            source_agent_result: "Après la modification par l'agent",
                            source_restore: "Restauré",
                            source_restore_before: "Avant la restauration",
                            source_autosave: "Sauvegarde automatique",
                            source_cleared: "Vidé",
                            source_local: "Local uniquement (remplacé)"
                        }
                    },
                    version: {
                        header: "Quoi de neuf ?",
                        added: "Nouveau",
                        fixed: "Bugs corrigés",
                        changed: "Changements"
                    },
                    common: {
                        open_menu: "Ouvrir le menu",
                        close_menu: "Fermer le menu",
                        info_link_button_label: "Plus d'informations sur {{name}} (ouvre dans un nouvel onglet)",
                        skip_to_content: "Aller directement au contenu principal",
                        main_navigation: "Navigation principale",
                        home_link: "Retour à la page d’accueil",
                        environment_label: "Environnement : {{env}}",
                        footer_credit: "Made with ❤️ & ☕ by",
                        my_profile: "Mon profil",
                        user_settings: "Paramètres utilisateur",
                        main_content: "Contenu principal",
                        settings: "Paramètres",
                        language: "Langue",
                        messages: "Messages",
                        starter_prompts: "Starter prompts",
                        sidebar_show: "Afficher la barre latérale",
                        sidebar_hide: "Masquer la barre latérale",
                        cancel: "Annuler",
                        close: "Fermer",
                        create: "Créer",
                        back: "Retour",
                        ok: "OK",
                        next: "Suivant",
                        loading: "Chargement de la configuration...",
                        language_names: {
                            DE: "Allemand",
                            EN: "Anglais",
                            BA: "Bavarois",
                            FR: "Français",
                            UK: "Ukrainien"
                        },
                        edit: "Modifier",
                        delete: "Supprimer",
                        errors: {
                            config_not_loaded: "La configuration n'a pas pu être chargée.",
                            failed_to_load_config: "Échec du chargement de la configuration.",
                            configuration_error: "Erreur de configuration",
                            unauthorized_title: "Accès refusé",
                            unauthorized_message: "Bonjour {{name}}, vous n'avez pas la permission d'accéder à cette application.",
                            assistants_busy:
                                "Les assistants ne sont actuellement pas disponibles en raison d'un nombre élevé de requêtes. Veuillez réessayer dans quelques minutes.",
                            unauthorized_link_text: "Obtenir la permission",
                            provider: {
                                details: "Afficher les détails",
                                details_title: "Détails de l'erreur",
                                copy_details: "Copier les détails",
                                details_copied: "Copié",
                                details_copy_failed: "Échec de la copie",
                                close_details: "Fermer",
                                unknown: "Une erreur s'est produite dans le chat. Veuillez réessayer.",
                                document_unavailable:
                                    "Au moins un document joint n'est plus disponible. Vérifiez l'état de vos documents dans « {{documents}} ».",
                                content_filter: "La réponse a été bloquée par le filtre de contenu. Le chat ne peut pas continuer ici.",
                                rate_limited: "Le service d'IA est actuellement très sollicité. Veuillez réessayer dans un instant.",
                                authentication: "La connexion au service d'IA a échoué. Veuillez contacter le support.",
                                permission_denied: "MUCGPT n'est pas autorisé à utiliser ce modèle. Veuillez contacter le support.",
                                model_not_found: "Le modèle sélectionné n'est pas disponible sur le service d'IA. Veuillez en choisir un autre.",
                                context_length_exceeded:
                                    "La conversation est trop longue pour ce modèle. Commencez un nouveau chat ou raccourcissez votre message.",
                                request_timeout: "Le service d'IA n'a pas répondu à temps. Veuillez réessayer.",
                                connection_error: "Le service d'IA est actuellement injoignable. Veuillez réessayer plus tard.",
                                server_error: "Le service d'IA a signalé une erreur interne. Veuillez réessayer plus tard."
                            }
                        }
                    },
                    components: {
                        table_renderer: {
                            download_csv: "Télécharger en CSV",
                            table_aria_label: "Table de données"
                        },
                        assistant_chat: {
                            actions: "Actions",

                            load_assistant_failed: "L'assistant n'a pas pu être chargé",
                            assistant_not_found: "L'assistant n'a pas été trouvé",
                            load_assistant_failed_message: "Une erreur s'est produite lors du chargement de l'assistant",
                            load_chat_failed: "Le chat n'a pas pu être chargé",
                            load_chat_failed_message: "Une erreur s'est produite lors du chargement de l'historique du chat",

                            delete_assistant_success: "L'assistant a été supprimé",
                            delete_assistant_success_message: "L'assistant '{{title}}' a été supprimé avec succès",
                            delete_assistant_failed: "L'assistant n'a pas pu être supprimé",
                            delete_assistant_failed_message: "Une erreur s'est produite lors de la suppression de l'assistant",

                            update_assistant_success: "L'assistant a été mis à jour",
                            update_assistant_success_message: "L'assistant '{{title}}' a été mis à jour avec succès",
                            update_assistant_failed: "L'assistant n'a pas pu être mis à jour",
                            update_assistant_failed_message: "Une erreur s'est produite lors de la mise à jour de l'assistant",
                            default_model_unavailable: "Modèle par défaut non disponible",
                            default_model_unavailable_message:
                                "Le modèle par défaut configuré '{{modelName}}' n'est plus disponible. Veuillez choisir un autre modèle."
                        },
                        assistant_stats: {
                            title: "Statistiques de l'Assistant",
                            visibility_label: "Visibilité:",
                            visibility_visible: "Visible",
                            visibility_invisible: "Invisible",
                            publication_label: "Publication:",
                            publication_public: "Public",
                            publication_departments: "Visible pour {{count}} départements",
                            subscriptions_label: "Abonnements:",
                            version_label: "Version:"
                        },
                        not_subscribed_dialog: {
                            subscribe_title: "S'abonner à l'assistant",
                            subscribe_message: "Vous n'êtes pas encore abonné à l'assistant '{{assistantTitle}}'. Souhaitez-vous vous abonner maintenant?",
                            subscribe_info: "En vous abonnant, vous accédez à toutes les fonctionnalités de cet assistant.",
                            subscribe_button: "S'abonner",
                            subscribe_success: "Abonnement réussi",
                            subscribe_success_message: "Vous vous êtes abonné avec succès à l'assistant '{{assistantTitle}}'",
                            no_access_title: "Aucun accès",
                            no_access_message: "Vous n'avez pas accès à l'assistant '{{assistantTitle}}'.",
                            no_access_info: "Veuillez contacter le créateur de l'assistant pour obtenir l'accès."
                        },
                        department_dropdown: {
                            placeholder: "Rechercher un département...",
                            no_matches: "Aucune correspondance",
                            own_department_label: "(Votre département)",
                            load_error: "Impossible de charger le répertoire",
                            collapse: "Réduire",
                            expand: "Développer",
                            me: "Moi",
                            loading: "Chargement...",
                            loading_short: "...",
                            clear_all: "Tout effacer",
                            remove_department: "Supprimer le département {{name}}"
                        },
                        terms_of_use: {
                            label: "Conditions d'utilisation",
                            acceptance_required: "Conditions d'utilisation (acceptation requise)",
                            accept: "Accepter"
                        },
                        versioninfo: {
                            label: "Version",
                            details: "Détails de version",
                            whats_new: "Quoi de neuf ?"
                        },
                        feedback: {
                            aria_label: "Envoyer des retours par e-mail",
                            label: "Feedback"
                        },
                        faqbutton: {
                            label: "Questions et réponses",
                            aria_label: "Ouvrir les questions et réponses"
                        },
                        announcements: {
                            info: "Information",
                            warning: "Avertissement",
                            dismiss_info: "Fermer l'information",
                            dismiss_warning: "Fermer l'avertissement"
                        },
                        incident_report_button: {
                            label: "Signaler un incident",
                            aria_label: "Signaler un incident"
                        },
                        feature_request_button: {
                            label: "Suggestion d'amélioration",
                            aria_label: "Suggestion d'amélioration"
                        },
                        theme_selector: {
                            label: "Apparence",
                            light: "Clair",
                            dark: "Sombre",
                            system: "Système"
                        },
                        sumlength: {
                            sentences: "Deux phrases",
                            bullets: "Cinq points",
                            quarter: "1/4 de la longueur"
                        },
                        answererror: {
                            retry: "Réessayer"
                        },
                        answer: {
                            regenerate: "Régénérer la réponse",
                            copy: "Copier la réponse",
                            unformat: "Réponse non formatée"
                        },
                        mermaid: {
                            download: "Télécharger le diagramme",
                            render: "Dessiner le diagramme...",
                            error: "Le diagramme ne peut malheureusement pas être affiché en raison d'erreurs.",
                            zoomIn: "Agrandir",
                            zoomOut: "Réduire",
                            resetZoom: "Réinitialiser le zoom",
                            panHint: "Glisser pour déplacer • Ctrl+Molette pour zoomer • Double-clic pour réinitialiser",
                            zoomHint: "Ctrl+Molette pour zoomer • Double-clic pour ajuster"
                        },
                        drawio: {
                            download: "Télécharger le diagramme",
                            render: "Dessiner le diagramme...",
                            error: "Le diagramme draw.io ne peut malheureusement pas être affiché en raison d'erreurs.",
                            charactersWritten: "Caractères écrits"
                        },
                        mindmap: {
                            download: "Télécharger",
                            reset: "Réinitialiser la vue",
                            source: "Vue des données",
                            mindmap: "Vue de la carte mentale",
                            exitFullscreen: "Quitter le mode plein écran",
                            fullscreen: "Mode plein écran",
                            loading: "Chargement de la carte mentale...",
                            errors: {
                                insufficientContent: "Contenu insuffisant pour une carte mentale",
                                transformationError: "La carte mentale n'a pas pu être créée en raison d'une erreur"
                            }
                        },
                        sumanswer: {
                            header: "Aspects/entités uniques :",
                            alternative: "Résumé",
                            copy: "Copier le résumé"
                        },
                        questioninput: {
                            tokensused: "Jetons utilisés",
                            limit: ". Les entrées plus anciennes ne seront pas prises en compte lors de la génération !",
                            errorhint: "MUCGPT peut faire des erreurs. Vérifiez les informations importantes.",
                            high_risk_hint:
                                "L'utilisation à des <tutorial>finalités à haut risque</tutorial> au sens du règlement sur l'IA n'est pas autorisée.",
                            toolsselectorbutton_tooltip: "Sélectionner des outils",
                            tool_header: "Choisir des outils supplémentaires:",
                            send_question: "Envoyer la question",
                            tools: "Outils",
                            active_tools: "Outils actifs : {{tools}}",
                            assistant_tools_section: "Fourni par l'assistant",
                            optional_tools_section: "Outils supplémentaires"
                        },
                        microphonebutton: {
                            record: "Démarrer la saisie vocale",
                            stop: "Arrêter l'enregistrement",
                            transcribing: "Transcription en cours...",
                            loading_model: "Chargement du modèle..."
                        },
                        transcription: {
                            beta: "Bêta",
                            setup_tooltip: "Télécharger le modèle vocal",
                            download: "Télécharger le modèle",
                            retry: "Réessayer",
                            redownload: "Télécharger à nouveau",
                            cancel_download: "Annuler le téléchargement",
                            downloading: "Téléchargement du modèle ({{progress}} %{{mb}})",
                            loading: "Chargement du modèle vocal …",
                            load_timeout: "Le modèle vocal n'a pas pu être chargé (délai dépassé).",
                            not_downloaded_hint: "S'exécute entièrement dans votre navigateur · téléchargement unique requis",
                            unverified: "Le modèle vocal est déjà présent mais n'a pas pu être chargé. Le cache est peut-être corrompu.",
                            webgpu_only_error: "Ce modèle nécessite WebGPU, qui n'est pas disponible dans votre navigateur.",
                            language_unsupported: "La langue sélectionnée n'est pas prise en charge par ce modèle vocal.",
                            size_hint: "Taille : {{size}}",
                            delete_model: "Supprimer le modèle"
                        },
                        suminput: {
                            tokensused: "Tokens utilisés",
                            limit: ". Les entrées plus anciennes ne seront pas prises en compte lors de la génération !",
                            removedocument: "Supprimer le document"
                        },
                        assistantsettingsdrawer: {
                            expand: "Développer la vue",
                            collapse: "Réduire la vue",
                            delete: "Supprimer l'assistant",
                            edit: "Modifier l'assistant",
                            finish_edit: "Terminer la modification",
                            show_configurations: "Afficher les configurations",
                            close_configurations: "Fermer les configurations",
                            "unpublish-button": "Dépublier",
                            "remove-assistant": "Retirer l'assistant",
                            publish: "Publier",
                            unpublish: "Dépublier",
                            export: "Exporter",
                            export_failed: "L'assistant n'a pas pu être exporté",
                            deleted_warning: "Cet assistant a été supprimé de la communauté et n'est plus disponible."
                        },
                        answericon: {
                            label: "MUCGPT message"
                        },
                        usericon: {
                            label: "Votre message"
                        },
                        example: {
                            label: "Exemple"
                        },
                        deleteMessage: {
                            label: "Retirer le message"
                        },
                        user_message: {
                            show_more: "Afficher plus",
                            show_less: "Afficher moins"
                        },
                        follow_up_action: {
                            name: "Réponses suggérées"
                        },
                        history: {
                            history: "Historique",
                            recents_label: "Chats récents",
                            newchat: "Donnez un nouveau nom au chat :",
                            options: "Options de chat",
                            rename: "Renommer le chat",
                            delete: "Supprimer le chat",
                            delete_confirm_title: "Supprimer le chat « {{name}} » ?",
                            delete_confirm_message: "Tout l’historique du chat sera supprimé définitivement. Cette action est irréversible.",
                            delete_success_title: "Chat supprimé",
                            delete_success_message: '"{{name}}" a été supprimé.',
                            delete_chats_success_title: "Conversations supprimées",
                            delete_chats_success_message: "Les conversations de l'assistant ont été supprimées.",
                            delete_failed_title: "Le chat n'a pas pu être supprimé",
                            delete_failed_message: '"{{name}}" n\'a pas pu être supprimé. Veuillez réessayer.',
                            rename_failed_title: "Le chat n'a pas pu être renommé",
                            rename_failed_message: "Le chat n'a pas pu être renommé. Veuillez réessayer.",
                            favorite_failed_title: "Le chat n'a pas pu être mis à jour",
                            favorite_failed_message: "Le paramètre d'épinglage n'a pas pu être enregistré. Veuillez réessayer.",
                            pin_chat: "Épingler le chat",
                            unpin_chat: "Désépingler le chat",
                            loading: "Chargement de l'historique",
                            empty: "Aucun chat",
                            empty_assistant: "Aucun chat avec cet assistant",
                            all_chats: "Tous",
                            current_assistant: "Cet assistant",
                            unnamed_chat: "Chat sans nom",
                            show_history: "Afficher l'historique"
                        },
                        add_assistant_button: {
                            add_assistant: "Créer"
                        },
                        import_assistant: {
                            import: "Importer",
                            import_error: "Échec de l'importation",
                            import_failed: "Le fichier n'a pas pu être importé",
                            unsupported_filename:
                                "Seuls les fichiers avec une unique extension .json peuvent être importés. Les fichiers tels que assistant.exe.json ne sont pas autorisés.",
                            malformed_json: "Le fichier ne contient pas de JSON valide. Exportez à nouveau l’assistant et réessayez.",
                            invalid_structure:
                                "Le fichier JSON est valide, mais il ne s’agit pas d’un export d’assistant pris en charge. Des données requises sont manquantes ou ont un format invalide.",
                            import_invalid_format: "Format de fichier invalide. Le fichier doit contenir un titre et un prompt système.",
                            draft_exists_title: "Écraser le brouillon existant ?",
                            draft_exists_message: "Vous avez déjà un brouillon d'assistant non enregistré. L'importation écrasera ce brouillon.",
                            draft_exists_overwrite: "Écraser",
                            draft_exists_open: "Ouvrir le brouillon existant"
                        },
                        assistant_preview: {
                            title: "Chat d'aperçu",
                            welcome: "Testez votre assistant ici. Cette conversation n'est pas enregistrée.",
                            reset: "Vider le chat",
                            resize: "Ajuster la largeur de l'aperçu",
                            hide: "Masquer l'aperçu",
                            show: "Afficher l'aperçu"
                        },
                        assistant_editor: {
                            // Page titles (differ between create and edit)
                            create_title: "Créer un assistant",
                            edit_title: "Modifier l'assistant",
                            page_helper_create:
                                "Créez un assistant pour un cas d'utilisation clair. Définissez ce qu'il doit faire, son comportement et les outils qu'il peut utiliser.",
                            page_helper_edit:
                                "Modifiez la tâche, le comportement et les outils de cet assistant. Les changements s'appliquent aux futures conversations.",
                            builder_main_label: "Configurer l'assistant",
                            action_status_required_open: "Champs obligatoires ouverts",
                            action_status_ready_create: "Prêt à créer",
                            action_status_ready_save: "Prêt à enregistrer",
                            action_status_read_only: "Lecture seule",
                            pending_review_notice:
                                "Cet assistant fait actuellement l’objet d’un examen juridique conformément au règlement européen sur l’IA. Le créateur ou la créatrice peut continuer à le modifier, mais il ne sera pas disponible pour discuter tant que la révision n’est pas terminée.",
                            inactive_notice: "Cet assistant a été désactivé par les administrateurs et n’est actuellement pas disponible pour discuter.",

                            // Create-only: Mode selector
                            subtitle_mode_select: "Choisissez comment vous souhaitez commencer",
                            create_manually: "Créer manuellement",
                            create_manually_description: "Commencez de zéro. Définissez vous-même les outils, le comportement et les prompts.",
                            create_manually_hint: "Pour un contrôle total dès le début",
                            generate_with_mucgpt: "Générer avec MUCGPT",
                            generate_with_mucgpt_description: "Décrivez vos besoins et laissez MUCGPT générer la configuration.",
                            generate_with_mucgpt_hint: "Pour obtenir rapidement une première version",
                            recommended: "Recommandé",

                            // Create-only: AI description input
                            subtitle_ai_input: "Décrivez votre assistant et créez une première version",
                            ai_input_label: "Que doit faire votre assistant ?",
                            ai_input_placeholder: "Par exemple : l'assistant traduit le texte saisi en anglais.",
                            try_example: "ESSAYER UN EXEMPLE :",
                            generate_button: "Générer l'assistant",
                            generating: "Génération...",
                            description_required: "Veuillez saisir une description pour que MUCGPT puisse générer l'assistant",
                            example_one: "Exemple 1 : Traducteur",
                            example_two: "Exemple 2 : E-mail",
                            example_three: "Exemple 3 : Synonymes",
                            create_example_one: "Traducteur anglais : l'assistant traduit le texte saisi en anglais.",
                            create_example_two:
                                "L'assistant est un agent de la Ville de Munich et répond de manière polie et personnalisée aux e-mails entrants.",
                            create_example_three: "L'assistant crée dix reformulations ou synonymes pour le mot ou la phrase saisi(e).",

                            // Shared field labels
                            title: "Titre",
                            title_placeholder: "Par exemple : Traducteur anglais",
                            description: "Description",
                            description_placeholder: "Par exemple : l'assistant traduit le texte saisi en anglais.",
                            info_link: "Lien d'informations complémentaires",
                            info_link_placeholder: "https://wiki.exemple.fr/mon-assistant",
                            info_link_description: "Page externe avec plus d'informations sur cet assistant, p. ex. un wiki d'équipe ou un manuel.",
                            info_link_invalid: "Veuillez saisir une URL https valide.",
                            default_assistant_title: "Assistant",
                            default_assistant_description: "Assistant",
                            system_prompt: "Prompt système",
                            system_prompt_description:
                                "L'instruction de base pour l'assistant. Elle définit son rôle, ses tâches et ses règles de comportement pour les réponses.",
                            system_prompt_locked_during_check: "Le prompt système est verrouillé pendant la vérification.",
                            prompt_placeholder:
                                "Vous êtes un assistant pour les e-mails.\n\nMission :\nRédigez des brouillons courts et polis.\n\nRègles :\n- Utilisez le vouvoiement.\n- Soyez concis.",

                            // Settings section headers
                            section_basic: "Informations de base",
                            section_instructions: "Instructions",
                            section_behaviour: "Modèle et génération",
                            section_tools: "Outils",
                            section_conversation_options: "Options de conversation",
                            section_access: "Accès et visibilité",
                            section_review: "Respect de l'interdiction des usages à haut risque",

                            // Review section
                            review_confirmation_label:
                                "Je confirme que cet assistant n'est pas destiné à être utilisé pour une finalité à haut risque non autorisée dans MUCGPT.",
                            review_required_hint: "Cette confirmation est requise pour créer ou enregistrer l'assistant.",
                            review_intro_description:
                                "Les systèmes d'IA à haut risque ne sont pas interdits par le règlement de l'Union européenne sur l'intelligence artificielle, mais ils sont strictement réglementés. MUCGPT ne peut pas mettre en œuvre les obligations légales correspondantes. C'est pourquoi les {{termsLink}} n'autorisent pas l'utilisation de MUCGPT à des fins à haut risque.",
                            review_terms_link: "conditions d'utilisation de MUCGPT",
                            review_intro_description_2:
                                "Cette interdiction s'applique aux finalités qui entraînent la classification des systèmes d'IA comme systèmes d'IA à haut risque au sens du règlement sur l'IA. Celui-ci classe notamment comme systèmes à haut risque les systèmes destinés à l'une des finalités énumérées à l'annexe III et présentant un risque important d'atteinte à la santé, à la sécurité ou aux droits fondamentaux des personnes physiques. Les finalités énumérées à l'annexe III concernent notamment des domaines tels que l'éducation, l'emploi, les services publics et la migration.",
                            review_check_title: "Vérifier les instructions",
                            review_check_description: "Vérifiez le prompt système de l'assistant pour détecter d'éventuelles finalités à haut risque.",
                            review_check_learn_more: "En savoir plus sur les finalités à haut risque",
                            review_check_supplement:
                                "La vérification ne constitue qu'une première orientation approximative et ne peut pas remplacer un contrôle juridique humain. En cas de doute, adressez-vous au service juridique compétent pour votre domaine ou renoncez à envoyer le prompt ou à créer l'assistant.",
                            review_check_start: "Lancer la vérification",
                            review_check_recheck: "Vérifier à nouveau",
                            review_check_running: "Vérification en cours...",
                            review_result_passed_title: "Toutes les vérifications réussies",
                            review_result_passed_description:
                                "Aucune indication d'une finalité à haut risque n'a été trouvée. La vérification sert uniquement d'orientation. Veuillez confirmer ci-dessous que l'assistant n'est pas utilisé pour une finalité à haut risque interdite.",
                            review_result_warning_title: "Indice d'une possible finalité à haut risque.",
                            review_result_warning_guidance:
                                "Veuillez examiner le prompt système et le modifier si nécessaire afin qu'aucune finalité à haut risque interdite ne soit poursuivie.",
                            review_result_error_title: "Échec de la vérification",
                            review_result_error_description:
                                "La vérification n'a pas pu être effectuée. L'enregistrement reste bloqué jusqu'à une nouvelle vérification réussie.",
                            review_result_outdated_title: "Résultat n'est plus à jour",
                            review_result_outdated_description:
                                "Le prompt système a été modifié après cette vérification. Les indices se rapportent à la version précédente. Relancez la vérification pour obtenir un résultat à jour.",
                            review_confirmation_label_high_risk:
                                "J'ai examiné les indices et je confirme que cet assistant n'est pas destiné à une finalité à haut risque non autorisée dans MUCGPT.",
                            review_category_migration_asylum_border: "Migration, asile et contrôle des frontières",
                            review_category_public_services_access: "Accès aux prestations publiques",
                            review_category_hr_employment: "Emploi et personnel",
                            review_category_education: "Éducation et formation professionnelle",

                            // Advanced settings fields
                            creativity: "Style de réponse",
                            creativity_placeholder: "Sélectionnez un style de réponse...",
                            creativity_low: "Précise",
                            creativity_medium: "Équilibrée",
                            creativity_high: "Créative",
                            creativity_description: "Contrôle la liberté avec laquelle l’assistant formule ses réponses et développe des suggestions.",
                            creativity_low_description: "Précise : les réponses restent proches de la tâche et évitent les variantes inutiles.",
                            creativity_medium_description: "Équilibrée : bon équilibre entre réponses fiables et formulation flexible.",
                            creativity_high_description:
                                "Créative : plus de marge pour les idées, les formulations alternatives et les suggestions moins évidentes, mais peut suivre les consignes moins strictement.",
                            default_model: "Modèle imposé",
                            default_model_description:
                                "Ce modèle est utilisé pour toutes les conversations. Les utilisateurs ne peuvent pas choisir un autre modèle.",
                            default_model_placeholder: "Sélectionnez un modèle...",
                            no_default_model: "Sélectionnable dans le chat",
                            no_default_model_description:
                                "Les utilisateurs peuvent choisir librement parmi tous les modèles actuellement disponibles dans le chat. Le choix n'est pas limité à un seul modèle.",
                            departments: "Départements",
                            departments_info:
                                "Ce sont les départements qui ont accès à l'assistant. Tous les départements situés en dessous dans la hiérarchie y ont également accès.",

                            // Follow-up actions
                            follow_up_actions: "Mesures de suivi",
                            follow_up_actions_description: "Actions proposées après une réponse comme prochaine étape.",
                            follow_up_action_label_placeholder: "p. ex. Raccourcir",
                            follow_up_action_display_text: "Texte affiché",
                            follow_up_action_prompt: "Prompt",
                            follow_up_action_untitled: "Nouvelle action de suivi",
                            finish_follow_up_action_edit: "Terminé",
                            follow_up_action_text_placeholder: "p. ex. Reformule la dernière réponse plus brièvement en gardant les points clés.",
                            add_follow_up_action: "Ajouter",
                            follow_up_actions_empty_title: "Aucune action de suivi",
                            follow_up_actions_empty_description: "Ajoutez des actions proposées après une réponse, par exemple raccourcir ou simplifier.",

                            // Starter prompts
                            starter_prompts: "Suggestions pour débuter",
                            starter_prompts_description: "Tâches typiques affichées à l'ouverture de l'assistant.",
                            starter_prompt_display_text: "Texte affiché",
                            starter_prompt_prompt: "Prompt",
                            starter_prompt_untitled: "Nouvelle suggestion pour débuter",
                            finish_starter_prompt_edit: "Terminé",
                            starter_prompt_text_placeholder: "p. ex. Rédiger un e-mail à une citoyenne",
                            starter_prompt_value_placeholder:
                                "p. ex. Rédige un e-mail aimable et facile à comprendre à une citoyenne qui demande l'état d'avancement de sa demande. Explique que l'examen est toujours en cours, ne mentionne aucun délai précis et propose de transmettre les documents manquants.",
                            add_starter_prompt: "Ajouter",
                            starter_prompts_empty_title: "Aucune suggestion pour débuter",
                            starter_prompts_empty_description: "Ajoutez des tâches typiques pour aider les utilisateurs à démarrer plus vite.",

                            // DnD / list controls
                            drag_to_reorder: "Glisser pour réordonner",
                            dnd_aria_label: "Réorganiser l'élément {{position}} sur {{total}}",
                            move_up: "Monter",
                            move_down: "Descendre",
                            remove: "Supprimer",

                            // Save feedback
                            save: "Enregistrer",
                            saved_successfully: "Enregistré avec succès !",
                            assistant_saved_description: "L'assistant {{assistantName}} a été enregistré avec succès.",
                            assistant_saved_success: "Assistant enregistré avec succès !",
                            assistant_saved_message: 'Votre assistant "{{title}}" a été créé et enregistré.',

                            // Error messages
                            assistant_creation_failed: "Impossible de créer l'assistant",
                            save_config_failed: "Échec de l'enregistrement de la configuration de l'assistant",
                            assistant_save_failed: "Échec de l'enregistrement de l'assistant",
                            compliance_not_persisted_title: "Assistant enregistré, résultat de conformité non enregistré",
                            compliance_not_persisted_message:
                                "Le dernier résultat de contrôle de conformité n'a pas pu être vérifié par le serveur et n'a donc pas été conservé. L'assistant a néanmoins été enregistré.",
                            compliance_verification_failed_actionable:
                                "La vérification de conformité n'a pas pu être validée par le serveur. Veuillez relancer la vérification et n'enregistrer qu'après une vérification réussie. Si le problème persiste, contactez l'administration.",
                            assistant_generated_success: "Assistant généré avec succès !",
                            assistant_generated_message:
                                "La configuration de votre assistant a été générée. Vous pouvez maintenant la vérifier et la personnaliser.",
                            assistant_generation_failed: "Échec de la génération de la configuration de l'assistant",

                            // Discard confirmation
                            discard_title: "Abandonner les modifications ?",
                            discard_message: "Vos modifications non enregistrées seront perdues.",
                            discard_confirm_label: "Abandonner",
                            discard_cancel_label: "Continuer la modification"
                        },
                        expandable_textarea: {
                            default_title: "Modifier"
                        },
                        publish_assistant_dialog: {
                            title: "Publier l'assistant",
                            version: "Version",
                            assistant_info_title: "Assistant sans nom",
                            assistant_info_description: "Aucune description disponible",
                            important_info_title: "Informations importantes",
                            important_info_items: {
                                item1: "L'assistant sera rendu disponible selon votre sélection",
                                item2: "Les assistants publiés peuvent être utilisés par les utilisateurs autorisés",
                                item3: "La publication peut être modifiée ou retirée plus tard"
                            },
                            publication_options_title: "Options de publication",
                            visibility_public: "Publiquement visible",
                            visibility_private: "Privé (uniquement via lien)",
                            visibility_public_description: "L'assistant apparaît dans la liste publique des assistants",
                            visibility_private_description: "L'assistant n'est accessible que via le lien direct",
                            direct_link_label: "Lien direct de l'assistant :",
                            copy_link_tooltip: "Copier le lien dans le presse-papiers",
                            copy_link_aria: "Copier le lien",
                            departments_title: "Publier pour les départements",
                            departments_description: "Sélectionnez les départements pour lesquels l'assistant doit être disponible :",
                            no_departments_selected:
                                "Aucun département sélectionné — la publication sera bloquée jusqu'à ce qu'au moins un département soit choisi.",
                            cancel: "Annuler",
                            confirm: "Confirmer",
                            publishing: "Publication...",
                            done: "Terminé",
                            publish_assistant_success: "Assistant publié avec succès",
                            publish_assistant_success_message: "L'assistant '{{title}}' a été publié avec succès"
                        },
                        search_assistant_button: {
                            search_assistants: "Rechercher des assistants"
                        },
                        community_assistants: {
                            title: "Assistants Communautaires",
                            about: "À propos",
                            search: "Rechercher des assistants par titre ou description.",
                            filter_by_tag: "Filtrer par tag",
                            filter_all: "Communauté",
                            filter_yours: "Vos",
                            filter_subscribed: "Abonnés",
                            my_assistants: "Mes assistants",
                            discover_community: "Découvrir la communauté",
                            filter_my_all: "Tous",
                            filter_created_short: "Créés",
                            metadata_you: "Vous",
                            owner_details: "Propriétaires",
                            private_label: "Privé",
                            show_details: "Afficher les détails",
                            show_more_personal_assistants: "Afficher plus d'assistants personnels",
                            system_prompt_copy: "Copier le prompt système",
                            system_prompt_copied: "Copié",
                            show_more: "Afficher plus",
                            show_more_count_one: "Afficher {{count}} de plus",
                            show_more_count_other: "Afficher {{count}} de plus",
                            show_less: "Afficher moins",
                            section_in_chat: "Dans le chat",
                            section_configuration: "Configuration",
                            section_about: "À propos de cet assistant",
                            visibility: "Visibilité",
                            share_link_copy: "Copier le lien de partage",
                            share_link_copied: "Lien copié",
                            share_link_copy_failed: "Impossible de copier le lien",
                            created_by: "Créé par",
                            subscribers: "Abonnés",
                            responsible: "Responsables",
                            version: "Version",
                            last_updated: "Dernière modification",
                            sort_by: "Trier par",
                            sort_title: "Nom",
                            sort_last_used: "Dernière utilisation",
                            sort_updated: "Dernière mise à jour",
                            sort_subscriptions: "Abonnements",
                            sort_popular: "Les plus populaires",
                            sort_by_tooltip: "Modifier le tri des assistants",
                            save: "Enregistrer l'assistant",

                            departments: "Départements autorisés",
                            departments_description: "Cet assistant est autorisé pour les unités organisationnelles suivantes :",
                            department_single: "Département",
                            departments_plural: "Départements",
                            public_access: "publique",
                            description: "Description",
                            tools: "Outils",
                            tool_single: "Outil",
                            tools_plural: "Outils",
                            no_assistants_found: "Aucun assistant trouvé correspondant à vos critères.",
                            back_to_search: "Retour à la recherche",
                            already_saved: "Déjà enregistré",
                            assistant_already_saved: "L'assistant est déjà enregistré !",
                            subscribe_success_title: "Assistant {{title}} abonné avec succès",
                            subscribe_success_message: "Vous vous êtes abonné avec succès à l'assistant.",
                            subscribe_failed_title: "Erreur lors de l'abonnement à {{title}}",
                            subscribe_failed_default: "Une erreur est survenue lors de l'abonnement à l'assistant. Veuillez réessayer.",
                            times_subscribed: "fois abonné",
                            owned_assistant: "Assistant Propre",
                            subscribed_assistant: "Abonné",
                            unsubscribe: "Supprimer l'abonnement",
                            unsubscribe_confirm_title: "Supprimer l’abonnement à « {{title}} » ?",
                            unsubscribe_confirm_message:
                                "Vous pouvez conserver les conversations avec cet assistant ou les supprimer avec l’abonnement. Les conversations supprimées ne peuvent pas être restaurées.",
                            unsubscribe_and_delete_chats_action: "Supprimer l’abonnement et les conversations",
                            unsubscribe_success_title: "Abonnement supprimé",
                            unsubscribe_success_message: 'L’abonnement à "{{title}}" a été supprimé.',
                            unsubscribe_delete_chats_success_message: "L’abonnement à « {{title}} » a été supprimé et ses conversations ont été supprimées.",
                            unsubscribe_failed_title: "L'abonnement n'a pas pu être supprimé",
                            unsubscribe_failed_message: "Une erreur est survenue lors de la suppression de l'abonnement.",
                            unsubscribe_delete_chats_failed_title: "Les conversations n’ont pas pu être supprimées",
                            unsubscribe_delete_chats_failed_message:
                                "L’abonnement a été supprimé. Vous retrouverez les conversations dans la barre latérale sous « Chats récents » et pourrez les y supprimer.",
                            unsubscribed_state_title: "Assistant non abonné",
                            unsubscribed_state_hint:
                                "Votre historique de conversation est conservé et reste consultable. Abonnez-vous à nouveau à l'assistant pour continuer à l'utiliser.",
                            revoked_state_title: "Vous n'avez plus accès à cet assistant",
                            revoked_state_hint:
                                "L'assistant existe toujours, mais vous n'avez plus accès à celui-ci. Votre historique de conversation est conservé et reste consultable.",
                            orphaned_chats_heading: "Assistants indisponibles",
                            orphaned_deleted_title: "Assistant supprimé",
                            orphaned_deleted_description: "L'assistant n'existe plus. L'historique des conversations est conservé et reste consultable.",
                            orphaned_unsubscribed_description: "L'assistant n'est plus abonné. Abonnez-vous à nouveau pour continuer à l'utiliser.",
                            orphaned_revoked_description: "Vous n'avez plus accès à cet assistant. Votre historique de conversation est conservé.",
                            revoked_badge: "Sans accès",
                            leftover_chats_cleanup_confirm_title: "Supprimer les conversations ?",
                            leftover_chats_cleanup_confirm_message:
                                "Toutes les conversations restantes de cet assistant seront supprimées définitivement. Cette action est irréversible.",
                            leftover_chats_cleanup_confirm_action: "Supprimer les conversations",
                            assistant_delete_chats_choice_message:
                                "Vous pouvez conserver les conversations avec cet assistant ou les supprimer avec lui. Cette action est irréversible.",
                            assistant_delete_confirm_title: "Supprimer l’assistant « {{title}} » ?",
                            delete_assistant_action: "Supprimer l’assistant",
                            delete_assistant_and_chats_action: "Supprimer l’assistant et les conversations",
                            delete_chats_action: "Supprimer ses conversations",
                            more_options: "Plus d'options",
                            local_badge: "Local",
                            pending_review_badge: "En attente",
                            inactive_badge: "Inactif",
                            featured_badge: "À la une",
                            local_state_title: "Cet assistant local est obsolète",
                            discovery_local_hint:
                                "Cet assistant est uniquement enregistré localement dans votre navigateur et sera perdu si vous changez d'appareil. Enregistrez-le maintenant pour le conserver durablement.",
                            local_chat_warning:
                                "Cet assistant est uniquement enregistré localement dans votre navigateur et sera perdu si vous changez d'appareil. Enregistrez-le maintenant pour le conserver durablement.",
                            local_state_publish_action: "Enregistrer",
                            local_migration_confirm_title: "Enregistrer l’assistant « {{title}} » ?",
                            local_migration_confirm_message:
                                "Cet assistant n’est actuellement enregistré que dans ce navigateur. En l’enregistrant, il sera conservé de manière privée dans votre compte afin de ne pas être perdu. Vous pourrez ensuite le partager dans les paramètres.",
                            local_migration_confirm_action: "Enregistrer",
                            local_migration_success_title: "Assistant enregistré",
                            local_migration_success_message: `L'assistant "{{title}}" a été enregistré.`,
                            local_migration_failed_title: "L'assistant n'a pas pu être enregistré",
                            local_migration_failed_default: "Une erreur est survenue lors de l'enregistrement de l'assistant.",
                            deleted_badge: "Supprimé",
                            deleted_state_title: "Cet assistant communautaire n'est plus disponible",
                            deleted_state_body:
                                "L'assistant d'origine n'est plus disponible ni pris en charge. Vous ne pouvez plus continuer à l'utiliser directement.",
                            deleted_state_body_continue:
                                "Si vous voulez continuer avec cette configuration, enregistrez-la comme votre propre assistant. Vous pouvez encore consulter les anciens chats en lecture seule.",
                            discovery_deleted_hint:
                                "Cet assistant communautaire a été supprimé par son créateur et n'est plus disponible. Vous pouvez toujours consulter l'ancien historique de chat en lecture seule.",
                            deleted_chat_warning: "Cet assistant a été supprimé. L'historique du chat est en lecture seule.",
                            missing_state_title: "Cet assistant n'est plus disponible",
                            missing_chat_warning:
                                "L'assistant a été supprimé. Votre historique des conversations est conservé et reste consultable. Si vous n'en avez plus besoin, vous pouvez le supprimer.",
                            deleted_state_history_action: "Historique",
                            deleted_state_no_history: "Aucun historique de chat local n'est disponible pour cet assistant.",
                            legacy_state_title: "Assistant communautaire obsolète",
                            legacy_state_hint:
                                "Cet assistant communautaire n'est plus pris en charge. Les anciens historiques de chat peuvent toujours être consultés. Veuillez supprimer cet assistant si vous n'en avez plus besoin."
                        },
                        toolsselector: {
                            title: "Outils disponibles",
                            select_all: "Tout sélectionner",
                            none: "Aucun outil disponible.",
                            apply: "Appliquer",
                            cancel: "Annuler"
                        },
                        globaltoasthandler: {
                            dismiss_aria_label: "Fermer la notification"
                        },
                        llmSelector: {
                            title: "Sélection du modèle de langage",
                            knowledge: "Niveau de connaissance",
                            context: "Contexte",
                            context_description:
                                "Quantité de texte que le modèle peut prendre en compte en même temps dans une conversation : messages, réponses et documents réunis.",
                            cost: "Coût",
                            locked_by_assistant: "Défini par cet assistant",
                            rating: "{{value}} sur {{max}}"
                        }
                    },
                    discovery: {
                        title: "Assistants",
                        subtitle: "Trouvez et gérez des assistants pour vos tâches récurrentes.",
                        reset_mock_data: "Réinitialiser les données fictives",
                        reset_mock_data_confirm_title: "Réinitialiser les données fictives ?",
                        reset_mock_data_confirm_message:
                            "Les assistants fictifs et les données de scénario seront restaurés à leur état initial. Vos autres assistants et conversations locaux sont conservés."
                    },
                    ...tutorialsTranslations.FR
                }
            },
            UK: {
                translation: {
                    external_link: {
                        title: "Відкрити зовнішнє посилання?",
                        description: "Це посилання веде на сайт поза дозволеними доменами.",
                        stripped_params: "Примітка: параметри посилання було вилучено з міркувань безпеки.",
                        stripped_params_detail: "(Усе після «?», а також якір після «#».)",
                        open: "Відкрити",
                        cancel: "Скасувати",
                        allow_session: "Більше не питати для цього URL (у цій сесії)"
                    },
                    document_library: documentLibraryTranslations.UK,
                    greetings: greetingTranslations.UK,
                    header: {
                        go_to_tutorials_aria: "Перейти до навчальних матеріалів та інструкцій",
                        go_to_tutorials: "Навчальні матеріали",
                        create_assistant: "Створити асистента",
                        nutzungsbedingungen: "Умови використання"
                    },
                    keyboard_shortcuts: {
                        title: "Сполучення клавіш",
                        new_chat: "Розпочати новий чат",
                        toggle_sidebar: "Відкрити або закрити бічну панель",
                        assistant_switcher: "Змінити асистента (у порожньому чаті)",
                        focus_composer: "Перейти до поля введення",
                        show_overview: "Показати сполучення клавіш",
                        keys: {
                            ctrl: "Ctrl",
                            shift: "Shift",
                            space: "Пробіл",
                            escape: "Esc"
                        }
                    },
                    chat_header: {
                        free_chat: "Вільний чат",
                        switch_description: "Змінити асистента",
                        new_chat_description: "Розпочати новий чат, вільний або з асистентом",
                        picker_label: "Вибрати асистента",
                        search_placeholder: "Шукати асистентів",
                        recent: "Нещодавно використані",
                        own: "Мої асистенти",
                        subscribed: "Підписані асистенти",
                        no_results: "Відповідних асистентів не знайдено",
                        results_count_one: "Знайдено {{count}} асистента",
                        results_count_few: "Знайдено {{count}} асистенти",
                        results_count_many: "Знайдено {{count}} асистентів",
                        results_count_other: "Знайдено {{count}} асистента",
                        loading: "Завантаження асистентів …",
                        load_error: "Не вдалося завантажити асистентів.",
                        discover_all: "Переглянути всіх асистентів",
                        restart_selection: "Новий чат",
                        hint: {
                            title: "Нове: обирайте асистента прямо тут",
                            text: "Тут можна перемикатися між вільним чатом і вашими асистентами. У поточному чаті це розпочне новий чат.",
                            got_it: "Зрозуміло",
                            open_switcher: "Відкрити вибір",
                            close: "Закрити підказку"
                        }
                    },
                    app_sidebar: {
                        home: "Головна",
                        assistants: "Асистенти",
                        new_chat: "Новий чат",
                        go_home: "Перейти на головну сторінку",
                        go_assistants: "Перейти до огляду асистентів",
                        start_new_chat: "Розпочати новий чат",
                        preferences_and_help: "Налаштування та допомога",
                        open_navigation: "Відкрити бічну панель",
                        close_navigation: "Закрити бічну панель",
                        resize_navigation: "Перемкнути навігацію з краю",
                        legal_review: "Юридична перевірка",
                        go_legal_review: "Відкрити юридичні перевірки",
                        admin_assistants: "Усі помічники",
                        go_admin_assistants: "Відкрити всіх помічників"
                    },
                    admin: {
                        legal_review: {
                            title: "Юридичні перевірки",
                            subtitle: "Перевірте асистентів із можливими випадками використання високого ризику.",
                            pending: "Перевірка очікує",
                            version: "Версія {{version}}",
                            reason_label: "Примітка до рішення",
                            reason_hint: "Коротко опишіть підставу вашого рішення.",
                            approve: "Схвалити",
                            deactivate: "Деактивувати",
                            empty: "Усі асистенти перевірені.",
                            load_failed: "Не вдалося завантажити чергу перевірки.",
                            update_failed: "Не вдалося зберегти рішення щодо перевірки.",
                            conflict: "Асистента було змінено. Чергу оновлено."
                        },
                        assistants: {
                            title: "Усі помічники",
                            subtitle: "Переглядайте помічників, їхній статус, доступ і поточну конфігурацію.",
                            filters: "Фільтрувати помічників",
                            search_placeholder: "Шукати помічника за назвою або описом",
                            all_states: "Усі статуси",
                            state_active: "Активний",
                            state_pending: "Очікує юридичної перевірки",
                            state_inactive: "Неактивний",
                            all_compliance: "Усі результати перевірки відповідності",
                            compliance_passed: "Перевірку пройдено",
                            compliance_high_risk: "Виявлено високий ризик",
                            compliance_error: "Перевірка не вдалася",
                            compliance_not_checked: "Не перевірено",
                            all_access: "Усі типи доступу",
                            access_private: "Приватний",
                            access_public: "Публічний",
                            access_hierarchical: "Спільний доступ за ієрархією",
                            department_label: "Відділ",
                            department_hint: "Враховує помічників цього відділу та підпорядкованих підрозділів.",
                            department_placeholder: "Наприклад, ITM",
                            sort_by: "Сортувати за",
                            sort_order: "Порядок сортування",
                            sort_updated: "Останнє оновлення",
                            sort_title: "Назва",
                            sort_subscriptions: "Підписки",
                            sort_desc: "За спаданням",
                            sort_asc: "За зростанням",
                            clear_filters: "Скинути фільтри",
                            load_failed: "Не вдалося завантажити список помічників.",
                            empty: "Жоден помічник не відповідає поточним фільтрам.",
                            results: "Помічники",
                            no_description: "Опис відсутній.",
                            version: "Версія {{version}}",
                            updated: "Оновлено {{date}}",
                            subscribers: "Підписок: {{count}}",
                            unknown_owner: "Невідомий автор",
                            hierarchy: "Доступ надано для",
                            open_legal_review: "Відкрити юридичну перевірку",
                            load_more: "Завантажити більше помічників",
                            featured: "Рекомендовані",
                            remove_featured: "Зняти позначку «Рекомендовані»",
                            mark_featured: "Позначити як рекомендовані"
                        },
                        mcp_tools: mcpToolsTranslations.UK
                    },
                    empty_chat: {
                        recent_assistants: "Нещодавно використані",
                        recommended_assistants: "Рекомендовані асистенти",
                        all_assistants: "Усі асистенти",
                        recommended_badge: "Рекомендовано"
                    },
                    chat: {
                        prompt: "Задайте питання або завантажте документ",
                        prompt_no_upload: "Задайте питання",
                        answer_loading: "Створення відповіді",
                        activity_running_tool: "Використовую {{tool}}",
                        activity_steps_one: "{{count}} крок",
                        activity_steps_few: "{{count}} кроки",
                        activity_steps_many: "{{count}} кроків",
                        activity_steps_other: "{{count}} кроку",
                        activity_step_failed: "не вдалося",
                        activity_step_rejected: "відхилено",
                        activity_rejected_count: "відхилено: {{count}}",
                        tool_approval_title: "MUCGPT хоче використати {{tool}}",
                        tool_approval_position: "{{current}} з {{total}}",
                        tool_approval_sent: "Ці дані буде надіслано",
                        tool_approval_classification_public: "{{tool}} дозволено лише для публічних даних",
                        tool_approval_classification_internal: "{{tool}} дозволено для внутрішніх даних, але не для конфіденційних",
                        tool_approval_classification_confidential: "{{tool}} дозволено також для конфіденційних даних",
                        tool_approval_approve: "Надіслати",
                        tool_approval_reject: "Не надсилати",
                        tool_approval_approve_label: "Надіслати запит до {{tool}}",
                        tool_approval_reject_label: "Не надсилати запит до {{tool}}",
                        image_show: "Показати зображення",
                        image_hide: "Не показувати",
                        image_load_failed:
                            "Зображення не вдалося відобразити. Можливо, адресу заради безпеки було скорочено, або зображення більше не існує за нею.",
                        image_load_too_small: "Зображення занадто мале для відображення.",
                        activity_failed_count: "{{count}} з помилкою",
                        activity_duration: "{{seconds}} с",
                        activity_evaluating: "Аналізую результати",
                        activity_thinking_stages: ["Думаю", "Ще думаю", "Складне питання – майже готово"],
                        show_ag_ui_events: "Показати події AG-UI",
                        usage_context: "Використання",
                        usage_context_summary: "Використання: {{used}} / {{max}} токенів ({{percent}}%)",
                        usage_context_summary_no_max: "Використання: {{used}} токенів",
                        usage_cost: "Вартість (орієнтовно): {{cost}}",
                        usage_help_context:
                            "Контекстне вікно містить останні повідомлення. Коли воно заповниться, MUCGPT не зможе приймати нові повідомлення, поки ви не почнете новий чат.",
                        usage_help_context_warning_lead: "Контекст заповнюється.",
                        usage_help_context_warning_detail: "Коли він заповниться, MUCGPT не зможе приймати нові повідомлення, поки ви не почнете новий чат.",
                        usage_nudge_warning_detail:
                            "Новий чат не перенесе поточну історію. Ви також можете просто продовжити писати, доки контекст не заповниться, після цього MUCGPT не зможе приймати нові повідомлення.",
                        usage_help_context_critical_lead: "Контекст майже повний.",
                        usage_help_context_critical_detail: "Незабаром MUCGPT не зможе приймати нові повідомлення. Варто почати новий чат.",
                        usage_full_warning_lead: "Контекст заповнений.",
                        usage_full_warning_detail: "MUCGPT не може приймати нові повідомлення. Почніть новий чат, щоб продовжити.",
                        usage_nudge_title: "Цей чат стає дуже довгим.",
                        usage_nudge_description: "Незабаром MUCGPT може не враховувати ранніший вміст.",
                        usage_nudge_later: "Пізніше",
                        usage_warning_title: "Цей чат дуже довгий.",
                        usage_warning_description: "Новий чат не перенесе поточну історію, але поверне MUCGPT повний контекст для нових повідомлень.",
                        usage_start_new_chat: "Розпочати новий чат",
                        usage_dismiss_warning: "Закрити підказку",
                        follow_up_actions: {
                            shorter: "Коротше",
                            longer: "Довше",
                            formal: "Офіційніше",
                            informal: "Неофіційніше",
                            shorter_prompt:
                                "Сформулюйте ваше останнє повідомлення в новий коротший текст, який відображає оригінальний зміст у скороченому та стислому вигляді. Цей текст має містити найважливішу інформацію та покращити розуміння читача.",
                            longer_prompt:
                                "Сформулюйте ваше останнє повідомлення в новий довший текст, який розширює оригінальний зміст та додає більше деталей і контекстної інформації. Цей текст має поглибити розуміння читача та надати більш всебічний погляд на тему.",
                            formal_prompt:
                                "Сформулюйте ваше останнє повідомлення в новий офіційний текст, який представляє оригінальний зміст у академічному стилі. Цей текст має мати чітку структуру, використовувати точну та фактичну мову та надавати читачеві професійний досвід читання",
                            informal_prompt:
                                "Сформулюйте ваше останнє повідомлення в новий неофіційний текст, який відображає оригінальний зміст у невимушеному стилі. Цей текст має надавати читачеві розслаблений досвід читання за допомогою легкої та зрозумілої мови та, можливо, гумористичних елементів."
                        }
                    },
                    canvas: {
                        toggle: "Відкрити canvas",
                        panel_title: "Canvas",
                        status_writing: "Агент пише…",
                        limit_warning: "Текст задовгий: сіру частину агент не читає, але вона зберігається разом із чатом.",
                        limit_reject_blocked: "Зміну не вдалося відхилити. Скоротіть текст поза позначеними змінами та спробуйте ще раз.",
                        limit_persist_notice:
                            "Документ перевищує ліміт збереження. Він залишається доступним для читання та експорту, але агент не редагуватиме його — зменшіть вміст, щоб знову увімкнути редагування агентом.",
                        split_divider: "Змінити ширину canvas",
                        empty_state: "Порожній canvas",
                        empty_state_hint: "Напишіть тут свою чернетку або доручіть агенту перший текст.",
                        context_menu: {
                            open: "Дії з canvas",
                            insert_into_chat: "Перенести в чат",
                            agent_revise: "Доручити агенту доопрацювати",
                            agent_revise_template: "Будь ласка, доопрацюйте наступний виділений текст із canvas:\n\n{{selection}}"
                        },
                        review: {
                            pending_one: "{{count}} зміна до перевірки",
                            pending_few: "{{count}} зміни до перевірки",
                            pending_many: "{{count}} змін до перевірки",
                            pending_other: "{{count}} змін до перевірки",
                            hint: "Натисніть на виділений новий текст, щоб прийняти зміну. Натисніть на закреслений вилучений текст, щоб відхилити її. Кнопки ✓ і ✕ біля кожної зміни роблять те саме з клавіатури. Непереглянуті зміни застосовуються автоматично під час наступного повідомлення асистенту.",
                            accept_all: "Прийняти всі",
                            reject_all: "Відхилити всі",
                            added_text: "Доданий текст:",
                            removed_text: "Вилучений текст:",
                            accept_new: "Прийняти новий текст",
                            keep_old: "Залишити старий текст",
                            remove_old: "Видалити старий текст",
                            remove_new: "Видалити новий текст"
                        },
                        toolbar: {
                            label: "Інструменти canvas",
                            undo: "Скасувати",
                            redo: "Повторити",
                            bold: "Напівжирний",
                            italic: "Курсив",
                            underline: "Підкреслений",
                            heading_1: "Заголовок 1",
                            heading_2: "Заголовок 2",
                            heading_3: "Заголовок 3",
                            bullet_list: "Маркований список",
                            ordered_list: "Нумерований список",
                            insert_table: "Вставити таблицю",
                            table_add_row_above: "Додати рядок вище",
                            table_add_row_below: "Додати рядок нижче",
                            table_add_column_before: "Додати стовпець перед",
                            table_add_column_after: "Додати стовпець після",
                            table_delete_row: "Видалити рядок",
                            table_delete_column: "Видалити стовпець",
                            table_delete_table: "Видалити таблицю",
                            save_version: "Зберегти версію",
                            export: "Експорт",
                            export_md: "Markdown (.md)",
                            export_pdf: "PDF (.pdf)",
                            export_word: "Word (.docx)",
                            export_excel: "Excel (.xlsx)",
                            export_failed: "Помилка експорту",
                            export_started: "Експорт створено – '{{filename}}' збережено у ваших завантаженнях.",
                            export_failed_message: "Не вдалося експортувати в {{target}}. Спробуйте ще раз.",
                            export_images_failed_title: "Деякі зображення відсутні в експорті '{{filename}}'",
                            export_images_failed_intro: "Ці зображення не вдалося включити до експорту:",
                            export_images_failure_forbidden_one: "{{count}} зображення не вдалося завантажити автоматично",
                            export_images_failure_forbidden_few: "{{count}} зображення не вдалося завантажити автоматично",
                            export_images_failure_forbidden_many: "{{count}} зображень не вдалося завантажити автоматично",
                            export_images_failure_unsupported_one: "{{count}} зображення має тип файлу, який не підтримується цим експортом",
                            export_images_failure_unsupported_few: "{{count}} зображення мають тип файлу, який не підтримується цим експортом",
                            export_images_failure_unsupported_many: "{{count}} зображень мають тип файлу, який не підтримується цим експортом",
                            export_images_failure_too_large_one: "{{count}} зображення завелике для експорту",
                            export_images_failure_too_large_few: "{{count}} зображення завеликі для експорту",
                            export_images_failure_too_large_many: "{{count}} зображень завеликі для експорту",
                            export_images_failure_error_one: "{{count}} URL зображення не вдалося завантажити через помилку",
                            export_images_failure_error_few: "{{count}} URL зображення не вдалося завантажити через помилку",
                            export_images_failure_error_many: "{{count}} URL зображень не вдалося завантажити через помилку",
                            export_images_failure_load_failed_one: "{{count}} URL зображення не вдалося завантажити",
                            export_images_failure_load_failed_few: "{{count}} URL зображення не вдалося завантажити",
                            export_images_failure_load_failed_many: "{{count}} URL зображень не вдалося завантажити",
                            close: "Закрити canvas"
                        },
                        fragment: {
                            title: "Canvas",
                            copy: "Копіювати в canvas",
                            copy_tooltip: "Відкриває canvas і замінює його вміст цим текстом"
                        },
                        versions: {
                            title: "Версії",
                            manual_group: "Збережені версії",
                            auto_group: "Історія",
                            restore: "Відновити",
                            close: "Закрити версії",
                            diff_caption: "Різниця з поточним текстом",
                            no_difference: "Без змін щодо поточного тексту",
                            empty: "Ще немає збережених версій.",
                            source_manual: "Збережено вручну",
                            source_agent: "До зміни агента",
                            source_agent_result: "Після зміни агента",
                            source_restore: "Відновлено",
                            source_restore_before: "До відновлення",
                            source_autosave: "Автоматичне резервне копіювання",
                            source_cleared: "Очищено",
                            source_local: "Лише локально (перезаписано)"
                        }
                    },
                    version: {
                        header: "Що нового?",
                        added: "Нове",
                        fixed: "Виправлено помилки",
                        changed: "Зміни"
                    },
                    common: {
                        open_menu: "Відкрити меню",
                        close_menu: "Закрити меню",
                        info_link_button_label: "Докладніше про {{name}} (відкривається в новій вкладці)",
                        skip_to_content: "Перейти до основного контенту",
                        main_navigation: "Головна навігація",
                        home_link: "Повернутися на головну сторінку",
                        environment_label: "Середовище: {{env}}",
                        footer_credit: "Made with ❤️ & ☕ by",
                        user_settings: "Налаштування користувача",
                        my_profile: "Мій профіль",
                        main_content: "Основний контент",
                        settings: "Налаштування",
                        language: "Мова",
                        messages: "Повідомлення",
                        starter_prompts: "Стартові підказки",
                        sidebar_show: "Показати бічну панель",
                        sidebar_hide: "Сховати бічну панель",
                        cancel: "Скасувати",
                        close: "Закрити",
                        create: "Створити",
                        back: "Назад",
                        ok: "OK",
                        next: "Далі",
                        loading: "Завантаження конфігурації...",
                        language_names: {
                            DE: "Німецька",
                            EN: "Англійська",
                            BA: "Баварська",
                            FR: "Французька",
                            UK: "Українська"
                        },
                        edit: "Редагувати",
                        delete: "Видалити",
                        errors: {
                            config_not_loaded: "Не вдалося завантажити конфігурацію.",
                            failed_to_load_config: "Помилка завантаження конфігурації.",
                            configuration_error: "Помилка конфігурації",
                            unauthorized_title: "Доступ заборонено",
                            unauthorized_message: "Привіт, {{name}}, у вас немає дозволу на доступ до цього додатку.",
                            assistants_busy: "Асистенти наразі недоступні через велику кількість запитів. Будь ласка, спробуйте за кілька хвилин.",
                            unauthorized_link_text: "Отримати дозвіл",
                            provider: {
                                details: "Показати деталі",
                                details_title: "Деталі помилки",
                                copy_details: "Копіювати деталі",
                                details_copied: "Скопійовано",
                                details_copy_failed: "Не вдалося скопіювати",
                                close_details: "Закрити",
                                unknown: "У чаті сталася помилка. Спробуйте ще раз.",
                                document_unavailable:
                                    "Принаймні один прикріплений документ більше недоступний. Перевірте стан своїх документів у розділі «{{documents}}».",
                                content_filter: "Відповідь заблокував фільтр вмісту. Чат не можна продовжити в цьому місці.",
                                rate_limited: "Служба ШІ зараз перевантажена. Спробуйте незабаром ще раз.",
                                authentication: "Не вдалося увійти до служби ШІ. Зверніться до служби підтримки.",
                                permission_denied: "MUCGPT не має дозволу на використання цієї моделі. Зверніться до служби підтримки.",
                                model_not_found: "Обрана модель недоступна у службі ШІ. Виберіть іншу модель.",
                                context_length_exceeded: "Розмова задовга для цієї моделі. Почніть новий чат або скоротіть повідомлення.",
                                request_timeout: "Служба ШІ вчасно не відповіла. Спробуйте ще раз.",
                                connection_error: "Служба ШІ зараз недоступна. Спробуйте пізніше.",
                                server_error: "Служба ШІ повідомила про внутрішню помилку. Спробуйте пізніше."
                            }
                        }
                    },
                    components: {
                        table_renderer: {
                            download_csv: "Завантажити у форматі CSV",
                            table_aria_label: "Таблиця даних"
                        },
                        assistant_chat: {
                            actions: "Дії",

                            load_assistant_failed: "Не вдалося завантажити асистента",
                            assistant_not_found: "Асистента не знайдено",
                            load_assistant_failed_message: "Сталася помилка під час завантаження асистента",
                            load_chat_failed: "Не вдалося завантажити чат",
                            load_chat_failed_message: "Сталася помилка під час завантаження історії чату",

                            delete_assistant_success: "Асистента було видалено",
                            delete_assistant_success_message: "Асистента '{{title}}' було успішно видалено",
                            delete_assistant_failed: "Не вдалося видалити асистента",
                            delete_assistant_failed_message: "Сталася помилка під час видалення асистента",

                            update_assistant_success: "Асистента було оновлено",
                            update_assistant_success_message: "Асистента '{{title}}' було успішно оновлено",
                            update_assistant_failed: "Не вдалося оновити асистента",
                            update_assistant_failed_message: "Під час оновлення асистента виникла помилка",
                            default_model_unavailable: "Стандартна модель недоступна",
                            default_model_unavailable_message:
                                "Налаштована стандартна модель '{{modelName}}' більше недоступна. Будь ласка, виберіть іншу модель."
                        },
                        assistant_stats: {
                            title: "Статистика Бота",
                            visibility_label: "Видимість:",
                            visibility_visible: "Видимий",
                            visibility_invisible: "Невидимий",
                            publication_label: "Публікація:",
                            publication_public: "Публічний",
                            publication_departments: "Видимий для {{count}} відділів",
                            subscriptions_label: "Підписки:",
                            version_label: "Версія:"
                        },
                        not_subscribed_dialog: {
                            subscribe_title: "Підписатися на асистента",
                            subscribe_message: "Ви ще не підписані на асистента '{{assistantTitle}}'. Бажаєте підписатися зараз?",
                            subscribe_info: "Підписавшись, ви отримаєте доступ до всіх функцій цього асистента.",
                            subscribe_button: "Підписатися",
                            subscribe_success: "Успішно підписано",
                            subscribe_success_message: "Ви успішно підписалися на асистента '{{assistantTitle}}'",
                            no_access_title: "Немає доступу",
                            no_access_message: "У вас немає доступу до асистента '{{assistantTitle}}'.",
                            no_access_info: "Будь ласка, зверніться до створювача асистента, щоб отримати доступ."
                        },
                        department_dropdown: {
                            placeholder: "Пошук відділу...",
                            no_matches: "Немає збігів",
                            own_department_label: "(Ваш відділ)",
                            load_error: "Не вдалося завантажити каталог",
                            collapse: "Згорнути",
                            expand: "Розгорнути",
                            me: "Я",
                            loading: "Завантаження...",
                            loading_short: "...",
                            clear_all: "Очистити все",
                            remove_department: "Видалити відділ {{name}}"
                        },
                        terms_of_use: {
                            label: "Умови використання",
                            acceptance_required: "Умови використання (потрібне прийняття)",
                            accept: "Прийняти"
                        },
                        versioninfo: {
                            label: "Версія",
                            details: "Деталі версії",
                            whats_new: "Що нового?"
                        },
                        feedback: {
                            aria_label: "Надіслати відгук електронною поштою",
                            label: "Відгук"
                        },
                        faqbutton: {
                            label: "Запитання та відповіді",
                            aria_label: "Відкрити запитання та відповіді"
                        },
                        announcements: {
                            info: "Повідомлення",
                            warning: "Попередження",
                            dismiss_info: "Закрити повідомлення",
                            dismiss_warning: "Закрити попередження"
                        },
                        incident_report_button: {
                            label: "Повідомити про збій",
                            aria_label: "Повідомити про збій"
                        },
                        feature_request_button: {
                            label: "Удосконалення",
                            aria_label: "Удосконалення"
                        },
                        theme_selector: {
                            label: "Вигляд",
                            light: "Світла",
                            dark: "Темна",
                            system: "Системна"
                        },
                        sumlength: {
                            sentences: "Два речення",
                            bullets: "П'ять пунктів",
                            quarter: "1/4 довжини"
                        },
                        answererror: {
                            retry: "Спробувати знову"
                        },
                        answer: {
                            regenerate: "Регенерувати відповідь",
                            copy: "Копіювати відповідь",
                            unformat: "Неформатована відповідь"
                        },
                        mermaid: {
                            download: "Завантажити діаграму",
                            render: "Малювати діаграму...",
                            error: "На жаль, діаграму не можна відобразити через помилки.",
                            zoomIn: "Збільшити",
                            zoomOut: "Зменшити",
                            resetZoom: "Скинути масштаб",
                            panHint: "Перетягніть для переміщення • Ctrl+прокрутка для масштабування • Подвійний клік для скидання",
                            zoomHint: "Ctrl+прокрутка для масштабування • Подвійний клік для підгонки"
                        },
                        drawio: {
                            download: "Завантажити діаграму",
                            render: "Малювати діаграму...",
                            error: "На жаль, діаграму draw.io не можна відобразити через помилки.",
                            charactersWritten: "Написано символів"
                        },
                        mindmap: {
                            download: "Завантажити",
                            reset: "Скинути вигляд",
                            source: "Вигляд даних",
                            mindmap: "Вигляд інтелектуальної карти",
                            exitFullscreen: "Вийти з повноекранного режиму",
                            fullscreen: "Повноекранний режим",
                            loading: "Завантаження інтелектуальної карти...",
                            errors: {
                                insufficientContent: "Недостатньо вмісту для інтелектуальної карти",
                                transformationError: "Не вдалося створити інтелектуальну карту через помилку"
                            }
                        },
                        sumanswer: {
                            header: "Унікальні аспекти/сутності:",
                            alternative: "Резюме",
                            copy: "Копіювати резюме"
                        },
                        questioninput: {
                            tokensused: "Використано токени",
                            limit: ". Старіші введення не будуть враховані при генерації!",
                            errorhint: "MUCGPT може помилятися. Перевірте важливу інформацію.",
                            high_risk_hint: "Використання для <tutorial>цілей з високим ризиком</tutorial> відповідно до Регламенту ЄС про ШІ заборонено.",
                            toolsselectorbutton_tooltip: "Вибрати інструменти",
                            tool_header: "Вибрати додаткові інструменти:",
                            send_question: "Надіслати питання",
                            tools: "Інструменти",
                            active_tools: "Активні інструменти: {{tools}}",
                            assistant_tools_section: "Надані асистентом",
                            optional_tools_section: "Додаткові інструменти"
                        },
                        microphonebutton: {
                            record: "Почати мовний ввід",
                            stop: "Зупинити запис",
                            transcribing: "Транскрибування...",
                            loading_model: "Завантаження моделі..."
                        },
                        transcription: {
                            beta: "Бета",
                            setup_tooltip: "Завантажити мовну модель",
                            download: "Завантажити модель",
                            retry: "Спробувати знову",
                            redownload: "Завантажити знову",
                            cancel_download: "Скасувати завантаження",
                            downloading: "Модель завантажується ({{progress}} %{{mb}})",
                            loading: "Завантаження мовної моделі …",
                            load_timeout: "Мовну модель не вдалося завантажити (перевищено час).",
                            not_downloaded_hint: "Працює повністю у браузері · разове завантаження",
                            unverified: "Мовна модель уже є, але не вдалося її завантажити. Можливо, кеш пошкоджено.",
                            webgpu_only_error: "Ця модель потребує WebGPU, яке недоступне у вашому браузері.",
                            language_unsupported: "Обрана мова не підтримується цією мовною моделлю.",
                            size_hint: "Розмір: {{size}}",
                            delete_model: "Видалити модель"
                        },
                        suminput: {
                            tokensused: "Використано токени",
                            limit: ". Старіші введення не будуть враховані при генерації!",
                            removedocument: "Видалити документ"
                        },
                        assistantsettingsdrawer: {
                            expand: "Розгорнути вигляд",
                            collapse: "Згорнути вигляд",
                            delete: "Видалити асистента",
                            edit: "Редагувати асистента",
                            finish_edit: "Завершити редагування",
                            show_configurations: "Показати конфігурації",
                            close_configurations: "Закрити конфігурації",
                            "unpublish-button": "Скасувати публікацію",
                            "remove-assistant": "Видалити асистента",
                            publish: "Опублікувати",
                            unpublish: "Скасувати публікацію",
                            export: "Експортувати",
                            export_failed: "Не вдалося експортувати асистента",
                            deleted_warning: "Цей асистент був видалений з спільноти і більше не доступний."
                        },
                        answericon: {
                            label: "Повідомлення MUCGPT"
                        },
                        usericon: {
                            label: "Ваше повідомлення"
                        },
                        example: {
                            label: "Приклад"
                        },
                        deleteMessage: {
                            label: "Видалити повідомлення"
                        },
                        user_message: {
                            show_more: "Показати більше",
                            show_less: "Показати менше"
                        },
                        follow_up_action: {
                            name: "Рекомендовані відповіді"
                        },
                        history: {
                            history: "Історія",
                            recents_label: "Недавні чати",
                            newchat: "Дайте нову назву чату:",
                            options: "Опції чату",
                            rename: "Перейменувати чат",
                            delete: "Видалити чат",
                            delete_confirm_title: "Видалити чат «{{name}}»?",
                            delete_confirm_message: "Усю історію чату буде видалено назавжди. Цю дію не можна скасувати.",
                            delete_success_title: "Чат видалено",
                            delete_success_message: '"{{name}}" видалено.',
                            delete_chats_success_title: "Чати видалено",
                            delete_chats_success_message: "Чати асистента видалено.",
                            delete_failed_title: "Не вдалося видалити чат",
                            delete_failed_message: '"{{name}}" не вдалося видалити. Спробуйте ще раз.',
                            rename_failed_title: "Не вдалося перейменувати чат",
                            rename_failed_message: "Не вдалося перейменувати чат. Спробуйте ще раз.",
                            favorite_failed_title: "Не вдалося оновити чат",
                            favorite_failed_message: "Не вдалося зберегти налаштування закріплення. Спробуйте ще раз.",
                            pin_chat: "Закріпити чат",
                            unpin_chat: "Відкріпити чат",
                            loading: "Завантаження історії",
                            empty: "Чатів ще немає",
                            empty_assistant: "Немає чатів із цим асистентом",
                            all_chats: "Усі",
                            current_assistant: "Цей асистент",
                            unnamed_chat: "Чат без назви",
                            show_history: "Показати історію"
                        },
                        add_assistant_button: {
                            add_assistant: "Створити"
                        },
                        import_assistant: {
                            import: "Імпортувати",
                            import_error: "Помилка імпорту",
                            import_failed: "Не вдалося імпортувати файл",
                            unsupported_filename: "Можна імпортувати лише файли з одним розширенням .json. Файли на кшталт assistant.exe.json не дозволені.",
                            malformed_json: "Файл не містить дійсного JSON. Експортуйте асистента ще раз і повторіть спробу.",
                            invalid_structure:
                                "JSON-файл є дійсним, але не є підтримуваним експортом асистента. Відсутні потрібні дані або вони мають недійсний формат.",
                            import_invalid_format: "Недійсний формат файлу. Файл повинен містити назву та системний запит.",
                            draft_exists_title: "Перезаписати наявну чернетку?",
                            draft_exists_message: "У вас вже є незбережена чернетка асистента. Імпорт перезапише цю чернетку.",
                            draft_exists_overwrite: "Перезаписати",
                            draft_exists_open: "Відкрити наявну чернетку"
                        },
                        assistant_preview: {
                            title: "Чат попереднього перегляду",
                            welcome: "Протестуйте свого асистента тут. Ця розмова не зберігається.",
                            reset: "Очистити чат",
                            resize: "Налаштувати ширину перегляду",
                            hide: "Сховати перегляд",
                            show: "Показати перегляд"
                        },
                        assistant_editor: {
                            // Page titles (differ between create and edit)
                            create_title: "Створити асистента",
                            edit_title: "Редагувати асистента",
                            page_helper_create:
                                "Створіть асистента для чіткого сценарію використання. Визначте, що він має робити, як поводитися та які інструменти може використовувати.",
                            page_helper_edit: "Редагуйте завдання, поведінку та інструменти цього асистента. Зміни застосовуються до майбутніх розмов.",
                            builder_main_label: "Налаштувати асистента",
                            action_status_required_open: "Обов'язкові поля відкриті",
                            action_status_ready_create: "Готово до створення",
                            action_status_ready_save: "Готово до збереження",
                            action_status_read_only: "Лише читання",
                            pending_review_notice:
                                "Цей асистент наразі проходить юридичну перевірку відповідно до ЄС AI ACT. Автор може й надалі його редагувати, але спілкуватися з асистентом можна буде лише після завершення перевірки.",
                            inactive_notice: "Цей асистент був деактивований адміністраторами і наразі недоступний для спілкування.",

                            // Create-only: Mode selector
                            subtitle_mode_select: "Оберіть, як ви хочете почати",
                            create_manually: "Створити вручну",
                            create_manually_description: "Почніть з нуля. Самостійно визначте інструменти, поведінку та промпти.",
                            create_manually_hint: "Для повного контролю з самого початку",
                            generate_with_mucgpt: "Згенерувати з MUCGPT",
                            generate_with_mucgpt_description: "Опишіть ваші вимоги, і MUCGPT згенерує конфігурацію.",
                            generate_with_mucgpt_hint: "Для швидкого першого чернеткового варіанту",
                            recommended: "Рекомендовано",

                            // Create-only: AI description input
                            subtitle_ai_input: "Опишіть вашого асистента та створіть перший чернетковий варіант",
                            ai_input_label: "Що має робити ваш асистент?",
                            ai_input_placeholder: "Наприклад: асистент перекладає введений текст англійською.",
                            try_example: "СПРОБУЙТЕ ПРИКЛАД:",
                            generate_button: "Згенерувати асистента",
                            generating: "Генерування...",
                            description_required: "Будь ласка, введіть опис, щоб MUCGPT міг згенерувати асистента",
                            example_one: "Приклад 1: Перекладач",
                            example_two: "Приклад 2: Електронний лист",
                            example_three: "Приклад 3: Синоніми",
                            create_example_one: "Англійський перекладач: асистент перекладає введений текст англійською.",
                            create_example_two: "Асистент є працівником міста Мюнхен і ввічливо та індивідуально відповідає на вхідні електронні листи.",
                            create_example_three: "Асистент створює десять різних перефразувань або синонімів до введеного слова чи речення.",

                            // Shared field labels
                            title: "Назва",
                            title_placeholder: "Наприклад: Англійський перекладач",
                            description: "Опис",
                            description_placeholder: "Наприклад: асистент перекладає введений текст англійською.",
                            info_link: "Посилання з додатковою інформацією",
                            info_link_placeholder: "https://wiki.example.com/my-assistant",
                            info_link_description: "Зовнішня сторінка з докладнішою інформацією про цього асистента, наприклад вікі команди чи посібник.",
                            info_link_invalid: "Будь ласка, введіть дійсну https-URL.",
                            default_assistant_title: "Асистент",
                            default_assistant_description: "Асистент",
                            system_prompt: "Системний промпт",
                            system_prompt_description:
                                "Базова інструкція для асистента. Вона визначає його роль, завдання та правила поведінки при відповідях.",
                            system_prompt_locked_during_check: "Системний промпт заблоковано, поки триває перевірка.",
                            prompt_placeholder:
                                "Ти асистент для електронних листів.\n\nЗавдання:\nПиши короткі та ввічливі чернетки.\n\nПравила:\n- Використовуй ввічливе звернення (Ви).\n- Пиши лаконічно.",

                            // Settings section headers
                            section_basic: "Основна інформація",
                            section_instructions: "Інструкції",
                            section_behaviour: "Модель та генерація",
                            section_tools: "Інструменти",
                            section_conversation_options: "Опції розмови",
                            section_access: "Доступ і видимість",
                            section_review: "Дотримання заборони використання з високим ризиком",

                            // Review section
                            review_confirmation_label:
                                "Я підтверджую, що цей асистент не призначений для використання з недозволеною в MUCGPT ціллю з високим ризиком.",
                            review_required_hint: "Це підтвердження необхідне для створення або збереження асистента.",
                            review_intro_description:
                                "Системи ШІ з високим ризиком не заборонені Регламентом Європейського Союзу про штучний інтелект, але суворо регулюються. MUCGPT не може забезпечити виконання відповідних юридичних зобов'язань. Тому {{termsLink}} не дозволяють використовувати MUCGPT для цілей із високим ризиком.",
                            review_terms_link: "умови використання MUCGPT",
                            review_intro_description_2:
                                "Ця заборона стосується цілей, через які системи ШІ класифікуються як системи ШІ з високим ризиком відповідно до Регламенту про ШІ. Зокрема, Регламент класифікує системи ШІ як високоризикові, якщо вони призначені для однієї з цілей, перелічених у Додатку III, і становлять значний ризик шкоди для здоров'я, безпеки або основоположних прав фізичних осіб. Цілі, перелічені в Додатку III, охоплюють, зокрема, такі сфери, як освіта, зайнятість, державні послуги та міграція.",
                            review_check_title: "Перевірити інструкції",
                            review_check_description: "Перевірте системний промпт асистента на ознаки можливих цілей використання з високим ризиком.",
                            review_check_learn_more: "Дізнатися більше про цілі використання з високим ризиком",
                            review_check_supplement:
                                "Перевірка є лише первинним приблизним орієнтиром і не може замінити юридичну перевірку людиною. У разі сумнівів зверніться до юридичного відділу, відповідального за вашу сферу, або не надсилайте промпт і не створюйте асистента.",
                            review_check_start: "Почати перевірку",
                            review_check_recheck: "Перевірити знову",
                            review_check_running: "Перевірка триває...",
                            review_result_passed_title: "Усі перевірки пройдено",
                            review_result_passed_description:
                                "Не виявлено ознак цілей із високим ризиком. Перевірка слугує лише орієнтиром. Будь ласка, підтвердьте нижче, що асистент не використовується для недопустимої мети з високим ризиком.",
                            review_result_warning_title: "Ознака можливої мети з високим ризиком.",
                            review_result_warning_guidance:
                                "Будь ласка, перегляньте системний промпт і, якщо потрібно, змініть його так, щоб не використовувалась недопустима мета з високим ризиком.",
                            review_result_error_title: "Помилка перевірки",
                            review_result_error_description:
                                "Перевірку не вдалося виконати. Збереження заблоковано, доки повторна перевірка не завершиться успішно.",
                            review_result_outdated_title: "Результат більше не актуальний",
                            review_result_outdated_description:
                                "Системний промпт було змінено після цієї перевірки. Виявлені ознаки стосуються попередньої версії. Запустіть перевірку ще раз, щоб отримати актуальний результат.",
                            review_confirmation_label_high_risk:
                                "Я переглянув(-ла) виявлені ознаки та підтверджую, що цей асистент не призначений для недопустимої в MUCGPT цілі з високим ризиком.",
                            review_category_migration_asylum_border: "Міграція, притулок та прикордонний контроль",
                            review_category_public_services_access: "Доступ до державних послуг",
                            review_category_hr_employment: "Зайнятість і персонал",
                            review_category_education: "Освіта та професійне навчання",

                            // Advanced settings fields
                            creativity: "Стиль відповіді",
                            creativity_placeholder: "Виберіть стиль відповіді...",
                            creativity_low: "Точно",
                            creativity_medium: "Збалансовано",
                            creativity_high: "Креативно",
                            creativity_description: "Керує тим, наскільки вільно асистент формулює відповіді та розвиває пропозиції.",
                            creativity_low_description: "Точно: відповіді залишаються близькими до завдання та уникають зайвих варіантів.",
                            creativity_medium_description: "Збалансовано: хороший баланс між надійними відповідями та гнучким формулюванням.",
                            creativity_high_description:
                                "Креативно: більше простору для ідей, альтернативних формулювань і менш очевидних пропозицій, але може менш строго дотримуватися інструкцій.",
                            default_model: "Фіксована модель",
                            default_model_description: "Ця модель використовується для всіх розмов. Користувачі не можуть вибрати іншу модель.",
                            default_model_placeholder: "Оберіть модель...",
                            no_default_model: "Можна вибрати в чаті",
                            no_default_model_description:
                                "Користувачі можуть вільно обирати в чаті з усіх наразі доступних моделей. Вибір не обмежено однією моделлю.",
                            departments: "Підрозділи",
                            departments_info: "Це підрозділи, які мають доступ до асистента. Усі підрозділи нижче у вибраній ієрархії також матимуть доступ.",

                            // Follow-up actions
                            follow_up_actions: "Наступні кроки",
                            follow_up_actions_description: "Дії, які пропонуються після відповіді як наступний крок.",
                            follow_up_action_label_placeholder: "напр. Скоротити",
                            follow_up_action_display_text: "Текст кнопки",
                            follow_up_action_prompt: "Промпт",
                            follow_up_action_untitled: "Нова наступна дія",
                            finish_follow_up_action_edit: "Готово",
                            follow_up_action_text_placeholder: "напр. Перепиши останню відповідь коротше, зберігши ключові пункти.",
                            add_follow_up_action: "Додати",
                            follow_up_actions_empty_title: "Немає наступних дій",
                            follow_up_actions_empty_description: "Додайте дії, які пропонуються після відповіді, наприклад скоротити або спростити.",

                            // Starter prompts
                            starter_prompts: "Початкові запити",
                            starter_prompts_description: "Типові завдання, які показуються під час відкриття асистента.",
                            starter_prompt_display_text: "Текст кнопки",
                            starter_prompt_prompt: "Промпт",
                            starter_prompt_untitled: "Новий початковий запит",
                            finish_starter_prompt_edit: "Готово",
                            starter_prompt_text_placeholder: "напр. Написати лист громадянці",
                            starter_prompt_value_placeholder:
                                "напр. Склади дружній і зрозумілий електронний лист громадянці, яка запитує про стан розгляду своєї заяви. Поясни, що перевірка ще триває, не називай конкретних строків і запропонуй подати відсутні документи.",
                            add_starter_prompt: "Додати",
                            starter_prompts_empty_title: "Немає початкових запитів",
                            starter_prompts_empty_description: "Додайте типові завдання, щоб користувачі швидше починали розмову.",

                            // DnD / list controls
                            drag_to_reorder: "Перетягнути для зміни порядку",
                            dnd_aria_label: "Змінити порядок елемента {{position}} з {{total}}",
                            move_up: "Вгору",
                            move_down: "Вниз",
                            remove: "Видалити",

                            // Save feedback
                            save: "Зберегти",
                            saved_successfully: "Успішно збережено!",
                            assistant_saved_description: "Асистента {{assistantName}} успішно збережено.",
                            assistant_saved_success: "Асистента успішно збережено!",
                            assistant_saved_message: 'Вашого асистента "{{title}}" створено та збережено.',

                            // Error messages
                            assistant_creation_failed: "Не вдалося створити асистента",
                            save_config_failed: "Не вдалося зберегти конфігурацію асистента",
                            assistant_save_failed: "Не вдалося зберегти асистента",
                            compliance_not_persisted_title: "Асистента збережено, результат перевірки не збережено",
                            compliance_not_persisted_message:
                                "Останній результат перевірки відповідності не вдалося підтвердити на сервері, тому його не було збережено. Асистента все одно збережено.",
                            compliance_verification_failed_actionable:
                                "Сервер не зміг підтвердити перевірку відповідності. Будь ласка, запустіть перевірку ще раз і зберігайте лише після успішної перевірки. Якщо проблема не зникне, зверніться до адміністратора.",
                            assistant_generated_success: "Асистента успішно згенеровано!",
                            assistant_generated_message: "Конфігурацію вашого асистента згенеровано. Тепер ви можете переглянути та налаштувати її.",
                            assistant_generation_failed: "Не вдалося згенерувати конфігурацію асистента",

                            // Discard confirmation
                            discard_title: "Відхилити зміни?",
                            discard_message: "Ваші незбережені зміни буде втрачено.",
                            discard_confirm_label: "Відхилити",
                            discard_cancel_label: "Продовжити редагування"
                        },
                        expandable_textarea: {
                            default_title: "Редагувати"
                        },
                        publish_assistant_dialog: {
                            title: "Опублікувати асистента",
                            version: "Версія",
                            assistant_info_title: "Безіменний асистент",
                            assistant_info_description: "Опис відсутній",
                            important_info_title: "Важлива інформація",
                            important_info_items: {
                                item1: "Асистент буде доступний відповідно до вашого вибору",
                                item2: "Опубліковані асистенти можуть використовуватися авторизованими користувачами",
                                item3: "Публікацію можна змінити або скасувати пізніше"
                            },
                            publication_options_title: "Параметри публікації",
                            visibility_public: "Публічно видимий",
                            visibility_private: "Приватний (тільки за посиланням)",
                            visibility_public_description: "Асистент з'являється в публічному списку асистентів",
                            visibility_private_description: "Асистент доступний тільки за прямим посиланням",
                            direct_link_label: "Пряме посилання на асистента:",
                            copy_link_tooltip: "Скопіювати посилання в буфер обміну",
                            copy_link_aria: "Скопіювати посилання",
                            departments_title: "Опублікувати для відділів",
                            departments_description: "Виберіть відділи, для яких асистент має бути доступним:",
                            no_departments_selected: "Не вибрано жодного відділу — публікація буде заблокована, доки не буде вибрано хоча б один відділ.",
                            cancel: "Скасувати",
                            confirm: "Підтвердити",
                            publishing: "Публікація...",
                            done: "Готово",
                            publish_assistant_success: "Бот успішно опублікований",
                            publish_assistant_success_message: "Бот '{{title}}' було успішно опубліковано"
                        },
                        search_assistant_button: {
                            search_assistants: "Пошук асистентів"
                        },
                        community_assistants: {
                            title: "Громадські Асистенти", // Ukrainisch
                            about: "Про",
                            search: "Шукати асистентів за назвою або описом.",
                            filter_by_tag: "Фільтрувати за тегом",
                            filter_all: "Спільнота",
                            filter_yours: "Ваші",
                            filter_subscribed: "Підписані",
                            my_assistants: "Мої асистенти",
                            discover_community: "Відкрити спільноту",
                            filter_my_all: "Усі",
                            filter_created_short: "Створені",
                            metadata_you: "Ви",
                            owner_details: "Власники",
                            private_label: "Приватний",
                            show_details: "Показати деталі",
                            show_more_personal_assistants: "Показати більше особистих асистентів",
                            empty_search_title: "Відповідних асистентів не знайдено",
                            empty_search_description: "Перевірте пошуковий запит або скиньте пошук.",
                            empty_search_reset: "Скинути пошук",
                            empty_my_title: "Ваша бібліотека порожня",
                            empty_my_description: "Створіть асистента для завдань, які регулярно повторюються.",
                            empty_community_title: "Громадські асистенти ще недоступні",
                            empty_community_description: "Опубліковані асистенти з'являться тут, щойно їх буде поширено в організації.",
                            empty_create_own: "Створити власного асистента",
                            system_prompt_copy: "Копіювати системний промпт",
                            system_prompt_copied: "Скопійовано",
                            show_more: "Показати більше",
                            show_more_count_one: "Показати ще {{count}}",
                            show_more_count_few: "Показати ще {{count}}",
                            show_more_count_many: "Показати ще {{count}}",
                            show_more_count_other: "Показати ще {{count}}",
                            show_less: "Показати менше",
                            section_in_chat: "У чаті",
                            section_configuration: "Конфігурація",
                            section_about: "Про цього асистента",
                            visibility: "Видимість",
                            share_link_copy: "Копіювати посилання для поширення",
                            share_link_copied: "Посилання скопійовано",
                            share_link_copy_failed: "Не вдалося скопіювати посилання",
                            created_by: "Автор",
                            subscribers: "Підписники",
                            responsible: "Відповідальні",
                            version: "Версія",
                            last_updated: "Востаннє змінено",
                            sort_by: "Сортувати за",
                            sort_title: "Назва",
                            sort_last_used: "Останнє використання",
                            sort_updated: "Останнє оновлення",
                            sort_subscriptions: "Підписки",
                            sort_popular: "Найпопулярніші",
                            sort_by_tooltip: "Змінити сортування асистентів",
                            save: "Зберегти асистента",

                            departments: "Авторизовані відділи",
                            departments_description: "Цей асистент авторизований для наступних організаційних підрозділів:",
                            department_single: "Відділ",
                            departments_plural: "Відділи",
                            public_access: "Публічний",
                            description: "Опис",
                            tools: "Інструменти",
                            tool_single: "Інструмент",
                            tools_plural: "Інструменти",
                            no_assistants_found: "Не знайдено асистентів, що відповідають вашим критеріям.",
                            back_to_search: "Повернутися до пошуку",
                            already_saved: "Вже збережено",
                            assistant_already_saved: "Асистент вже збережено!",
                            subscribe_success_title: "Асистент {{title}} успішно підписаний",
                            subscribe_success_message: "Ви успішно підписалися на асистента.",
                            subscribe_failed_title: "Помилка при підписці на {{title}}",
                            subscribe_failed_default: "Під час підписки на асистента сталася помилка. Будь ласка, спробуйте ще раз.",
                            times_subscribed: "разів підписано",
                            owned_assistant: "Власний Асистент",
                            subscribed_assistant: "Підписаний",
                            unsubscribe: "Скасувати підписку",
                            unsubscribe_confirm_title: "Скасувати підписку на «{{title}}»?",
                            unsubscribe_confirm_message:
                                "Ви можете зберегти чати з цим асистентом або видалити їх разом із підпискою. Видалені чати неможливо відновити.",
                            unsubscribe_and_delete_chats_action: "Скасувати підписку та видалити чати",
                            unsubscribe_success_title: "Підписку скасовано",
                            unsubscribe_success_message: 'Підписку на "{{title}}" було скасовано.',
                            unsubscribe_delete_chats_success_message: "Підписку на «{{title}}» скасовано, а її чати видалено.",
                            unsubscribe_failed_title: "Не вдалося скасувати підписку",
                            unsubscribe_failed_message: "Під час скасування підписки сталася помилка.",
                            unsubscribe_delete_chats_failed_title: "Не вдалося видалити чати",
                            unsubscribe_delete_chats_failed_message:
                                "Підписку скасовано. Чати й далі доступні на бічній панелі в розділі «Недавні чати», де їх можна видалити.",
                            unsubscribed_state_title: "Асистента не підписано",
                            unsubscribed_state_hint:
                                "Вашу історію чатів збережено, її можна переглядати. Оформіть підписку на асистента знову, щоб продовжити користуватися.",
                            revoked_state_title: "Більше немає доступу до цього асистента",
                            revoked_state_hint:
                                "Асистента ще існує, але ви більше не маєте до нього доступу. Вашу історію чатів збережено, її можна переглядати.",
                            orphaned_chats_heading: "Асистенти, які більше недоступні",
                            orphaned_deleted_title: "Видалений асистент",
                            orphaned_deleted_description: "Асистента більше не існує. Історію чатів збережено, її можна переглядати.",
                            orphaned_unsubscribed_description: "Підписку на асистента скасовано. Оформіть підписку знову, щоб продовжити роботу.",
                            orphaned_revoked_description: "У вас більше немає доступу до цього асистента. Вашу історію чатів збережено.",
                            revoked_badge: "Немає доступу",
                            leftover_chats_cleanup_confirm_title: "Видалити чати?",
                            leftover_chats_cleanup_confirm_message:
                                "Усі чати цього асистента, що залишилися, буде видалено назавжди. Цю дію неможливо скасувати.",
                            leftover_chats_cleanup_confirm_action: "Видалити чати",
                            assistant_delete_chats_choice_message:
                                "Ви можете зберегти чати з цим асистентом або видалити їх разом із ним. Цю дію неможливо скасувати.",
                            assistant_delete_confirm_title: "Видалити асистента «{{title}}»?",
                            delete_assistant_action: "Видалити асистента",
                            delete_assistant_and_chats_action: "Видалити асистента та чати",
                            delete_chats_action: "Видалити його чати",
                            more_options: "Додаткові параметри",
                            local_badge: "Локальний",
                            pending_review_badge: "Очікує перевірки",
                            inactive_badge: "Неактивний",
                            featured_badge: "Рекомендований",
                            local_state_title: "Цей локальний асистент застарів",
                            discovery_local_hint:
                                "Цей асистент збережено лише локально у вашому браузері, і він буде втрачений, якщо ви зміните пристрій. Збережіть його зараз, щоб він залишався доступним.",
                            local_chat_warning:
                                "Цей асистент збережено лише локально у вашому браузері, і він буде втрачений, якщо ви зміните пристрій. Збережіть його зараз, щоб він залишався доступним.",
                            local_state_publish_action: "Зберегти",
                            local_migration_confirm_title: "Зберегти асистента «{{title}}»?",
                            local_migration_confirm_message:
                                "Цей асистент наразі зберігається лише в цьому браузері. Під час збереження його буде приватно збережено у вашому обліковому записі, щоб він не загубився. Поділитися ним можна буде згодом у налаштуваннях.",
                            local_migration_confirm_action: "Зберегти",
                            local_migration_success_title: "Асистента збережено",
                            local_migration_success_message: 'Асистента "{{title}}" збережено.',
                            local_migration_failed_title: "Не вдалося зберегти асистента",
                            local_migration_failed_default: "Під час збереження асистента сталася помилка.",
                            deleted_badge: "Видалено",
                            deleted_state_title: "Цей асистент спільноти більше недоступний",
                            deleted_state_body:
                                "Оригінальний асистент більше недоступний і не підтримується. Ви більше не можете користуватися ним безпосередньо.",
                            deleted_state_body_continue:
                                "Якщо ви хочете й надалі користуватися цією конфігурацією, збережіть її як власного асистента. Попередні чати все ще можна переглядати лише для читання.",
                            discovery_deleted_hint:
                                "Цей асистент спільноти був видалений автором і більше недоступний. Ви й надалі можете переглядати попередню історію чату в режимі лише для читання.",
                            deleted_chat_warning: "Цей асистент було видалено. Історія чату доступна лише для читання.",
                            missing_state_title: "Цей асистент більше недоступний",
                            missing_chat_warning:
                                "Асистента було видалено. Вашу історію чатів збережено, її можна переглядати. Якщо він вам більше не потрібен, ви можете його видалити.",
                            deleted_state_history_action: "Історія чату",
                            deleted_state_no_history: "Для цього асистента немає локальної історії чату.",
                            legacy_state_title: "Застарілий Асистент Спільноти",
                            legacy_state_hint:
                                "Цей асистент спільноти більше не підтримується. Старі історії чатів все ще можна переглянути. Будь ласка, видаліть цього асистента, якщо він вам більше не потрібен."
                        },
                        toolsselector: {
                            title: "Доступні інструменти",
                            select_all: "Вибрати всі",
                            none: "Немає доступних інструментів.",
                            apply: "Застосувати",
                            cancel: "Скасувати"
                        },
                        globaltoasthandler: {
                            dismiss_aria_label: "Закрити тост"
                        },
                        llmSelector: {
                            title: "Вибір мовної моделі",
                            knowledge: "Рівень знань",
                            context: "Контекст",
                            context_description: "Скільки тексту модель може одночасно враховувати в чаті: повідомлення, відповіді та документи разом.",
                            cost: "Вартість",
                            locked_by_assistant: "Визначено цим асистентом",
                            rating: "{{value}} з {{max}}"
                        }
                    },
                    discovery: {
                        title: "Асистенти",
                        subtitle: "Знаходьте та керуйте асистентами для своїх повторюваних завдань.",
                        reset_mock_data: "Скинути тестові дані",
                        reset_mock_data_confirm_title: "Скинути тестові дані?",
                        reset_mock_data_confirm_message:
                            "Тестових асистентів і дані сценаріїв буде відновлено до початкового стану. Інші ваші локальні асистенти та чати збережуться."
                    },
                    ...tutorialsTranslations.UK
                }
            }
        }
    });

export default i18n;
