"""Integration tests for LDAPOrganizationLoader against a real OpenLDAP container.

Lightweight by design: one osixia/openldap container and two department OUs.
The standard LDAP attributes below exercise the loader's configurable attribute
mapping without relying on image-specific custom-schema bootstrap behavior.
Tests skip when no container runtime is reachable or when MUCGPT_TEST_LDAP=off.

No client may connect before the image finished its first start: the image
bootstraps `slapd`, stops it again, and only then starts the real server process
(https://github.com/osixia/docker-openldap/blob/v1.5.0/image/service/slapd/startup.sh).
A client that connects during that window is dropped mid-session
(`LDAPSessionTerminatedByServerError`), which ldap3 reports while opening the
connection because it fetches server/schema info on open. The fixture therefore
waits for the baseimage's first-start marker before it seeds or searches.
"""

import os
import time

import pytest
from ldap3 import NONE, SUBTREE, Connection, Server
from pydantic import SecretStr

from config.settings import LDAPSettings
from core.organization.ldap_loader import (
    LDAPOrganizationLoader,
    LDAPOrganizationLoaderError,
)
from tests import container_runtime

_LDAP_IMAGE = "osixia/openldap:1.5.0"
_DOMAIN = "example.org"
_SEARCH_BASE = f"dc={_DOMAIN.split('.')[0]},dc={_DOMAIN.split('.')[1]}"
_ADMIN_DN = f"cn=admin,{_SEARCH_BASE}"
_ADMIN_PASSWORD = "admin"

# Created by the baseimage after all startup scripts ran, i.e. after the image
# stopped its bootstrap `slapd` and before the real process starts.
_FIRST_START_MARKER = "/container/run/state/first-startup-done"
_STARTUP_TIMEOUT_SECONDS = 120.0
_READY_TIMEOUT_SECONDS = 60.0

# Two departments in a parent/child chain plus one ignored placeholder OU
# (the "_" prefix is ignored by the default configuration).
SEED_ENTRIES = [
    (
        f"ou=Muenchen,{_SEARCH_BASE}",
        {
            "objectClass": ["organizationalUnit"],
            "ou": ["Muenchen"],
            "businessCategory": ["DEPT-ORG"],
            "description": ["Landeshauptstadt Muenchen"],
        },
    ),
    (
        f"ou=IT,ou=Muenchen,{_SEARCH_BASE}",
        {
            "objectClass": ["organizationalUnit"],
            "ou": ["IT"],
            "businessCategory": ["DEPT-IT"],
            "description": ["IT-Referat"],
            "seeAlso": [f"ou=Muenchen,{_SEARCH_BASE}"],
        },
    ),
    (
        f"ou=_Placeholder,{_SEARCH_BASE}",
        {
            "objectClass": ["organizationalUnit"],
            "ou": ["_Placeholder"],
            "businessCategory": ["DEPT-PLACEHOLDER"],
            "description": ["Ignored placeholder"],
        },
    ),
]

_container = None


def _loader(settings: LDAPSettings) -> LDAPOrganizationLoader:
    return LDAPOrganizationLoader(settings)


@pytest.fixture(scope="module")
def ldap_container():
    """Start one lightweight OpenLDAP container for this module."""
    global _container
    if _container is not None:
        yield _container
        return
    if os.getenv("MUCGPT_TEST_LDAP", "auto").strip().lower() in {
        "off",
        "false",
        "0",
        "no",
    }:
        pytest.skip("LDAP testcontainer disabled via MUCGPT_TEST_LDAP")
    try:
        from testcontainers.core.container import DockerContainer
    except ModuleNotFoundError:
        pytest.skip("testcontainers not installed")

    def _factory():
        return (
            DockerContainer(_LDAP_IMAGE)
            .with_env("LDAP_ORGANISATION", "MUCGPT")
            .with_env("LDAP_DOMAIN", _DOMAIN)
            .with_env("LDAP_ADMIN_PASSWORD", _ADMIN_PASSWORD)
            # Plain LDAP only: skips the image's certificate and dhparam
            # generation, which dominates (and delays) the first start.
            .with_env("LDAP_TLS", "false")
            .with_exposed_ports(389)
        )

    container = container_runtime.start_container(_factory)
    if container is None:
        pytest.skip("no container runtime reachable for LDAP tests")
    _container = container
    try:
        _wait_for_startup(container)
        _ensure_seeded(container)
    except BaseException:
        # Setup failures (including pytest.fail/skip) must not leave the
        # container behind with its published ports.
        _container = None
        try:
            container.stop()
        except Exception:  # noqa: BLE001 — keep the original setup failure
            pass
        raise
    yield container
    assert container is not None
    container.stop()
    _container = None


