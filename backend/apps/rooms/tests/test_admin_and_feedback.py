import uuid

import pytest
from django.test import Client

from apps.categories.models import Category, WordFeedback
from apps.categories.tests.helpers import make_word
from apps.games.tests.helpers import make_user
from apps.rooms.tests.helpers import Phone, Table

pytestmark = pytest.mark.django_db


def finished_round(table: Table) -> str:
    table.start()
    table.ready()
    table.vote_out(1)
    table.guess(False)
    return table.key()


def test_every_player_rates_an_online_round_for_themselves(table: Table, category: Category) -> None:
    key = finished_round(table)
    word = table.round()["result"]["word"]["id"]
    late = table.seat(Phone("late"))

    def rate(phone: Phone, rating: str, word_id: int = word) -> int:
        body = {"word": word_id, "round_id": key, "rating": rating}
        return phone.client.post("/api/words/feedback/", body, format="json").status_code

    assert [rate(phone, "up") for phone in table.phones[:5]] == [204] * 5
    assert rate(table.phones[2], "down") == 204
    rows = WordFeedback.objects.filter(round_id=key)
    assert rows.count() == 5
    assert list(rows.filter(rating="down").values_list("user", flat=True)) == [table.phones[2].user.pk]
    assert rate(late, "down") == 400
    assert rate(Phone("stranger"), "down") == 400
    assert rate(table.host, "down", make_word(category, "Drugo").pk) == 400
    assert rows.count() == 5


def test_admin_sees_a_round_of_only_some_players(table: Table, client: Client) -> None:
    finished_round(table)
    table.phones.pop(3).post("leave")
    table.start(after=table.key())
    table.ready()
    table.vote_out(1)
    table.guess(False)
    boss = make_user("boss", staff=True)
    client.force_login(boss)
    game = table.room().game
    detail = client.get(f"/api/manage/games/{game.pk}/").json()
    assert detail["mode"] == "online"
    assert detail["players"] == ["p0", "p1", "p2", "p3", "p4"]
    assert [[row["name"] for row in r["points"]] for r in detail["rounds"]] == [
        ["p0", "p1", "p2", "p3", "p4"],
        ["p0", "p1", "p2", "p4"],
    ]
    # The owner cannot end an online game from the one-phone endpoint.
    assert table.host.client.post(f"/api/games/{game.key}/finish/").status_code == 400
    assert table.host.client.post(f"/api/games/{uuid.uuid4()}/finish/").status_code == 404
