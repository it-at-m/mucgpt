import pytest
from pydantic import ValidationError

from config.settings import (
    ClassificationLevelConfig,
    ClassificationSchemeConfig,
    ClassificationsConfig,
    Settings,
)


def level(**overrides):
    """Returns a valid classification level with optional overrides."""
    data = {
        "id": "internal",
        "value": 1,
        "title": "Intern",
        "description": "Daten für den internen Dienstgebrauch.",
        "info_url": "https://intranet.example.org/datenklassifikation#intern",
        "icon": "shield",
        "color": "info",
        "supported": True,
    }
    data.update(overrides)
    return data


def test_classifications_are_empty_by_default():
    """No defaults are shipped; deployments opt in by configuring levels."""
    settings = Settings(classifications={})

    assert settings.classifications.confidentiality.levels == []
    assert settings.classifications.personal_data.levels == []
    assert ClassificationsConfig().confidentiality.levels == []


def test_classification_policy_generation_is_limited_to_postgres_integer_range():
    """A generation rejected by PostgreSQL must fail config validation."""
    assert (
        Settings(
            classification_policy_generation=2**31 - 1
        ).classification_policy_generation
        == 2**31 - 1
    )
    with pytest.raises(ValidationError):
        Settings(classification_policy_generation=2**31)


def test_classification_level_keeps_configured_values():
    """A fully configured level round-trips every supported property."""
    parsed = ClassificationLevelConfig(**level())

    assert parsed.id == "internal"
    assert parsed.value == 1
    assert parsed.title == "Intern"
    assert parsed.description == "Daten für den internen Dienstgebrauch."
    assert parsed.info_url == "https://intranet.example.org/datenklassifikation#intern"
    assert parsed.icon == "shield"
    assert parsed.color == "info"
    assert parsed.supported is True


def test_classification_level_defaults_optional_properties():
    """Only id, value and title are required."""
    parsed = ClassificationLevelConfig(id="public", value=0, title="Öffentlich")

    assert parsed.description is None
    assert parsed.info_url is None
    assert parsed.icon is None
    assert parsed.color == "neutral"
    assert parsed.supported is True


def test_classification_level_trims_title_and_normalizes_description():
    """Surrounding whitespace never becomes part of the display text."""
    parsed = ClassificationLevelConfig(
        id="public",
        value=0,
        title="  Öffentlich  ",
        description="   ",
    )

    assert parsed.title == "Öffentlich"
    assert parsed.description is None


@pytest.mark.parametrize(
    "level_id",
    ["Public", "1public", "with space", "with_underscore", "trailing-", "a--b", ""],
)
def test_classification_level_rejects_non_slug_ids(level_id):
    """Ids are stable slugs referenced by stored data and other configuration."""
    with pytest.raises(ValidationError, match="lowercase slug"):
        ClassificationLevelConfig(**level(id=level_id))


@pytest.mark.parametrize("title", ["", "   "])
def test_classification_level_rejects_blank_title(title):
    """The title is the only user-facing label, so it must not be blank."""
    with pytest.raises(ValidationError):
        ClassificationLevelConfig(**level(title=title))


def test_classification_level_rejects_overlong_title():
    """Titles are bounded to keep badges and selectors readable."""
    with pytest.raises(ValidationError, match="at most 120"):
        ClassificationLevelConfig(**level(title="x" * 121))


def test_classification_level_rejects_overlong_description():
    """Descriptions are bounded like other config-supplied user-facing text."""
    with pytest.raises(ValidationError, match="at most 1000"):
        ClassificationLevelConfig(**level(description="x" * 1001))


@pytest.mark.parametrize(
    "info_url",
    [
        "ftp://example.org/info",
        "intranet/datenklassifikation",
        "https://",
        # Port but no hostname.
        "https://:443/guide",
        "https://example.org:99999/guide",
        "https://example.org:not-a-port/guide",
        "https://[::1/guide",
    ],
)
def test_classification_level_rejects_non_http_info_urls(info_url):
    """Guidance links must be absolute http(s) URLs."""
    with pytest.raises(ValidationError, match="info_url"):
        ClassificationLevelConfig(**level(info_url=info_url))


@pytest.mark.parametrize("icon", ["Shield", "lock_closed", "lock closed"])
def test_classification_level_rejects_non_slug_icons(icon):
    """Icons are Fluent icon slugs resolved by the frontend registry."""
    with pytest.raises(ValidationError, match="icon"):
        ClassificationLevelConfig(**level(icon=icon))


def test_classification_level_rejects_unknown_color():
    """Colors are semantic roles, not raw values."""
    with pytest.raises(ValidationError):
        ClassificationLevelConfig(**level(color="#ff0000"))


@pytest.mark.parametrize("value", [-1, 1.5, 2**53])
def test_classification_level_rejects_invalid_values(value):
    """Values are non-negative integers within the JavaScript-safe range.

    Above 2**53 - 1 distinct ranks would collapse to the same Number in the
    JSON /config response.
    """
    with pytest.raises(ValidationError):
        ClassificationLevelConfig(**level(value=value))


def test_classification_level_accepts_largest_safe_value():
    """The largest exactly representable integer is still a valid rank."""
    parsed = ClassificationLevelConfig(**level(value=2**53 - 1))
    assert parsed.value == 2**53 - 1


def test_classification_level_accepts_info_url_with_port_and_fragment():
    """Intranet hosts with a port and a fragment stay valid guidance links."""
    info_url = "https://intranet.example.org:8443/guide#internal"
    parsed = ClassificationLevelConfig(**level(info_url=info_url))
    assert parsed.info_url == info_url


def test_classification_level_rejects_unknown_properties():
    """Typos in level configuration fail startup instead of being ignored."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        ClassificationLevelConfig(**level(info_link="https://example.org"))


def test_classification_scheme_rejects_duplicate_ids():
    """Ambiguous references must not exist within one dimension."""
    with pytest.raises(ValidationError, match="Duplicate classification level id"):
        ClassificationSchemeConfig(levels=[level(), level(value=2)])


def test_classification_scheme_rejects_duplicate_values():
    """Ambiguous ranks must not exist within one dimension."""
    with pytest.raises(ValidationError, match="Duplicate classification level value"):
        ClassificationSchemeConfig(levels=[level(), level(id="confidential")])


def test_classification_scheme_rejects_dimension_without_supported_level():
    """A dimension that cannot accept new classifications is a config error."""
    with pytest.raises(ValidationError, match="supported: true"):
        ClassificationSchemeConfig(levels=[level(supported=False)])


def test_classification_scheme_accepts_empty_levels():
    """An empty dimension is the documented 'not configured' state."""
    scheme = ClassificationSchemeConfig(levels=[])

    assert scheme.levels == []


def test_classifications_reject_unknown_dimensions():
    """Only the two documented dimensions are accepted."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        ClassificationsConfig.model_validate({"confidentiality": {}, "privacy": {}})