def _connect(container: container_runtime.StartableContainer) -> Connection:
    server = Server(
        container.get_container_host_ip(),
        port=container.get_exposed_port(389),
        get_info=NONE,
        connect_timeout=3,
    )
    return Connection(server, user=_ADMIN_DN, password=_ADMIN_PASSWORD)


def _wait_for_startup(
    container: container_runtime.StartableContainer,
    timeout: float = _STARTUP_TIMEOUT_SECONDS,
) -> None:
    """Wait until the image's first start (bootstrap, then slapd restart) is done."""
    deadline = time.monotonic() + timeout
    last_error: object = None
    while time.monotonic() < deadline:
        try:
            result = container.exec(["/bin/sh", "-c", f"test -e {_FIRST_START_MARKER}"])
            if result.exit_code == 0:
                return
            last_error = f"marker {_FIRST_START_MARKER} missing"
        except Exception as exc:  # noqa: BLE001 — container API may hiccup, retry
            last_error = exc
        time.sleep(0.5)
    pytest.fail(
        f"OpenLDAP container did not finish its first start within {timeout:.0f}s "
        f"(last error: {last_error})"
    )


def _ensure_seeded(
    container: container_runtime.StartableContainer,
    timeout: float = _READY_TIMEOUT_SECONDS,
) -> None:
    """Seed the department OUs and wait until the server serves all of them."""
    expected_dns = {dn for dn, _ in SEED_ENTRIES}
    deadline = time.monotonic() + timeout
    last_error: object = None
    while time.monotonic() < deadline:
        connection = _connect(container)
        try:
            if not connection.bind():
                last_error = connection.last_error or "bind failed"
            else:
                add_failures: dict[str, dict] = {}
                for dn, attributes in SEED_ENTRIES:
                    # Re-adding is harmless: a retry only has to complete the
                    # tree, the search below is the actual readiness check.
                    if not connection.add(dn, attributes=attributes):
                        # ldap3 types `result` loosely; snapshot only the
                        # fields the failure message needs.
                        result = connection.result or {}
                        add_failures[dn] = {
                            "description": result.get("description"),
                            "result": result.get("result"),
                            "message": result.get("message", ""),
                        }
                connection.search(
                    _SEARCH_BASE,
                    "(objectClass=organizationalUnit)",
                    search_scope=SUBTREE,
                    attributes=["ou"],
                )
                found_dns = {entry.entry_dn for entry in connection.entries}
                if expected_dns <= found_dns:
                    return
                missing = sorted(expected_dns - found_dns)
                reasons = "; ".join(
                    f"{dn}: {result.get('description') or result.get('result', '?')}"
                    f" ({result.get('message', '')})"
                    for dn in missing
                    if (result := add_failures.get(dn))
                )
                last_error = f"missing entries: {missing}" + (
                    f" — add: {reasons}" if reasons else ""
                )
        except Exception as exc:  # noqa: BLE001 — server may still be starting
            last_error = exc
        finally:
            try:
                connection.unbind()
            except Exception:  # noqa: BLE001 — socket may already be gone
                pass
        time.sleep(0.5)
    pytest.fail(
        f"OpenLDAP container did not serve the seeded directory within "
        f"{timeout:.0f}s (last error: {last_error})"
    )


def _settings_for(container: container_runtime.StartableContainer) -> LDAPSettings:
    return LDAPSettings(
        enabled=True,
        host=f"ldap://{container.get_container_host_ip()}",
        port=container.get_exposed_port(389),
        use_ssl=False,
        start_tls=False,
        bind_dn=_ADMIN_DN,
        bind_password=SecretStr(_ADMIN_PASSWORD),
        search_base=_SEARCH_BASE,
        shortname_attribute="businessCategory",
        required_attributes=["description"],
        parent_attribute="seeAlso",
        page_size=2,  # force paged search round-trips
    )


class TestLdapOrganizationLoaderOpenLdap:
    def test_loads_department_tree_over_real_ldap(self, ldap_container):
        directory = _loader(_settings_for(ldap_container)).load_directory()

        assert directory.source == "ldap"
        assert len(directory.roots) == 1  # the placeholder OU is filtered out

        root = directory.roots[0]
        assert root.name == "Muenchen"
        assert root.attributes["businessCategory"] == ["DEPT-ORG"]

        assert [child.name for child in root.children] == ["IT"]
        child = root.children[0]
        assert child.attributes["businessCategory"] == ["DEPT-IT"]
        assert child.attributes["description"] == ["IT-Referat"]

    def test_bad_credentials_raise_loader_error(self, ldap_container):
        settings = _settings_for(ldap_container)
        settings = settings.model_copy(
            update={"bind_password": SecretStr("wrong-password")}
        )

        with pytest.raises(LDAPOrganizationLoaderError, match="Failed to bind"):
            _loader(settings).load_directory()
