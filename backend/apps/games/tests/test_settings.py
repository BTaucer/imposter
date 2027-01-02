import json
from pathlib import Path
from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.core.exceptions import ApplicationError
from apps.games.settings_schema import settings_complete, settings_default

# docs/ is shared with the frontend and lives outside backend/: these tests run from the checkout.
DOCS = Path(__file__).resolve().parents[4] / "docs" / "game-settings.json"
OWN = Path(__file__).resolve().parents[1] / "game_settings.json"


def test_the_backends_copy_is_the_shared_file() -> None:
    assert json.loads(OWN.read_text()) == json.loads(DOCS.read_text())


def test_defaults_of_every_game() -> None:
    assert settings_default("imposter") == {
        "imposters": 1,
        "hints": True,
        "timer": None,
        "points": {"hit": 1, "first": 1, "allCaught": 1, "civilOut": 2, "hidden": 2, "word": 2},
    }
    assert settings_default("guess") == {
        "seconds": 60, "forbidden": False, "points": {"hit": 1, "forbidden": -1, "skip": 0},
    }  # fmt: skip
    assert settings_default("trio") == {
        "seconds": 90, "betting": True, "coins": {"start": 9, "words": [1, 2, 3], "bonus": 3, "maxStake": 10},
    }  # fmt: skip


def test_a_partial_object_is_filled_in() -> None:
    settings = settings_complete("imposter", {"timer": 5, "points": {"hit": 0}, "unknown": 1})
    defaults = settings_default("imposter")
    assert settings == {**defaults, "timer": 5, "points": {**defaults["points"], "hit": 0}}
    assert settings_complete("trio", {"coins": {"words": [0, 5, 10]}})["coins"]["words"] == [0, 5, 10]
    assert settings_complete("guess", {"seconds": 180, "points": {"forbidden": -5}})["seconds"] == 180
    assert settings_complete("guess", None) == settings_default("guess")


def test_the_defaults_are_not_shared() -> None:
    settings_default("trio")["coins"]["words"].append(4)
    assert settings_default("trio")["coins"]["words"] == [1, 2, 3]


@pytest.mark.parametrize(
    ("game", "partial", "field"),
    [
        ("imposter", {"imposters": 0}, "imposters"),
        ("imposter", {"imposters": 6}, "imposters"),
        ("imposter", {"imposters": 1.0}, "imposters"),
        ("imposter", {"imposters": "2"}, "imposters"),
        ("imposter", {"imposters": True}, "imposters"),
        ("imposter", {"hints": 1}, "hints"),
        ("imposter", {"timer": 0}, "timer"),
        ("imposter", {"timer": 31}, "timer"),
        ("imposter", {"points": {"hit": -1}}, "points.hit"),
        ("imposter", {"points": {"word": 6}}, "points.word"),
        ("imposter", {"points": 3}, "points"),
        ("guess", {"seconds": 70}, "seconds"),
        ("guess", {"seconds": 15}, "seconds"),
        ("guess", {"points": {"forbidden": 1}}, "points.forbidden"),
        ("guess", {"points": {"skip": -6}}, "points.skip"),
        ("trio", {"coins": {"words": [1, 2]}}, "coins.words"),
        ("trio", {"coins": {"words": [1, 2, 11]}}, "coins.words"),
        ("trio", {"coins": {"words": "123"}}, "coins.words"),
        ("trio", {"coins": {"maxStake": 0}}, "coins.maxStake"),
        ("trio", {"betting": None}, "betting"),
        ("trio", [1], "settings"),
        ("chess", {}, "game"),
    ],
)
def test_wrong_values_are_refused_by_name(game: str, partial: Any, field: str) -> None:
    with pytest.raises(ApplicationError) as error:
        settings_complete(game, partial)
    assert error.value.extra == {"field": field}


def test_a_timer_may_be_off() -> None:
    assert settings_complete("imposter", {"timer": None})["timer"] is None
    assert settings_complete("imposter", {"timer": 30})["timer"] == 30


@pytest.mark.django_db
def test_the_settings_api_needs_no_sign_in() -> None:
    response = APIClient().get("/api/games/settings/")
    assert response.status_code == 200
    assert response.json() == json.loads(DOCS.read_text())
