---
title: SSO & roles
description: "Connect an OpenID Connect identity provider and define MUCGPT roles and admin access."
---

# SSO & roles

The OpenID Connect-compatible API gateway is the required security boundary: it validates access-token signatures before forwarding requests to the services. The services do not validate token signatures themselves; they parse claims from the gateway-validated token, apply their configured role checks, and use configurable claims for user identity and organizational scoping. Do not expose the services in a way that bypasses the gateway.

## Roles and permissions

Roles are read from the access token (`resource_access.mucgpt.roles` and all entries in `authorities`; `ROLE_` is stripped from prefixed entries, while all other entries are retained unchanged):

| Setting                       | What it does                                                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sso.role`                    | Base access role. Users holding it — or the admin role — may use MUCGPT. If neither `role` nor `admin_role` is configured, any valid token is accepted.                                                     |
| `sso.admin_role`              | Separately configured administrator role. It grants normal access too, and it is required for admin endpoints (`/api/admin/*`), including the legal review queue (see [AI governance](./ai-governance.md)). |
| `sso.user_id_claim`           | Token claim carrying the stable user id (default `user_id`).                                                                                                                                                |
| `sso.organization_unit_claim` | Token claim carrying the organization unit (default `organization_unit`); combined with the [LDAP department tree](./ldap.md) to scope assistant publishing and access.                                     |

The API path prefixes differ: regular assistant endpoints use `/api/assistant/...`, while admin endpoints use `/api/admin/...`. In the provided Compose gateway, both route to the assistant service and the paths are not rewritten.

Configure the same values in the core and assistant service (`MUCGPT_CORE_SSO__…` / `MUCGPT_ASSISTANT_SSO__…`). The gateway rejects missing or invalid tokens with `401`; a valid token without any configured access role is rejected by the service with `403`.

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

The API gateway handles OpenID Connect login, token issuance, and signature validation. Services trust the gateway-validated access token and parse its claims; they do not perform token signature validation themselves.

The local Compose stack seeds its Keycloak realm with the [Keycloak Migration Framework](https://mayope.github.io/keycloakmigration/).

See also: [Settings overview](./feature-overview.md) lists every operator setting and the page that documents it.
