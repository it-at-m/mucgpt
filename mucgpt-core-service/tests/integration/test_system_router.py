import logging
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from config.settings import ParserBackendType, Settings

headers = {
    "Authorization": "Bearer dummy_access_token",
}


@pytest.mark.integration
def test_config_endpoint(test_client):
    """Test the /config endpoint returns application configuration."""
    response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    data = response.json()
    assert "app_version" in data
    assert "core_version" in data
    assert "frontend_version" in data  # Note: typo in API model
    assert "assistant_version" in data
    assert "release_notes" in data
    assert "env_name" in data
    assert "alternative_logo" in data
    assert "admin_role" in data
    assert "models" in data
    assert isinstance(data["models"], list)


@pytest.mark.integration
def test_config_endpoint_includes_release_notes(test_client):
    """Release notes are exposed in the configured order."""
    mock_settings = Settings(
        release_notes=[
            {"version": "2.0.3", "content": "Latest changes"},
            {"version": "2.0.2", "content": "Previous changes"},
        ]
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)

    assert response.status_code == 200
    assert response.json()["release_notes"] == [
        {"version": "2.0.3", "content": "Latest changes"},
        {"version": "2.0.2", "content": "Previous changes"},
    ]


@pytest.mark.integration
def test_config_endpoint_includes_admin_role(test_client):
    """admin_role is sourced from the configured SSO admin role."""
    mock_settings = Settings(sso={"admin_role": "custom-admin-role"})
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["admin_role"] == "custom-admin-role"


