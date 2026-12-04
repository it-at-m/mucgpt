import asyncio
import atexit
import os
import signal
import sys
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import pytest
from docker.errors import NotFound
from tests import container_runtime, postgres

from config.langfuse_provider import LangfuseProvider

_POSTGRES_CONTAINER = None
_CONTAINER_SIGNAL_HANDLERS: dict[signal.Signals, object] = {}
_POSTGRES_NODEIDS: set[str] = set()
_SKIPPED_POSTGRES_NODEIDS: set[str] = set()


def _stop_postgres_container() -> None:
    """Stop the process-scoped testcontainer during every normal teardown path."""
    global _POSTGRES_CONTAINER
    if _POSTGRES_CONTAINER is not None:
        try:
            _POSTGRES_CONTAINER.stop()
        except NotFound:
            # The container may already have been removed by Podman after a
            _POSTGRES_CONTAINER = None
        else:
            _POSTGRES_CONTAINER = None


def _handle_container_shutdown(signum: int, frame) -> None:
    """Clean up before pytest is interrupted by Ctrl+C or termination."""
    _stop_postgres_container()
    previous = _CONTAINER_SIGNAL_HANDLERS.get(signal.Signals(signum))
    if callable(previous):
        previous(signum, frame)
    else:
        raise KeyboardInterrupt


def _register_container_cleanup(container) -> None:
    """Own the container lifecycle: pytest teardown, atexit, Ctrl+C and SIGTERM."""
    global _POSTGRES_CONTAINER
    _POSTGRES_CONTAINER = container
    atexit.register(_stop_postgres_container)
    for signum in (signal.SIGINT, signal.SIGTERM):
        _CONTAINER_SIGNAL_HANDLERS[signum] = signal.getsignal(signum)
        signal.signal(signum, _handle_container_shutdown)


def _start_lifecycle_server() -> bool:
    """Start a throwaway PostgreSQL server and export its lifecycle settings.

    Returns False when no container runtime is reachable or the testcontainers
    dependency is missing, so the caller can decide between skipping and
    failing.
    """
    try:
        from testcontainers.core.container import (  # noqa: F401 — availability check
            DockerContainer,
        )
    except ModuleNotFoundError:
        return False
    container = container_runtime.start_postgres_container()
    if container is None:
        return False
    _register_container_cleanup(container)
    os.environ["MUCGPT_LIFECYCLE_POSTGRES_HOST"] = str(
        container.get_container_host_ip()
    )
    os.environ["MUCGPT_LIFECYCLE_POSTGRES_PORT"] = str(
        int(container.get_exposed_port(5432))
    )
    os.environ["MUCGPT_LIFECYCLE_POSTGRES_USER"] = "admin"
    os.environ["MUCGPT_LIFECYCLE_POSTGRES_PASSWORD"] = "admin"
    return True


def _skip_postgres_items(items, reason: str) -> None:
    """Mark every real-PostgreSQL test as skipped with one shared reason."""
    skip = pytest.mark.skip(reason=reason)
    for item in items:
        item.add_marker(skip)


def _suppress_coverage_gate_for_partial_runs(config: pytest.Config) -> None:
    """Coverage gates only make sense for full-suite runs.

    A partial run (e.g. `uv run pytest tests/unit`) collects a subset and would
    always report less coverage, so the `--cov-fail-under` gate from addopts is
    disabled for it. An explicit `--cov-fail-under` on the command line is kept,
    and so is the gate in `--cov-append` mode, where the report covers all
    previously collected runs (used by CI to split the real PostgreSQL tests
    into their own step).

    Note: pytest-cov reads the value from `config.known_args_namespace`
    (snapshot taken before conftests load), not from `config.option`, so both
    namespaces are adjusted.
    """
    if config.option.cov_fail_under is None:
        return
    if any(
        str(arg).startswith("--cov-fail-under") for arg in config.invocation_params.args
    ):
        return  # explicitly requested on the command line — respect it
    if getattr(config.option, "cov_append", False):
        return  # combined coverage of several runs — keep the gate
    args = [str(arg) for arg in config.args]
    testpaths = [str(path) for path in config.getini("testpaths")]
    has_test_selection = bool(config.option.keyword or config.option.markexpr)
    full_suite_paths = {Path.cwd().resolve()}
    full_suite_paths.update(Path(path).resolve() for path in testpaths)
    selects_full_suite = bool(args) and all(
        Path(path).resolve() in full_suite_paths for path in args
    )
    if not has_test_selection and (not args or selects_full_suite):
        return  # full run — keep the gate
    config.option.cov_fail_under = 0
    known_args = getattr(config, "known_args_namespace", None)
    if known_args is not None and getattr(known_args, "cov_fail_under", None):
        known_args.cov_fail_under = 0


