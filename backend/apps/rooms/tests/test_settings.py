"""The room's settings: partial changes, the timer of the discussion and the points of a game."""

import pytest

from apps.categories.models import Category
from apps.games.models import Game, Round
from apps.rooms.tests.helpers import URL, Table

pytestmark = pytest.mark.django_db

DEFAULT_POINTS = {"hit": 1, "first": 1, "allCaught": 1, "civilOut": 2, "hidden": 2, "word": 2}


def test_a_change_keeps_what_it_leaves_out(table: Table, category: Category) -> None:
    state = table.host.do("settings", {"settings": {"timer": 4, "points": {"hit": 3}}})
    assert state["settings"] == {
        "imposters": 1, "hints": True, "timer": 4, "points": {**DEFAULT_POINTS, "hit": 3},
    }  # fmt: skip
    assert state["categories"] == [category.pk]

    state = table.host.do("settings", {"settings": {"points": {"word": 0}, "hints": False}})
    assert (state["settings"]["points"], state["settings"]["hints"], state["settings"]["timer"]) == (
        {**DEFAULT_POINTS, "hit": 3, "word": 0}, False, 4,
    )
    state = table.host.do("settings", {"categories": []})
    assert (state["categories"], state["settings"]["timer"]) == ([], 4)
    assert table.phones[1].state()["settings"] == state["settings"]


def test_patch_does_the_same(table: Table) -> None:
    response = table.host.client.patch(f"{URL}current/settings/", {"settings": {"timer": None}}, format="json")
    assert response.status_code == 200
    assert response.json()["settings"]["timer"] is None


@pytest.mark.parametrize(
    ("wrong", "field"),
    [({"imposters": 6}, "imposters"), ({"timer": 0}, "timer"), ({"points": {"civilOut": 6}}, "points.civilOut")],
)
def test_a_wrong_setting_is_named_and_nothing_changes(table: Table, wrong: dict, field: str) -> None:
    before = table.room().settings
    response = table.host.post("settings", {"settings": wrong})
    assert (response.status_code, response.json()["extra"]) == (400, {"field": field})
    assert table.room().settings == before


def test_only_the_host_changes_them(table: Table) -> None:
    assert table.phones[1].refused("settings", {"settings": {"timer": 2}}) == "To može samo domaćin."


def test_the_round_has_the_timer(table: Table, category: Category) -> None:
    table.settings(category, timer=3)
    table.start()
    assert table.round()["timer"] == 3
    assert table.host.state()["settings"]["timer"] == 3


def _play_round(table: Table) -> list[int]:
    """Impostor 1 is caught at once and names the word."""
    table.ready()
    table.vote_out(1)
    table.guess(True)
    return table.round()["result"]["points"]


def test_a_game_is_scored_with_its_own_points(table: Table, category: Category) -> None:
    points = {"hit": 2, "first": 0, "allCaught": 5, "word": 4}
    table.settings(category, points=points)
    state = table.start()
    assert state["game"]["settings"]["points"] == {**DEFAULT_POINTS, **points}
    assert _play_round(table) == [7, 4, 7, 7, 7]

    # The same settings again, or other categories, change nothing.
    first = state["game"]["key"]
    table.settings(category, points=points)
    assert table.host.state()["game"]["key"] == first

    # Other settings between rounds end the game; the next round starts a new one with them.
    state = table.host.do("settings", {"settings": {"points": DEFAULT_POINTS}})
    assert (state["game"], state["round"], state["last_game"] is not None) == (None, None, True)
    assert Game.objects.get(key=first).finished_at is not None
    state = table.start()
    assert (state["game"]["key"] != first, state["round"]["number"]) == (True, 1)
    assert _play_round(table) == [3, 2, 3, 3, 3]
    assert [game.settings["points"]["word"] for game in Game.objects.order_by("created_at", "pk")] == [4, 2]
    assert Round.objects.count() == 2


def test_each_discussion_has_the_whole_timer(table: Table, category: Category) -> None:
    table.settings(category, timer=2)
    table.start()
    table.ready()
    table.open_voting()
    table.room_live_update(discussion_ms=50_000)
    table.vote_out(2)  # a civilian: the round goes on
    assert table.round()["phase"] == "result"
    table.host.do("discuss", {"round": table.key(), "ballot": 2})
    assert table.round()["discussion_ms"] == 0


def test_without_a_timer_the_discussion_time_adds_up(table: Table) -> None:
    table.start()
    table.ready()
    table.open_voting()
    table.room_live_update(discussion_ms=50_000)
    table.vote_out(2)
    table.host.do("discuss", {"round": table.key(), "ballot": 2})
    assert table.round()["discussion_ms"] >= 50_000
