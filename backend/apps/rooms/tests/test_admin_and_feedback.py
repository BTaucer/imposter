import uuid

import pytest
from django.test import Client

from apps.categories.models import Category, WordFeedback
from apps.categories.tests.helpers import make_word
from apps.games.tests.helpers import make_user
from apps.rooms.tests.helpers import HINTS, WORD, Phone, Table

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


def test_room_admin_shows_no_secrets(table: Table, client: Client) -> None:
    table.start()
    Table.of(2, table.room().categories.get(), "b")
    client.force_login(make_user("boss", staff=True))
    admin = "/api/admin/rooms/room/"
    pk = table.room().pk
    for url in (admin, f"{admin}{pk}/change/"):
        response = client.get(url)
        assert response.status_code == 200
        page = response.content.decode()
        assert table.code in page and "p0, p1, p2, p3, p4" in page and "Playing" in page
        assert all(secret not in page for secret in (WORD, *HINTS, table.key()))
    assert client.get(f"{admin}add/").status_code == 403
    assert client.post(f"{admin}{pk}/change/", {"code": "1111"}).status_code == 403
    assert client.get(f"{admin}{pk}/delete/").status_code == 403


def test_games_admin_with_a_round_of_only_some_players(table: Table, client: Client) -> None:
    finished_round(table)
    table.phones.pop(3).post("leave")
    table.start(after=table.key())
    table.ready()
    table.vote_out(1)
    table.guess(False)
    boss = make_user("boss", staff=True)
    client.force_login(boss)
    game = table.room().game
    page = client.get(f"/api/admin/games/game/{game.pk}/change/").content.decode()
    assert "Online" in page and "Round 2" in page and "<td>5. p4</td>" in page
    # The owner cannot end an online game from the one-phone endpoint.
    assert table.host.client.post(f"/api/games/{game.key}/finish/").status_code == 400
    assert table.host.client.post(f"/api/games/{uuid.uuid4()}/finish/").status_code == 404
