"""Container-runtime detection and lifecycle for testcontainers-based tests.

Prefers the already-configured Docker endpoint; otherwise falls back to the
Podman API socket, because Podman is the preferred local container runtime
(see stack/README.md). testcontainers talks to the Docker-compatible Podman
API via docker-py (DOCKER_HOST); Ryuk additionally needs the socket mounted
at the same path (TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE).

Knobs:
- MUCGPT_TEST_CONTAINER_RUNTIME=auto|docker|podman (default auto)
- MUCGPT_TEST_POSTGRES=off disables container-based tests entirely.
"""

import os
from collections.abc import Callable
from pathlib import Path
from typing import Protocol, Self
from urllib.parse import quote_plus

POSTGRES_IMAGE = "postgres:17.4"


class ExecResult(Protocol):
    """Minimal contract of a command executed inside a container."""

    exit_code: int | None
    output: bytes


class StartableContainer(Protocol):
    """Minimal testcontainers contract used by the runtime helper and its tests."""

    def start(self) -> Self: ...

    def stop(self) -> None: ...

    def exec(self, command: str | list[str]) -> ExecResult: ...

    def get_container_host_ip(self) -> str: ...

    def get_exposed_port(self, port: int) -> int: ...


def _podman_socket_candidates() -> list[Path]:
    """Sockets where a rootless/rootful Podman API service may listen."""
    candidates: list[Path] = []
    if xdg_runtime_dir := os.environ.get("XDG_RUNTIME_DIR"):
        candidates.append(Path(xdg_runtime_dir) / "podman" / "podman.sock")
    getuid = getattr(os, "getuid", None)
    if getuid is not None:
        candidates.append(Path(f"/run/user/{getuid()}/podman/podman.sock"))
    candidates.append(Path("/run/podman/podman.sock"))
    return candidates


def configure_podman_runtime(socket: Path) -> None:
    os.environ["DOCKER_HOST"] = f"unix://{socket}"
    os.environ.setdefault("TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE", str(socket))


def _disabled(name: str) -> bool:
    return os.getenv(name, "auto").strip().lower() in {"off", "false", "0", "no"}


def postgres_container_requested() -> bool:
    """Cheap import-time probe: should Postgres-based tests be collected?"""
    if _disabled("MUCGPT_TEST_POSTGRES"):
        return False
    if _disabled("MUCGPT_TEST_CONTAINER_RUNTIME"):
        return False
    requested = os.getenv("MUCGPT_TEST_CONTAINER_RUNTIME", "auto").strip().lower()
    user_managed = (
        bool(os.getenv("DOCKER_HOST")) or Path("/var/run/docker.sock").exists()
    )
    if requested == "docker":
        return user_managed
    if requested == "podman":
        return any(socket.exists() for socket in _podman_socket_candidates())
    return user_managed or any(
        socket.exists() for socket in _podman_socket_candidates()
    )


def start_postgres_container():
    """Start a throwaway PostgreSQL server, trying Docker and then Podman.

    Returns the started container, or None when no container runtime is
    reachable. Raises on import errors (dependency missing).
    """
    from testcontainers.postgres import PostgresContainer

    username = os.environ.get("MUCGPT_TEST_POSTGRES_USER", "admin")
    password = os.environ.get("MUCGPT_TEST_POSTGRES_PASSWORD", "admin")
    return start_container(
        lambda: PostgresContainer(POSTGRES_IMAGE, username=username, password=password)
    )


def start_container[TContainer: StartableContainer](
    factory: Callable[[], TContainer],
) -> TContainer | None:
    """Start a container via `factory()`, trying Docker and then Podman.

    Returns the started container, or None when no container runtime is
    reachable.
    """
    requested = os.getenv("MUCGPT_TEST_CONTAINER_RUNTIME", "auto").strip().lower()
    user_managed = (
        bool(os.getenv("DOCKER_HOST")) or Path("/var/run/docker.sock").exists()
    )

    if user_managed and requested in {"auto", "docker"}:
        container = _try_start(factory)
        if container is not None or requested == "docker":
            return container
    if requested not in {"auto", "podman"}:
        return None
    for socket in _podman_socket_candidates():
        if not socket.exists():
            continue
        configure_podman_runtime(socket)
        container = _try_start(factory)
        if container is not None:
            return container
    return None


def _try_start[TContainer: StartableContainer](
    factory: Callable[[], TContainer],
) -> TContainer | None:
    container = None
    try:
        container = factory()
        container.start()
    except Exception:  # noqa: BLE001 — any runtime failure means "try next"
        if container is not None:
            container.stop()
        return None
    return container


def postgres_engine_url(container) -> str:
    """SQLAlchemy asyncpg URL for a running PostgresContainer."""
    username = quote_plus(os.environ.get("MUCGPT_TEST_POSTGRES_USER", "admin"))
    password = quote_plus(os.environ.get("MUCGPT_TEST_POSTGRES_PASSWORD", "admin"))
    return (
        "postgresql+asyncpg://"
        f"{username}:{password}"
        f"@{container.get_container_host_ip()}:{int(container.get_exposed_port(5432))}/postgres"
    )
