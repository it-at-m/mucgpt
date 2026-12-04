"""Marker-driven selection and enforcement of real PostgreSQL tests."""

import os
from types import SimpleNamespace
from typing import Any, cast

import pytest
from tests import conftest, postgres

# The hook only reads the collected items; the config is unused.
_CONFIG = cast(pytest.Config, None)

_LIFECYCLE_ENV = (
    "MUCGPT_LIFECYCLE_POSTGRES_HOST",
    "MUCGPT_LIFECYCLE_POSTGRES_PORT",
    "MUCGPT_LIFECYCLE_POSTGRES_USER",
    "MUCGPT_LIFECYCLE_POSTGRES_PASSWORD",
)


class _Item:
    """Minimal pytest item double for the collection hook."""

    def __init__(self, nodeid: str, *markers: str) -> None:
        self.nodeid = nodeid
        self._markers = set(markers)
        self.added: list[Any] = []

    def get_closest_marker(self, name: str) -> object | None:
        return object() if name in self._markers else None

    def add_marker(self, marker: Any) -> None:
        self.added.append(marker)


class _Container:
    def get_container_host_ip(self) -> str:
        return "127.0.0.1"

    def get_exposed_port(self, port: int) -> int:
        return 49123

    def stop(self) -> None:
        pass


@pytest.fixture(autouse=True)
def isolated_hook_state(monkeypatch) -> None:
    """Keep the process-scoped hook state out of unrelated tests."""
    monkeypatch.setattr(conftest, "_POSTGRES_CONTAINER", None)
    monkeypatch.setattr(conftest, "_POSTGRES_NODEIDS", set())
    monkeypatch.setattr(conftest, "_SKIPPED_POSTGRES_NODEIDS", set())
    monkeypatch.setattr(conftest, "_CONTAINER_SIGNAL_HANDLERS", {})
    monkeypatch.setattr(
        conftest, "_register_container_cleanup", lambda _container: None
    )
    for name in (*_LIFECYCLE_ENV, "MUCGPT_TEST_POSTGRES"):
        monkeypatch.delenv(name, raising=False)


def _no_container(monkeypatch) -> None:
    def fail() -> None:
        pytest.fail("no container should be started")

    monkeypatch.setattr(conftest.container_runtime, "start_postgres_container", fail)


def _report(nodeid: str) -> pytest.TestReport:
    return cast(pytest.TestReport, SimpleNamespace(skipped=True, nodeid=nodeid))


def _session() -> pytest.Session:
    return cast(pytest.Session, SimpleNamespace(exitstatus=0))


class _Config(SimpleNamespace):
    """Config double exposing only what the coverage-gate helper reads."""

    def __init__(
        self,
        *,
        fail_under: float = 89.1,
        append: bool = False,
        markexpr: str = "",
        invocation: tuple[str, ...] = (),
    ) -> None:
        super().__init__(
            option=SimpleNamespace(
                cov_fail_under=fail_under,
                cov_append=append,
                keyword="",
                markexpr=markexpr,
            ),
            invocation_params=SimpleNamespace(args=invocation),
            args=[],
            known_args_namespace=SimpleNamespace(cov_fail_under=fail_under),
        )

    def getini(self, _name: str) -> list[str]:
        return ["tests"]


def test_partial_run_disables_the_coverage_gate() -> None:
    config = _Config(markexpr="postgres")

    conftest._suppress_coverage_gate_for_partial_runs(cast(pytest.Config, config))

    assert config.option.cov_fail_under == 0
    assert config.known_args_namespace.cov_fail_under == 0


def test_appended_partial_run_keeps_the_coverage_gate() -> None:
    config = _Config(markexpr="postgres", append=True)

    conftest._suppress_coverage_gate_for_partial_runs(cast(pytest.Config, config))

    assert config.option.cov_fail_under == 89.1
    assert config.known_args_namespace.cov_fail_under == 89.1


def test_explicit_coverage_gate_on_the_command_line_is_kept() -> None:
    config = _Config(
        fail_under=0, markexpr="not postgres", invocation=("--cov-fail-under=0",)
    )

    conftest._suppress_coverage_gate_for_partial_runs(cast(pytest.Config, config))

    assert config.option.cov_fail_under == 0
    assert config.known_args_namespace.cov_fail_under == 0


def _skip_reasons(item: _Item) -> list[str]:
    return [
        str(marker.kwargs.get("reason"))
        for marker in item.added
        if marker.name == "skip"
    ]


@pytest.mark.parametrize("value", ["off", "OFF", "false", "0", "no"])
def test_postgres_mode_reads_disabled_values(monkeypatch, value: str) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", value)

    assert postgres.postgres_mode() == "off"


@pytest.mark.parametrize("value", ["on", "TRUE", "1", "yes", "required"])
def test_postgres_mode_reads_required_values(monkeypatch, value: str) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", value)

    assert postgres.postgres_mode() == "on"


@pytest.mark.parametrize("value", ["auto", "", "unexpected"])
def test_postgres_mode_defaults_to_auto(monkeypatch, value: str) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", value)

    assert postgres.postgres_mode() == "auto"


