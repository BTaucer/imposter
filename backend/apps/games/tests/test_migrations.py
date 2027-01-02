import uuid
from typing import Any

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = [("games", "0002_remove_vote_suspect"), ("rooms", "0002_shared_cache_table")]
AFTER = [
    ("games", "0005_remove_game_hints_on_imposter_count"),
    ("rooms", "0005_remove_room_hints_on_imposter_count"),
]
POINTS = {"hit": 1, "first": 1, "allCaught": 1, "civilOut": 2, "hidden": 2, "word": 2}


def _migrate(targets: list[tuple[str, str]] | None) -> Any:
    """Migrates to `targets`, to the newest when None, and returns the models of that point."""
    executor = MigrationExecutor(connection)
    # Other apps stay at their newest, so that their models are those of the database.
    given = dict(targets or [])
    targets = [(app, given.pop(app, name)) for app, name in executor.loader.graph.leaf_nodes()]
    executor.migrate(targets)
    return MigrationExecutor(connection).loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_hints_on_and_imposter_count_move_into_settings_and_back() -> None:
    try:
        old = _migrate(BEFORE)
        user = old.get_model("users", "User").objects.create(google_id="m1", email="m1@example.com")
        games = old.get_model("games", "Game").objects
        for hints_on, count in [(True, 1), (False, 3)]:
            games.create(key=uuid.uuid4(), owner=user, mode="single_phone", hints_on=hints_on, imposter_count=count)
        rooms = old.get_model("rooms", "Room").objects
        rooms.create(code="1234", host=user, version=1, imposter_count=2, hints_on=False)

        new = _migrate(AFTER)
        rows = new.get_model("games", "Game").objects.order_by("pk")
        assert [(game.game, game.host_id, game.settings) for game in rows] == [
            ("imposter", user.pk, {"imposters": 1, "hints": True, "timer": None, "points": POINTS}),
            ("imposter", user.pk, {"imposters": 3, "hints": False, "timer": None, "points": POINTS}),
        ]
        room = new.get_model("rooms", "Room").objects.get()
        assert room.settings == {"imposters": 2, "hints": False, "timer": None, "points": POINTS}
        room.settings = {**room.settings, "imposters": 4, "hints": True}
        room.save()
        new.get_model("games", "Game").objects.create(
            key=uuid.uuid4(), game="trio", host_id=user.pk, mode="single_phone", settings={}
        )

        old = _migrate(BEFORE)
        rows = old.get_model("games", "Game").objects.order_by("pk")
        assert [(game.owner_id, game.hints_on, game.imposter_count) for game in rows] == [
            (user.pk, True, 1), (user.pk, False, 3),  # the game of Sveta Trojka cannot go back
        ]  # fmt: skip
        room = old.get_model("rooms", "Room").objects.get()
        assert (room.imposter_count, room.hints_on) == (4, True)
    finally:
        _migrate(None)
