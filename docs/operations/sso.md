---
title: SSO & roles
---

# SSO & roles

Authentication is performed in front of the services through an OpenID Connect-compatible API gateway. MUCGPT validates the access token itself: it accepts users who hold one of the configured roles and uses configurable claims for the user identity and organizational scoping.

## Roles and permissions

Roles are read from the access token (`resource_access.mucgpt.roles`, plus `ROLE_`-prefixed entries in `authorities`):

| Setting                       | What it does                                                                                                                                                                                                                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sso.role`                    | Base access role. Users holding it — or the admin role — may use MUCGPT. If neither `role` nor `admin_role` is configured, any valid token is accepted.                                                                                                                       |
| `sso.admin_role`              | Separately configured administrator role. It grants normal access too, and it is required for the admin assistant API (`/api/assistant/admin/*`) — including the legal review queue when high-risk assistant versions need review (see [AI governance](../ai-governance.md)). |
| `sso.user_id_claim`           | Token claim carrying the stable user id (default `user_id`).                                                                                                                                                                                                                  |
| `sso.organization_unit_claim` | Token claim carrying the organization unit (default `organization_unit`); combined with the [LDAP department tree](./ldap.md) to scope assistant publishing and access.                                                                                                       |

Configure the same values in the core and assistant service (`MUCGPT_CORE_SSO__…` / `MUCGPT_ASSISTANT_SSO__…`). A missing or invalid token returns `401`; a valid token without any configured access role returns `403`.

The SSO role is configured in each service's `config.yaml` under the `sso` section:

```yaml
sso:
    role: "mucgpt-user"
    admin_role: "mucgpt-admin"
    user_id_claim: "user_id"
    organization_unit_claim: "organization_unit"
```

Or via environment variable:

```bash
# Core service
MUCGPT_CORE_SSO__ROLE=mucgpt-user
# Assistant service
MUCGPT_ASSISTANT_SSO__ROLE=mucgpt-user
```

The API gateway handles OpenID Connect login, token issuance and validation; the services receive a validated access token.

The local Compose stack seeds its Keycloak realm with the [Keycloak Migration Framework](https://mayope.github.io/keycloakmigration/).

See also: [Settings overview](./feature-overview.md) lists every operator setting and the page that documents it.