def test_postgres_mode_defaults_to_auto_without_environment(monkeypatch) -> None:
    monkeypatch.delenv("MUCGPT_TEST_POSTGRES", raising=False)

    assert postgres.postgres_mode() == "auto"


def test_lifecycle_server_configured_reads_host(monkeypatch) -> None:
    assert postgres.lifecycle_server_configured() is False

    monkeypatch.setenv("MUCGPT_LIFECYCLE_POSTGRES_HOST", "postgres.test")

    assert postgres.lifecycle_server_configured() is True


def test_collection_without_postgres_marker_starts_nothing(monkeypatch) -> None:
    _no_container(monkeypatch)
    items = [_Item("tests/unit/test_plain.py::test_plain")]

    conftest.pytest_collection_modifyitems(_CONFIG, items)

    assert items[0].added == []


def test_disabled_mode_skips_only_marked_items(monkeypatch) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", "off")
    _no_container(monkeypatch)
    marked = _Item("tests/integration/test_x_postgres.py::test_real", "postgres")
    plain = _Item("tests/integration/test_x_postgres.py::test_helper")

    conftest.pytest_collection_modifyitems(_CONFIG, [marked, plain])

    assert _skip_reasons(marked) == [
        "real PostgreSQL disabled via MUCGPT_TEST_POSTGRES=off"
    ]
    assert plain.added == []


def test_configured_server_wins_even_in_disabled_mode(monkeypatch) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", "off")
    monkeypatch.setenv("MUCGPT_LIFECYCLE_POSTGRES_HOST", "postgres.test")
    _no_container(monkeypatch)
    marked = _Item("tests/integration/test_x_postgres.py::test_real", "postgres")

    conftest.pytest_collection_modifyitems(_CONFIG, [marked])

    assert marked.added == []


def test_configured_server_is_used_without_a_container(monkeypatch) -> None:
    monkeypatch.setenv("MUCGPT_LIFECYCLE_POSTGRES_HOST", "postgres.test")
    _no_container(monkeypatch)
    marked = _Item("tests/integration/test_x_postgres.py::test_real", "postgres")

    conftest.pytest_collection_modifyitems(_CONFIG, [marked])

    assert marked.added == []
    assert conftest._POSTGRES_NODEIDS == {marked.nodeid}


def test_auto_mode_skips_when_no_server_is_available(monkeypatch) -> None:
    monkeypatch.setattr(
        conftest.container_runtime, "start_postgres_container", lambda: None
    )
    marked = _Item("tests/integration/test_x_postgres.py::test_real", "postgres")

    conftest.pytest_collection_modifyitems(_CONFIG, [marked])

    assert _skip_reasons(marked) == [
        "no real PostgreSQL server available (MUCGPT_TEST_POSTGRES=auto)"
    ]


def test_required_mode_fails_when_no_server_is_available(monkeypatch) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", "on")
    monkeypatch.setattr(
        conftest.container_runtime, "start_postgres_container", lambda: None
    )
    marked = _Item("tests/integration/test_x_postgres.py::test_real", "postgres")

    with pytest.raises(Exception, match="MUCGPT_TEST_POSTGRES=on requires"):
        conftest.pytest_collection_modifyitems(_CONFIG, [marked])


def test_started_container_exports_the_lifecycle_environment(monkeypatch) -> None:
    monkeypatch.setattr(
        conftest.container_runtime,
        "start_postgres_container",
        lambda: _Container(),
    )
    marked = _Item("tests/integration/test_x_postgres.py::test_real", "postgres")

    conftest.pytest_collection_modifyitems(_CONFIG, [marked])

    assert marked.added == []
    assert os.environ["MUCGPT_LIFECYCLE_POSTGRES_HOST"] == "127.0.0.1"
    assert os.environ["MUCGPT_LIFECYCLE_POSTGRES_PORT"] == "49123"
    assert os.environ["MUCGPT_LIFECYCLE_POSTGRES_USER"] == "admin"
    assert os.environ["MUCGPT_LIFECYCLE_POSTGRES_PASSWORD"] == "admin"


def test_required_mode_fails_when_postgres_tests_report_skipped(monkeypatch) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", "on")
    monkeypatch.setattr(conftest, "_POSTGRES_NODEIDS", {"node::real"})
    session = _session()

    conftest.pytest_runtest_logreport(_report("node::real"))
    conftest.pytest_sessionfinish(session, 0)

    assert session.exitstatus == pytest.ExitCode.TESTS_FAILED


def test_auto_mode_keeps_skipped_postgres_tests_successful(monkeypatch) -> None:
    monkeypatch.setattr(conftest, "_POSTGRES_NODEIDS", {"node::real"})
    session = _session()

    conftest.pytest_runtest_logreport(_report("node::real"))
    conftest.pytest_sessionfinish(session, 0)

    assert session.exitstatus == 0


def test_skipped_plain_tests_do_not_affect_the_required_run(monkeypatch) -> None:
    monkeypatch.setenv("MUCGPT_TEST_POSTGRES", "on")
    monkeypatch.setattr(conftest, "_POSTGRES_NODEIDS", {"node::real"})
    session = _session()

    conftest.pytest_runtest_logreport(_report("node::plain"))
    conftest.pytest_sessionfinish(session, 0)

    assert session.exitstatus == 0
