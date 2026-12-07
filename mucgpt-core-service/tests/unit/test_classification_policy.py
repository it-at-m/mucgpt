from core.classification_policy import _impact


def test_policy_impact_separates_cosmetic_add_retire_and_remove_changes():
    previous = {
        "confidentiality": {
            "levels": [
                {"id": "internal", "value": 1, "title": "Internal", "supported": True},
                {"id": "secret", "value": 2, "title": "Secret", "supported": True},
                {"id": "old", "value": 3, "title": "Old", "supported": True},
            ]
        },
        "personal_data": {"levels": []},
    }
    current = {
        "confidentiality": {
            "levels": [
                {"id": "internal", "value": 1, "title": "Staff", "supported": True},
                {"id": "secret", "value": 2, "title": "Secret", "supported": False},
                {"id": "public", "value": 0, "title": "Public", "supported": True},
            ]
        },
        "personal_data": {"levels": []},
    }

    impact = _impact(previous, current)

    assert impact["added_level_ids"]["confidentiality"] == ["public"]
    assert impact["removed_level_ids"]["confidentiality"] == ["old"]
    assert impact["retired_level_ids"]["confidentiality"] == ["secret"]
    assert impact["changed_level_ids"]["confidentiality"] == ["internal", "secret"]
    assert impact["added_level_ids"]["personal_data"] == []
