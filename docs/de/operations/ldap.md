---
title: LDAP
description: "LDAP anbinden und den Abteilungsbaum zur Eingrenzung des Freigabeumfangs von Assistenten nutzen."
---

# LDAP-Anbindung

Assistenten können für bestimmte Abteilungen veröffentlicht werden. MUCGPT liest den Abteilungsbaum der Organisation aus dem konfigurierten LDAP-Verzeichnis, sodass veröffentlichte Assistenten gemäß dieser Hierarchie eingegrenzt werden. Konfigurieren Sie LDAP in `assistant.config.yaml` im Abschnitt `ldap`:

```yaml
ldap:
    enabled: true
    host: "ldaps://ldap.example.org"
    port: 636
    use_ssl: true
    start_tls: false
    verify_ssl: true
    ca_cert_file: "/path/to/ca-bundle.pem"
    bind_dn: "cn=mucgpt,ou=service-accounts,dc=example,dc=org"
    # Provide bind_password via MUCGPT_ASSISTANT_LDAP__BIND_PASSWORD instead of storing it here.
    # bind_password: "<secret>"
    search_base: "dc=example,dc=org"
    search_filter: "(objectClass=organizationalUnit)"
    display_attribute: "ou"
    shortname_attribute: "departmentCode"
    parent_attribute: "parentDepartment" # optional
    additional_attributes: ["departmentName", "departmentCode"]
    required_attributes: ["departmentName", "departmentCode"]
    ignored_ou_prefixes: ["_"]
    ignored_ou_suffixes: ["-xxx"]
    ignored_ou_shortname_exceptions: ["DEPT-EXAMPLE"]
    page_size: 500
    connect_timeout: 5.0
    read_timeout: 10.0
```

Einzelne Felder können über Umgebungsvariablen mit dem Präfix `MUCGPT_ASSISTANT_LDAP__` überschrieben werden:

```bash
export MUCGPT_ASSISTANT_LDAP__ENABLED=true
export MUCGPT_ASSISTANT_LDAP__BIND_PASSWORD='<secret>'
export MUCGPT_ASSISTANT_LDAP__IGNORED_OU_SHORTNAME_EXCEPTIONS='["DEPT-EXAMPLE"]'
```

- `search_base` legt die Wurzel des Organisationsbaums fest.
- Schalten Sie `use_ssl` / `start_tls` / `verify_ssl` entsprechend den Sicherheitsanforderungen Ihres Verzeichnisses; setzen Sie `ca_cert_file`, wenn Ihr LDAP-Server eine eigene CA verwendet.
- `display_attribute` (Standard `ou`) steuert die Bezeichnung, die für jede Organisationseinheit angezeigt wird; `shortname_attribute` wählt deren stabilen Bezeichner; `parent_attribute` kann gesetzt werden, wenn Ihr LDAP-Schema eine Elternreferenz bereitstellt.
- `additional_attributes` ruft zusätzliche Attribute für die Anzeige ab; `required_attributes` werden beim Laden erzwungen. Passen Sie alle Attributnamen an Ihr LDAP-Schema an.
- `ignored_ou_prefixes` / `ignored_ou_suffixes` ermöglichen es, Platzhalter-OUs zu überspringen (standardmäßig alles, was mit `_` beginnt oder auf `-xxx` endet).
- `ignored_ou_shortname_exceptions` erlaubt bestimmten OUs, die Ignore-Regeln zu umgehen, wenn ihr konfiguriertes Kurzname-Attribut einem der gelisteten Werte entspricht (Groß-/Kleinschreibung wird nicht berücksichtigt).
- Typischer Anwendungsfall: eine fachlich relevante OU wie `_Hidden` behalten, indem ihr Kurzname (zum Beispiel `DEPT-EXAMPLE`) zu `ignored_ou_shortname_exceptions` hinzugefügt wird.
- Paginierung und Robustheit: `page_size` (Standard 500), `connect_timeout` (Standard 5 s) und `read_timeout` (Standard 10 s).

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
