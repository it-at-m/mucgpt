---
title: Branding & links
---

# Branding & links

These settings adapt the interface to your organization: the environment label, the logo, support links, user avatars and release notes. All of them live in the core service's `core.config.yaml` and are exposed to the frontend through `GET /config`.

Every value is optional; unset values leave the corresponding element hidden (or the built-in default in place).

## Branding

```yaml
env_name: "MUCGPT" # default; shown as the environment/app label
alternative_logo: false # default; use the alternative logo asset shipped with the frontend
```

- `env_name`: label in the application title and its accessible name. Use it to distinguish environments (for example `MUCGPT Test`) when several deployments share an intranet.
- `alternative_logo`: switches the header logo to the alternative asset bundled with the frontend.

## Links and support

```yaml
footer_link_url: "https://intranet.example.org"
footer_label: "Example Organization" # fallback label: "DAICE"
faq_url: "https://intranet.example.org/help"
incident_report_url: "https://intranet.example.org/incidents"
feature_request_url: "https://intranet.example.org/feedback"
contact_mail_url: "mailto:support@example.org"
information_security_policy_url: "https://intranet.example.org/security-policy"
service_desk_url: "https://intranet.example.org/service-desk"
terms_of_use_owner: "Compliance department"
terms_of_use_contact_mail_url: "mailto:terms@example.org"
```

| Setting                           | Where it appears                                                              |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `footer_link_url`                 | Link in the footer of the home page                                           |
| `footer_label`                    | Label for that footer link                                                    |
| `faq_url`                         | FAQ/help entry in the app menu and the terms-of-use dialog                    |
| `incident_report_url`             | Incident-reporting entry in the app menu                                      |
| `feature_request_url`             | Feature-request entry in the app menu                                         |
| `contact_mail_url`                | Contact link in the terms-of-use dialog and tutorials                         |
| `information_security_policy_url` | Information security policy in the terms-of-use dialog; plain text when unset |
| `service_desk_url`                | Service desk in the terms-of-use dialog; plain text when unset                |
| `terms_of_use_owner`              | Department responsible for the terms of use; the note is hidden when unset    |
| `terms_of_use_contact_mail_url`   | Contact link of that department                                               |

## User identity

```yaml
ad2image_url: "https://ad2image.example.org"
owner_profile_url_template: "https://intranet.example.org/person/{uid}"
```

- `ad2image_url`: base URL of an AD2Image service. The app requests `<base>/avatar?uid=<user id>` for user avatars; leave empty to show initials instead.
- `owner_profile_url_template`: profile link for assistant owners. `{uid}` is replaced with the URL-encoded user id; without a placeholder the user id is appended to the value (trailing slash normalized). Owners without a link stay plain text.

## Access and release metadata

```yaml
unauthorized_user_redirect_url: "https://intranet.example.org/no-access"
release_notes:
    - version: "1.22.0"
      content: "New canvas export options."
```

- `unauthorized_user_redirect_url`: where users without the required SSO role are sent. Leave empty to return the default unauthorized response (see [SSO & roles](./sso.md)).
- `release_notes`: entries shown on the version page in the configured order, with the first one expanded. `version` and `content` are both required; `content` may contain Markdown.

All of these can be overridden with environment variables, for example `MUCGPT_CORE_ENV_NAME` or `MUCGPT_CORE_FAQ_URL` (see [Configuration basics](./configuration.md)).