def pytest_configure(config: pytest.Config) -> None:
    """Prepare the test process for real PostgreSQL lifecycle coverage.

    Container startup happens later, in ``pytest_collection_modifyitems``,
    because only the collected items know whether real PostgreSQL is required
    (``pytest.mark.postgres``). This hook only prepares the coverage gate and
    the Windows event loop policy.
    """
    _suppress_coverage_gate_for_partial_runs(config)
    if sys.platform == "win32":
        # psycopg's async driver does not support Windows' default
        # ProactorEventLoop.  Set the selector policy before unittest's
        # IsolatedAsyncioTestCase creates its per-test loops.
        getattr(asyncio, "set_event_loop_policy")(
            asyncio.WindowsSelectorEventLoopPolicy()
        )


def pytest_collection_modifyitems(config: pytest.Config, items) -> None:
    """Provide a real PostgreSQL server to everything marked ``postgres``.

    Behavior (``MUCGPT_TEST_POSTGRES``):
    - ``off``: never start a container; the marked tests skip.
    - ``on``: a server is mandatory. Use ``MUCGPT_LIFECYCLE_POSTGRES_*`` when
      provided (CI services), otherwise start a container; when neither works,
      fail the run instead of silently skipping.
    - ``auto`` (default): use the configured server, otherwise start a
      container if a runtime is reachable, otherwise skip gracefully.

    ``MUCGPT_LIFECYCLE_POSTGRES_HOST`` always wins, even over ``off``: a
    configured test server is used and no container is started.
    """
    selected = [item for item in items if item.get_closest_marker("postgres")]
    if not selected:
        return
    _POSTGRES_NODEIDS.update(item.nodeid for item in selected)
    if postgres.lifecycle_server_configured():
        return
    mode = postgres.postgres_mode()
    if mode == "off":
        _skip_postgres_items(
            selected, "real PostgreSQL disabled via MUCGPT_TEST_POSTGRES=off"
        )
        return
    if _start_lifecycle_server():
        return
    if mode == "on":
        pytest.exit(
            "MUCGPT_TEST_POSTGRES=on requires a real PostgreSQL server: set "
            "MUCGPT_LIFECYCLE_POSTGRES_HOST (and port/user/password) or provide a "
            "reachable container runtime",
            returncode=pytest.ExitCode.TESTS_FAILED,
        )
    print(
        "pytest: could not start PostgreSQL testcontainer "
        "(no container runtime reachable?); real PostgreSQL tests will skip"
    )
    _skip_postgres_items(
        selected,
        "no real PostgreSQL server available (MUCGPT_TEST_POSTGRES=auto)",
    )


def pytest_runtest_logreport(report: pytest.TestReport) -> None:
    """Remember skipped real-PostgreSQL tests so required runs cannot skip."""
    if not report.skipped:
        return
    if report.nodeid in _POSTGRES_NODEIDS:
        _SKIPPED_POSTGRES_NODEIDS.add(report.nodeid)


def pytest_sessionfinish(session: pytest.Session, exitstatus: int) -> None:
    """Fail the run when expensive real-PostgreSQL coverage was skipped.

    CI sets ``MUCGPT_TEST_POSTGRES=on``; if any ``postgres``-marked test still
    reports skipped, the suite did not actually verify PostgreSQL behaviour.
    """
    if not _SKIPPED_POSTGRES_NODEIDS or postgres.postgres_mode() != "on":
        return
    print(
        "pytest: MUCGPT_TEST_POSTGRES=on but these real PostgreSQL tests were skipped:"
    )
    for nodeid in sorted(_SKIPPED_POSTGRES_NODEIDS):
        print(f"  {nodeid}")
    session.exitstatus = pytest.ExitCode.TESTS_FAILED


def pytest_unconfigure(config: pytest.Config) -> None:
    _stop_postgres_container()


@pytest.fixture(autouse=True)
def disable_langfuse(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep test runs independent from Langfuse credentials and services."""

    monkeypatch.setattr(LangfuseProvider, "_langfuse_callback", None)
    monkeypatch.setattr(LangfuseProvider, "init", staticmethod(lambda **_kwargs: None))
    monkeypatch.setattr(
        LangfuseProvider, "get_callback_handler", staticmethod(lambda: None)
    )


class FakeLock:
    def __init__(self, held: set[str], name: str) -> None:
        self.held = held
        self.name = name

    async def acquire(self) -> bool:
        if self.name in self.held:
            return False
        self.held.add(self.name)
        return True

    async def release(self) -> None:
        self.held.remove(self.name)


@pytest.fixture(autouse=True)
def held_run_locks(monkeypatch: pytest.MonkeyPatch) -> set[str]:
    held: set[str] = set()
    redis = Mock(lock=lambda name, **_kwargs: FakeLock(held, name))
    monkeypatch.setattr(
        "core.cache.RedisCache.get_redis", AsyncMock(return_value=redis)
    )
    return held