@pytest.mark.integration
def test_config_endpoint_includes_model_display_name(test_client):
    """Models expose their configured display_name next to the id identifier."""
    mock_settings = Settings(
        providers={
            "gateway": {
                "type": "openai",
                "endpoint": "https://example.com/v1",
                "api_key": "key",
            }
        },
        models=[
            {
                "provider": "gateway",
                "id": "gpt-5.6-terra",
                "display_name": "GPT-5.6 Terra",
                "max_output_tokens": 1000,
                "max_input_tokens": 2000,
                "description": "Test model",
                "auto_enrich_from_model_info_endpoint": False,
            },
            {
                "provider": "gateway",
                "id": "mistral-large-3",
                "max_output_tokens": 1000,
                "max_input_tokens": 2000,
                "description": "Test model",
                "auto_enrich_from_model_info_endpoint": False,
            },
        ],
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    models = {m["id"]: m for m in response.json()["models"]}
    assert models["gpt-5.6-terra"]["display_name"] == "GPT-5.6 Terra"
    assert models["mistral-large-3"]["display_name"] is None


@pytest.mark.integration
def test_health_check(test_client):
    """Test the /health endpoint returns OK."""
    response = test_client.get("/health")
    assert response.status_code == 200
    assert response.text == '"OK"'


@pytest.mark.integration
def test_document_processing_enabled_when_parser_backend_set(test_client):
    """document_processing_enabled is True when PARSER_BACKEND is set to xberg."""
    mock_settings = Settings(
        parser_backend=ParserBackendType.XBERG,
        xberg_url="https://xberg.example.com",
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["document_processing_enabled"] is True


@pytest.mark.integration
def test_document_processing_disabled_when_no_parser_backend(test_client):
    """document_processing_enabled is False when PARSER_BACKEND is 'none' (default)."""
    mock_settings = Settings(parser_backend=ParserBackendType.NONE)
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["document_processing_enabled"] is False


@pytest.mark.integration
def test_transcription_enabled_reflects_settings(test_client):
    """transcription_enabled is true when the flag is set and a model is configured."""
    mock_settings = Settings(
        transcription_enabled=True,
        transcription_model="istupakov/canary-180m-flash-onnx",
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["transcription_enabled"] is True


@pytest.mark.integration
def test_unknown_transcription_model_reports_disabled_with_warning(
    test_client, caplog, monkeypatch
):
    """An unknown TRANSCRIPTION_MODEL id reports the disabled feature and warns."""
    from api.routers import system_router

    mock_settings = Settings(
        transcription_enabled=True,
        transcription_model="some-org/model-not-in-frontend-registry",
    )
    monkeypatch.setattr(system_router, "_warned_transcription", set())
    with patch("api.routers.system_router.settings", mock_settings):
        with caplog.at_level(logging.WARNING, logger="api.routers.system_router"):
            response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    payload = response.json()
    # Effective availability: the frontend would refuse an unknown id, so /config
    # must not announce transcription at all.
    assert payload["transcription_enabled"] is False
    # The configured id is still echoed so operators can spot the mismatch.
    assert payload["transcription_model"] == "some-org/model-not-in-frontend-registry"
    assert any("not a known model" in record.message for record in caplog.records)


@pytest.mark.integration
def test_transcription_warnings_emitted_once_per_process(
    test_client, caplog, monkeypatch
):
    """Repeated /config requests do not repeat the transcription warnings."""
    from api.routers import system_router

    mock_settings = Settings(
        transcription_enabled=True, transcription_model="some-org/no-such-model"
    )
    monkeypatch.setattr(system_router, "_warned_transcription", set())
    with patch("api.routers.system_router.settings", mock_settings):
        with caplog.at_level(logging.WARNING, logger="api.routers.system_router"):
            for _ in range(3):
                assert test_client.get("/config", headers=headers).status_code == 200
    unknown_warnings = [
        record for record in caplog.records if "not a known model" in record.message
    ]
    assert len(unknown_warnings) == 1


@pytest.mark.integration
def test_transcription_disabled_by_default(test_client):
    """transcription_enabled is False by default."""
    mock_settings = Settings()
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["transcription_enabled"] is False


@pytest.mark.integration
def test_ai_act_compliance_check_enabled_reflects_settings(test_client):
    """ai_act_compliance_check_enabled follows the AI_ACT_COMPLIANCE_CHECK_ENABLED setting."""
    mock_settings = Settings(ai_act_compliance_check_enabled=True)
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["ai_act_compliance_check_enabled"] is True


@pytest.mark.integration
def test_ai_act_compliance_check_disabled_reflects_settings(test_client):
    """ai_act_compliance_check_enabled is False when the setting is disabled."""
    mock_settings = Settings(ai_act_compliance_check_enabled=False)
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["ai_act_compliance_check_enabled"] is False


@pytest.mark.integration
def test_transcription_model_reflects_settings(test_client: TestClient):
    """transcription_model follows the TRANSCRIPTION_MODEL setting."""
    mock_settings = Settings(
        transcription_model="efederici/parakeet-tdt-0.6b-v3-onnx-int4"
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert (
        response.json()["transcription_model"]
        == "efederici/parakeet-tdt-0.6b-v3-onnx-int4"
    )


@pytest.mark.integration
def test_transcription_model_unset_by_default(test_client: TestClient):
    """transcription_model is None by default — there is no backend or frontend fallback."""
    # Explicit None so the assertion holds regardless of env vars or config.yaml.
    mock_settings = Settings(transcription_model=None)
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    assert response.json()["transcription_model"] is None


@pytest.mark.integration
def test_enabled_transcription_without_model_stays_disabled_with_warning(
    test_client, caplog, monkeypatch
):
    """TRANSCRIPTION_ENABLED=true without TRANSCRIPTION_MODEL warns and reports the disabled feature."""
    from api.routers import system_router

    # Explicit None so the test exercises the unset-model behavior even when
    # environment variables or a working-directory config.yaml set a model.
    mock_settings = Settings(transcription_enabled=True, transcription_model=None)
    monkeypatch.setattr(system_router, "_warned_transcription", set())
    with patch("api.routers.system_router.settings", mock_settings):
        with caplog.at_level(logging.WARNING, logger="api.routers.system_router"):
            response = test_client.get("/config", headers=headers)
    assert response.status_code == 200
    payload = response.json()
    # The endpoint reports effective availability: without a model there is no transcription.
    assert payload["transcription_enabled"] is False
    assert payload["transcription_model"] is None
    assert any(
        "transcription_model is not set" in record.message for record in caplog.records
    )


@pytest.mark.integration
def test_config_endpoint_reports_empty_classifications_by_default(test_client):
    """Unconfigured dimensions are exposed as empty level lists."""
    mock_settings = Settings(classifications={})
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)

    assert response.status_code == 200
    assert response.json()["classifications"] == {
        "confidentiality": {"levels": []},
        "personal_data": {"levels": []},
    }


@pytest.mark.integration
def test_config_endpoint_exposes_classification_levels_ordered_by_value(test_client):
    """Levels carry every configured property and are sorted by rank."""
    mock_settings = Settings(
        classifications={
            "confidentiality": {
                "levels": [
                    {
                        "id": "internal",
                        "value": 1,
                        "title": "Intern",
                        "description": "Daten für den internen Dienstgebrauch.",
                        "info_url": "https://intranet.example.org/datenklassifikation#intern",
                        "icon": "shield",
                        "color": "info",
                    },
                    {"id": "public", "value": 0, "title": "Öffentlich"},
                ]
            },
            "personal_data": {
                "levels": [
                    {
                        "id": "none",
                        "value": 0,
                        "title": "Keine personenbezogenen Daten",
                    },
                    {
                        "id": "personal",
                        "value": 1,
                        "title": "Personenbezogene Daten",
                        "icon": "person",
                        "color": "warning",
                        "supported": False,
                    },
                ]
            },
        }
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/config", headers=headers)

    assert response.status_code == 200
    classifications = response.json()["classifications"]
    confidentiality = classifications["confidentiality"]["levels"]
    assert [level["value"] for level in confidentiality] == [0, 1]
    assert confidentiality[1] == {
        "id": "internal",
        "value": 1,
        "title": "Intern",
        "description": "Daten für den internen Dienstgebrauch.",
        "info_url": "https://intranet.example.org/datenklassifikation#intern",
        "icon": "shield",
        "color": "info",
        "supported": True,
    }
    personal_data = classifications["personal_data"]["levels"]
    assert [level["id"] for level in personal_data] == ["none", "personal"]
    assert personal_data[1]["supported"] is False


@pytest.mark.integration
def test_announcements_are_null_by_default(test_client: TestClient):
    with patch("api.routers.system_router.settings", Settings()):
        response = test_client.get("/announcements", headers=headers)
    assert response.status_code == 200
    assert response.json() == {"info": None, "warning": None}


@pytest.mark.integration
def test_announcements_return_info_and_warning_together(test_client: TestClient):
    mock_settings = Settings(
        announcements={
            "info": {"message": "**Neues Modell** ist da"},
            "warning": {"message": "Störung", "closable": False},
        }
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/announcements", headers=headers)
    assert response.status_code == 200
    data = response.json()
    assert data["info"]["message"] == "**Neues Modell** ist da"
    assert data["warning"]["message"] == "Störung"
    assert data["warning"]["closable"] is False


@pytest.mark.integration
def test_announcements_respect_the_time_window(test_client: TestClient):
    now = datetime.now(UTC)
    mock_settings = Settings(
        announcements={
            "info": {"message": "Bald", "starts_at": now + timedelta(hours=1)},
            "warning": {"message": "Vorbei", "ends_at": now - timedelta(hours=1)},
        }
    )
    with patch("api.routers.system_router.settings", mock_settings):
        response = test_client.get("/announcements", headers=headers)
    assert response.json() == {"info": None, "warning": None}


@pytest.mark.integration
def test_announcement_id_changes_with_message_and_start(test_client: TestClient):
    now = datetime.now(UTC)
    start = now - timedelta(days=2)

    def fetch_id(**warning) -> str:
        mock_settings = Settings(announcements={"warning": warning})
        with patch("api.routers.system_router.settings", mock_settings):
            response = test_client.get("/announcements", headers=headers)
        return response.json()["warning"]["id"]

    original = fetch_id(message="Wartung", starts_at=start)
    assert (
        fetch_id(message="Wartung", starts_at=start, ends_at=now + timedelta(days=1))
        == original
    )
    assert fetch_id(message="Wartung!", starts_at=start) != original
    assert fetch_id(message="Wartung", starts_at=start + timedelta(days=1)) != original
