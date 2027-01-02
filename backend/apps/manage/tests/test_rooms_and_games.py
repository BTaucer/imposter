"""Online rooms and stored games."""

from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.categories.models import Category
from apps.games.models import Ballot, Game, GamePlayer, Round, RoundPlayer, Vote
from apps.games.tests.helpers import client_of, drawn_word, make_user
from apps.manage.tests.helpers import play
from apps.rooms.models import Room, RoomMember
from apps.rooms.tests.conftest import category, fresh_room_limits, imposters, table  # noqa: F401
from apps.rooms.tests.helpers import HINTS, WORD, Table

pytestmark = pytest.mark.django_db

ROOMS = "/api/manage/rooms/"
GAMES = "/api/manage/games/"


def test_rooms_show_no_secrets(api: APIClient, table: Table, category: Category) -> None:  # noqa: F811
    table.start()
    Table.of(3, category, "b")
    response = api.get(ROOMS)
    assert response.status_code == 200
    page = response.content.decode()
    assert all(secret not in page for secret in (WORD, *HINTS, table.key(), '"live"'))
    body = response.json()
    assert body["count"] == 2
    playing = next(row for row in body["results"] if row["code"] == table.code)
    assert set(playing) == {
        "id", "code", "status", "host", "settings", "members", "rounds", "created_at", "changed_at", "closed_at",
    }
    assert playing["settings"]["imposters"] == 1 and playing["settings"]["points"]["hit"] == 1
    assert playing["status"] == "playing"
    assert playing["host"]["email"] == "p0@example.com"
    assert [m["name"] for m in playing["members"]] == ["p0", "p1", "p2", "p3", "p4"]
    assert playing["members"][0] == {"name": "p0", "status": "accepted", "away": False}
    for query, found in [("status=playing", 1), ("status=open", 1), ("status=closed", 0), (f"q={table.code}", 1),
                         ("q=b0@example", 1)]:
        assert api.get(f"{ROOMS}?{query}").json()["count"] == found, query


def test_rounds_of_a_room(api: APIClient, table: Table) -> None:  # noqa: F811
    table.start()
    table.ready()
    table.vote_out(1)
    table.guess(False)
    [row] = api.get(ROOMS).json()["results"]
    assert row["rounds"] == 1


def test_close_a_room(api: APIClient, table: Table) -> None:  # noqa: F811
    table.start()
    room = table.room()
    response = api.post(f"{ROOMS}{room.pk}/close/")
    assert response.status_code == 200
    assert (response.json()["status"], response.json()["members"]) == ("closed", [])
    room.refresh_from_db()
    assert room.closed_at is not None and room.live is None and room.game is None
    assert not RoomMember.objects.filter(room=room, status__in=["pending", "accepted"]).exists()
    response = api.post(f"{ROOMS}{room.pk}/close/")
    assert (response.status_code, response.json()["message"]) == (400, "Soba je već zatvorena.")
    assert api.post(f"{ROOMS}{10**9}/close/").status_code == 404
    assert Room.objects.open().count() == 0


def test_game_list_without_n_plus_one(api: APIClient, django_assert_max_num_queries: Any) -> None:
    for i in range(4):
        user = make_user(f"u{i}")
        play(client_of(user), drawn_word(user, f"w{i}"), rounds=2)
    Game.objects.filter(host__google_id="u0").update(mode=Game.Mode.ONLINE)
    with django_assert_max_num_queries(8):  # session, user, count, rows, players, saving the session
        body = api.get(GAMES).json()
    assert body["count"] == 4
    row = body["results"][0]
    assert set(row) == {"id", "created_at", "finished_at", "game", "mode", "settings", "host", "players", "rounds"}
    assert (row["game"], row["settings"]["imposters"], row["host"]["email"], row["players"], row["rounds"]) == (
        "imposter",
        2,
        "u3@example.com",
        ["Ana", "Bruno", "Cvita", "Dino", "Ema"],
        2,
    )
    for query, found in [("mode=online", 1), ("mode=single_phone", 3), ("q=u2@", 1), ("q=cvita", 4), ("q=zzz", 0)]:
        assert api.get(f"{GAMES}?{query}").json()["count"] == found, query


def test_game_detail(api: APIClient, django_assert_max_num_queries: Any) -> None:
    user = make_user("g1")
    play(client_of(user), drawn_word(user), rounds=2)
    game = Game.objects.get()
    with django_assert_max_num_queries(11):
        detail = api.get(f"{GAMES}{game.pk}/").json()
    assert detail["totals"] == [
        {"name": "Ana", "points": 12},
        {"name": "Bruno", "points": 4},
        {"name": "Cvita", "points": 4},
        {"name": "Ema", "points": 4},
        {"name": "Dino", "points": 0},
    ]
    assert [r["number"] for r in detail["rounds"]] == [1, 2]
    first = detail["rounds"][0]
    assert (first["word"], first["winner"], first["word_guessed"], first["imposters"]) == (
        "Kruh",
        "imposters",
        None,
        ["Ana", "Dino"],
    )
    assert first["points"][0] == {"name": "Ana", "points": 6}
    ballot = first["ballots"][0]
    assert (ballot["number"], ballot["out"]) == (1, "Dino")
    assert {"voter": "Bruno", "for": "Dino", "also": []} in ballot["votes"]
    assert api.get(f"{GAMES}{10**9}/").status_code == 404


def test_delete_a_game(api: APIClient) -> None:
    user = make_user("g1")
    play(client_of(user), drawn_word(user))
    game = Game.objects.get()
    assert api.delete(f"{GAMES}{game.pk}/").status_code == 204
    assert [m.objects.count() for m in (Game, GamePlayer, Round, RoundPlayer, Ballot, Vote)] == [0] * 6
