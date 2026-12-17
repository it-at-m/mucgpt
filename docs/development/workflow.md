---
title: Development guide
---

# Development guide

## Run

```shell
# Start frontend with API mocking
# inside /mucgpt-frontend
npm run dev
# Start frontend using container stack for API
# inside /mucgpt-frontend
npm run dev-no-mock
# Start stack with local running services
# inside /stack
podman compose -f docker-compose.yml -f docker-compose.dev.yml up
```

## Working with UV

### Synchronize / Update Packages

In existing projects, the collected dependencies can be synchronized or updated with a single command.

```bash
# Synchronize packages
uv sync --all-extras

# Update packages
uv lock -U
```

Install pre-commit hooks

```bash
 uv run pre-commit install
```

### Add Packages

Packages can be added using the following command

````bash
# Add  package
uv add pydantic

### Remove Packages

Packages can also be removed.

```bash
# Remove package
uv remove pydantic
````

## Running tests

```bash
uv run pytest
```

PDF rendering uses WeasyPrint and requires its native libraries (including
Pango and GObject) on the host. The core-service container image installs them;
for local development, follow the [WeasyPrint installation guide](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html#installation).
Tests that render PDFs skip when those libraries are unavailable; dispatch tests
do not require them. Local PDF exports still need the native libraries.

### Real PostgreSQL in tests via Testcontainers

The core-service opt-in lifecycle tests (`tests/integration/test_*_postgres.py`) and
the assistant-service database tests (`tests/database/`, parameterized `postgres` runs)
can use [Testcontainers](https://testcontainers.com) with a throwaway `postgres:17.4`
container. Their behavior differs:

- Core: when `MUCGPT_LIFECYCLE_POSTGRES_HOST` is set (as in CI), tests use that
  server and do so even when `MUCGPT_TEST_POSTGRES=off`. Otherwise,
  `MUCGPT_TEST_POSTGRES=off` prevents container startup and the affected tests skip.
- Assistant: the database fixture ignores `MUCGPT_LIFECYCLE_POSTGRES_HOST`; it
  starts a container when available, or omits PostgreSQL parameterized runs when
  container tests are disabled or no runtime is detected. Assistant tests may not
  use the configured lifecycle PostgreSQL server.
- otherwise: a container starts automatically when a container runtime is reachable.
  Docker is tried first, then the Podman API socket (rootless before rootful) —
  Podman is the preferred local runtime; the socket service must be enabled
  (`systemctl --user enable --now podman.socket`). On Windows, the running
  Podman machine is managed through the `podman` CLI instead, avoiding the
  unreliable Docker SDK named-pipe transport.
- `MUCGPT_TEST_CONTAINER_RUNTIME=docker|podman` forces one runtime.
- No container runtime reachable: the affected tests skip gracefully; nothing fails.

#### Windows and Podman

On Windows, start a Podman machine before running the core lifecycle tests:

```powershell
podman machine start
podman machine list
```

The test harness starts and removes a disposable PostgreSQL container through
the Podman CLI automatically; no lifecycle database environment variables are
required. You can force the Podman path when troubleshooting:

```powershell
$env:MUCGPT_TEST_CONTAINER_RUNTIME = "podman"
uv run pytest tests/integration/test_document_catalog_postgres.py
```

Windows uses a selector event loop because `psycopg`'s asynchronous driver does
not work with the default Proactor event loop. Ryuk is disabled for Podman named
pipes; the pytest process owns the container and explicitly stops it during
normal teardown, `atexit`, Ctrl+C, and termination handling. If a run is killed
before cleanup can execute, inspect only Testcontainers-labeled containers
before removing them—do not remove unrelated Compose containers.

For CI or an externally managed PostgreSQL instance, set
`MUCGPT_LIFECYCLE_POSTGRES_HOST`, `MUCGPT_LIFECYCLE_POSTGRES_PORT`,
`MUCGPT_LIFECYCLE_POSTGRES_USER`, and `MUCGPT_LIFECYCLE_POSTGRES_PASSWORD`.
When the host is set, no Testcontainers container is started.

Core PostgreSQL lifecycle tests share the isolated database context in
`mucgpt-core-service/tests/postgres.py`; new lifecycle tests should reuse it
instead of creating their own containers, databases, or migration setup.

Coverage gates are enforced on full-suite runs (`--cov-fail-under` in each
service's `pyproject.toml` addopts and `thresholds` in the frontend's
`vitest.config.ts`; partial runs like `pytest tests/unit` skip the gate). If you
add code, raise the floor instead of lowering it.

```bash
# Frontend (inside mucgpt-frontend/) — runs tests with coverage and thresholds
npm run test
```

### End-to-end tests (Playwright)

The `e2e/` directory at the repository root holds a Playwright suite that runs
against the local Compose stack with a mocked LLM provider (`fake-llm`), so no
real model endpoint is needed. It does not start the stack itself — bring-up
command, prerequisites, and the login browser-state mechanism are described in
the [E2E testing guide](e2e-testing.md).

## Maintaining diagrams

`docs/architecture.excalidraw` is the canonical product architecture overview.
The English and German roadmaps are `docs/roadmap.en.excalidraw` and
`docs/roadmap.de.excalidraw`; update the corresponding text on both roadmap
pages as well. `docs/architecture/01-overview.excalidraw` is a historical
reference, not a second current overview. Open sources in Excalidraw or a
compatible editor, then regenerate the committed PNGs:

```bash
cd docs
npm ci
npx playwright install chromium
npm run export:diagrams
npm run check:diagrams
```

The renderer uses the pinned Excalidraw package and local headless Chromium;
diagrams are not uploaded, and browser network requests outside localhost are
blocked. Chromium's installation is a one-time download; on networks with a
custom certificate authority, configure Node's trusted CA before installing it.
Both light and dark images are produced from each current source. Inspect them
after editing, especially if using nonstandard fonts or embedded images.

For another scene, export one PNG without changing the managed manifest:

```bash
node scripts/export-diagrams.mjs development/architecture/02-agui-streaming.excalidraw output.png
node scripts/export-diagrams.mjs development/architecture/02-agui-streaming.excalidraw output-dark.png --dark
```

Embedded images must be stored in the scene's `files` section. An optional
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` environment variable selects an already
installed Chromium-compatible browser. `check:diagrams` compares the source and
PNG hashes with `diagram-exports.json` without starting a browser; commit the
manifest with the sources and generated images. CI checks those hashes, not
pixel-for-pixel rendering across operating systems.

