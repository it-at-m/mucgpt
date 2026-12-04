---
title: SSO & Rollen
---

# SSO & Rollen

Das API-Gateway ist die erforderliche Sicherheitsgrenze: Es übernimmt die OpenID-Connect-Anmeldung und validiert die Signatur des Access-Tokens, bevor es Anfragen an die Dienste weiterleitet. Die MUCGPT-Dienste verifizieren die Signatur nicht selbst, sondern lesen Claims aus dem vom Gateway validierten Token und prüfen die konfigurierten Rollen; weitere konfigurierbare Claims liefern Benutzeridentität und organisatorische Zuordnung. Direkter Zugriff auf die Dienste unter Umgehung des Gateways ist daher nicht sicher und muss verhindert werden.

## Rollen und Berechtigungen

Rollen werden aus dem Access-Token gelesen (`resource_access.mucgpt.roles`, zusätzlich `ROLE_`-präfixierte Einträge in `authorities`):

| Einstellung                   | Wirkung                                                                                                                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sso.role`                    | Basis-Zugriffsrolle. Wer sie — oder die Admin-Rolle — besitzt, darf MUCGPT nutzen. Sind weder `role` noch `admin_role` konfiguriert, wird jedes gültige Token akzeptiert.                                                                                                                                           |
| `sso.admin_role`              | Separat konfigurierte Administratorrolle. Sie gewährt auch den normalen Zugriff und ist Voraussetzung für die Admin-Assistant-API (`/api/assistant/admin/*`) — einschließlich der Prüf-Warteschlange, wenn Hochrisiko-Versionen von Assistenten geprüft werden müssen (siehe [KI-Governance](../ai-governance.md)). |
| `sso.user_id_claim`           | Token-Claim mit der stabilen Benutzer-ID (Standard `user_id`).                                                                                                                                                                                                                                                      |
| `sso.organization_unit_claim` | Token-Claim mit der Organisationseinheit (Standard `organization_unit`); wird mit dem [LDAP-Abteilungsbaum](./ldap.md) kombiniert, um Veröffentlichung und Zugriff von Assistenten einzugrenzen.                                                                                                                    |

Konfigurieren Sie dieselben Werte im Core- und im Assistant-Service (`MUCGPT_CORE_SSO__…` / `MUCGPT_ASSISTANT_SSO__…`). Ein fehlendes oder ungültiges Token führt zu `401`; ein gültiges Token ohne konfigurierte Zugriffsrolle zu `403`.

Die SSO-Rolle wird in der `config.yaml` jedes Dienstes im Abschnitt `sso` konfiguriert:

```yaml
sso:
    role: "mucgpt-user"
    admin_role: "mucgpt-admin"
    user_id_claim: "user_id"
    organization_unit_claim: "organization_unit"
```

Oder über eine Umgebungsvariable:

```bash
# Core service
MUCGPT_CORE_SSO__ROLE=mucgpt-user
# Assistant service
MUCGPT_ASSISTANT_SSO__ROLE=mucgpt-user
```

Das API-Gateway übernimmt die OpenID-Connect-Anmeldung, die Token-Ausstellung und -Validierung; die Dienste erhalten ein validiertes Access-Token.

Der lokale Compose-Stack initialisiert sein Keycloak-Realm mit dem [Keycloak Migration Framework](https://mayope.github.io/keycloakmigration/).

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
