---
title: SSO
---

# SSO-Integration

Die Authentifizierung erfolgt vor den Diensten über ein OpenID-Connect-kompatibles API-Gateway. MUCGPT akzeptiert nur Access-Tokens, die eine konfigurierte Autorisierungsrolle enthalten, und verwendet einen konfigurierbaren Organisations-Claim für Autorisierungsprüfungen.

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

- Konfigurieren Sie eine Rolle, die Ihr Identity Provider ausgibt, zum Beispiel `mucgpt-user`.
- Das API-Gateway übernimmt die OpenID-Connect-Anmeldung, die Token-Ausstellung und -Validierung; die Dienste erhalten ein validiertes Access-Token.
- Das Access-Token enthält einen konfigurierten User-ID-Claim und einen konfigurierbaren Organisations-Claim. Letzterer wird mit dem LDAP-Organisationsbaum kombiniert, um die Veröffentlichung von Assistenten und den Zugriff darauf einzugrenzen.

Der lokale Compose-Stack initialisiert sein Keycloak-Realm mit dem [Keycloak Migration Framework](https://mayope.github.io/keycloakmigration/).