## Analyze a Langfuse trace

The core service includes the diagnostic script `app/scripts/analyze_langfuse_trace.py`
for investigating a single trace. Operators find the full reference in the
[Langfuse trace analysis guide](../operations/scripts/agent-ops/langfuse-trace.md);
what tracing records and how to enable it is covered in
[Tracing & observability](../operations/observability.md).

## Linting

```bash
uv run ruff check
# and fixing
uv run ruff check --fix
```

## Type checking

Each Python service is type-checked with [ty](https://docs.astral.sh/ty/) (dev dependency, pinned in the service's `pyproject.toml`). CI and pre-commit run `uv run ty check` as separate required checks per service. The checks cover application, test, and migration code. Keep the checked code clean — if a library stub is looser than runtime reality, prefer narrowing or a `cast` and use a targeted `# ty: ignore[<rule>]` comment (with a short explanation) only as a last resort.

```bash
uv run ty check
```

## Build new images

First create a tag (decide which one is needed)

```bash
 git tag mucgpt-frontend-<version>
 git tag mucgpt-core-<version>
 git tag mucgpt-core-migrations-<version>
 git tag mucgpt-assistant-<version>
 git tag mucgpt-assistant-migrations-<version>
```

Then push to origin, one of the release workflows is then triggered

```bash
 git push origin mucgpt-frontend-<version>
 git push origin mucgpt-core-<version>
 git push origin mucgpt-core-migrations-<version>
 git push origin mucgpt-assistant-<version>
 git push origin mucgpt-assistant-migrations-<version>
```

You can find the available versions under:

- Frontend: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-frontend>
- Core: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core>
- Core migrations: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core-migrations>
- Assistant: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant>
- Migrations: <https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant-migrations>

Every release image is also mirrored to the openCode container registry (GitLab registry of gitlab.opencode.de):

- Frontend: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-frontend`
- Core: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-core`
- Core migrations: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-core-migrations`
- Assistant: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-assistant`
- Migrations: `registry.opencode.de/landeshauptstadt-muenchen/mucgpt/mucgpt-assistant-migrations`

Both registries carry the same tags (`<version>` and `latest`) and the same runnable platform images. The openCode mirror omits GHCR-only BuildKit attestations because its registry does not accept them. If the openCode push fails, the GitHub release still succeeds (the mirror step tolerates errors); re-running the release workflow for the same tag retries the mirror.

## Third-party licenses

Policy lives in the root `pyproject.toml` under `[tool.licensecheck]`: a minimal
`allowed` list, accepted `warn` licenses and per-package `exceptions`
(`license`, `version`, `reason`). New licenses must be reviewed before being added.

`.github/workflows/license-check.yaml` runs the check on every pull request:
shipped dependencies fail on unapproved/unknown licenses, dev-only dependencies
only warn.

```bash
# Check all targets (or --targets mucgpt-core-service)
uv run python scripts/licenses/check_licenses.py

# Generate the third-party notices (THIRD_PARTY_LICENSES/ per target)
uv run python scripts/licenses/collect_licenses.py
```

Python service images generate the same `THIRD_PARTY_LICENSES/` layout at build
time using `scripts/licenses/image_notices.py` (core, assistant and both
migration images), which is shared with the collector. Image builds use the
repository root as their context so the license tooling is available to the
classic Podman builder. A direct build can be run with
`podman build -f mucgpt-core-service/Dockerfile .`.
The frontend image generates the notices of its bundled (production) npm
dependencies in the builder stage and ships them under
`/usr/share/licenses/mucgpt-frontend/THIRD_PARTY_LICENSES/` (not web-served).
Vendored frontend components under `public/vendor/*/` are inventoried by
convention: each directory carries a license file and a `SOURCE.txt` with
`Version` / `Source` / `License` metadata lines.

## MCP credential handling security note

MCP source credentials and auth overrides are modeled as secret types in configuration to
reduce accidental plaintext exposure in config representation and normal app logging.

However, for outbound MCP calls the credentials are materialized into HTTP headers at
runtime. This means the implementation does **not** guarantee secrecy against host/runtime
inspection (e.g., process memory inspection, crash dumps, verbose HTTP client logging,
reverse-proxy/request logging, or packet capture at TLS termination boundaries).

Treat this mechanism as **log/config leak reduction**, not full runtime confidentiality.
For production, keep HTTP client logs non-verbose, avoid logging request objects, and
restrict access to host-level observability and diagnostics.
