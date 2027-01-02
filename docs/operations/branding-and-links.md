---
title: Branding & links
---

# Branding & links

These settings adapt the interface to your organization: the environment label, the logo, support links, announcements, user avatars and release notes. All of them live in the core service's `core.config.yaml` and are exposed to the frontend through `GET /config`, announcements through `GET /announcements`.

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
```

| Setting               | Where it appears                                           |
| --------------------- | ---------------------------------------------------------- |
| `footer_link_url`     | Link in the footer of the home page                        |
| `footer_label`        | Label for that footer link                                 |
| `faq_url`             | FAQ/help entry in the app menu and the terms-of-use dialog |
| `incident_report_url` | Incident-reporting entry in the app menu                   |
| `feature_request_url` | Feature-request entry in the app menu                      |
| `contact_mail_url`    | Contact link in the terms-of-use dialog and tutorials      |

## Announcements

Inform all users inside the app. An info and a warning can be active at the same time:

| Kind      | Use it for                     | Where it appears                                          |
| --------- | ------------------------------ | --------------------------------------------------------- |
| `info`    | News such as a new model       | Above the greeting of a new chat, hidden in running chats |
| `warning` | Maintenance, outages, problems | As a bar above every page, including running chats        |

```yaml
announcements:
    info:
        message: "**GPT-5.6 Terra is available.** [Learn more](#/version)"
        ends_at: "2027-01-25T18:00:00+01:00"
    warning:
        message: "**Maintenance on Friday:** MUCGPT is unavailable from 6 to 8 pm."
        closable: true
        starts_at: "2027-01-11T08:00:00+01:00"
        ends_at: "2027-01-15T20:00:00+01:00"
```

- `message`: supports Markdown **bold**, _italic_ and links. Other formatting is removed and images are not shown. Links starting with `#/` open a page of the app. The text is shown as written in every interface language. Messages longer than three lines are shortened and can be expanded. Leave it empty to show nothing.
- `starts_at`, `ends_at`: optional time window with timezone offset. Within it, announcements appear and disappear without a restart.
- `closable` (warning only, default `true`): set it to `false` to keep the bar visible, for example during an outage.

### Writing good announcements

- **Keep it short:** one or two sentences, about 80 to 150 characters. Phones shorten messages after roughly 100 characters.
- **Start with the key point in bold**, for example `**Maintenance on Friday:**`.
- **Give links a label:** write `[Learn more](https://example.org/news)`. A plain URL is not clickable.
- **Put details behind the link** instead of into the message.

### Display and updates

A dismissed announcement stays hidden in that browser until its `message` or `starts_at` changes. Open tabs refresh every five minutes and when users return to them. Changing the configuration itself requires a restart of the core service. Announcements come from the core service, so a warning about a full outage must be active before the outage starts.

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
