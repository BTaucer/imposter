import uuid
from datetime import datetime, time, timedelta
from typing import Any

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.categories.models import Category, Hint, TrioCard, TrioCardWord, WordDraw, WordFeedback
from apps.categories.tests.helpers import make_word
from apps.games.models import Game
from apps.games.tests.helpers import client_of, drawn_word, make_user
from apps.manage.tests.helpers import play
from apps.rooms.tests.conftest import category, fresh_room_limits, imposters, table  # noqa: F401
from apps.rooms.tests.helpers import Table
from apps.users.models import User

pytestmark = pytest.mark.django_db

STATS = "/api/manage/stats/"


def local(days_ago: int, at: time) -> datetime:
    return timezone.make_aware(datetime.combine(timezone.localdate() - timedelta(days=days_ago), at))


def test_empty_period_has_every_day(api: APIClient) -> None:
    body = api.get(f"{STATS}?days=7").json()
    days = [row["date"] for row in body["per_day"]]
    today = timezone.localdate()
    assert days == [(today - timedelta(days=6 - i)).isoformat() for i in range(7)]
    assert body["per_day"][0] == {
        "date": days[0],
        "draws": {"imposter": 0, "guess": 0, "trio": 0},
        "games": {"imposter": 0, "guess": 0, "trio": 0},
        "rounds": 0,
        "new_users": 0,
        "active_users": 0,
    }
    assert len(api.get(STATS).json()["per_day"]) == 30
    for days in (0, 366, "x"):
        assert api.get(f"{STATS}?days={days}").status_code == 400


def test_numbers(api: APIClient, boss: User, table: Table, django_assert_max_num_queries: Any) -> None:  # noqa: F811
    table.start()  # an online round: five rows, one own
    Category.objects.exclude(name="Sobe").delete()
    food = Category.objects.create(name="Hrana")
    make_word(food, "bare", hints=())
    suggested = make_word(food, "suggested", hints=())
    Hint.objects.create(word=suggested, text="s", status=Hint.Status.SUGGESTED)
    retired = make_word(food, "retired", hints=(), active=False)
    card = TrioCard.objects.create(category=food, active=False)
    for position, word in enumerate(food.words.order_by("pk"), start=1):
        TrioCardWord.objects.create(card=card, position=position, word=word, method="act")
    assert retired.trio_card_words.exists()
    ana = make_user("ana")
    play(client_of(ana), drawn_word(ana, "Kruh"), rounds=2)
    kruh = Category.objects.get(name="Test").words.get()
    WordDraw.objects.create(user=ana, word=kruh, game="guess", created_at=local(0, time(0, 30)))
    WordDraw.objects.create(user=ana, word=kruh, game="trio", created_at=local(1, time(23, 30)))
    WordDraw.objects.create(user=ana, word=kruh, game="trio", created_at=local(40, time(12)))  # before the period
    for game, days_ago in [("guess", 0), ("trio", 1), ("trio", 40)]:
        Game.objects.create(
            key=uuid.uuid4(), game=game, host=ana, mode="single_phone", settings={},
            created_at=local(days_ago, time(12)),
        )
    old = make_user("old")
    User.objects.filter(pk=old.pk).update(created_at=local(40, time(12)))
    WordFeedback.objects.create(word=kruh, user=ana, round_id=uuid.uuid4(), rating="down")
    WordFeedback.objects.create(word=kruh, user=boss, round_id=uuid.uuid4(), rating="up")
    WordFeedback.objects.create(
        word=suggested, user=ana, round_id=uuid.uuid4(), rating="down", created_at=local(40, time(12))
    )

    with django_assert_max_num_queries(30):
        body = api.get(STATS).json()

    users = body["users"]
    # boss, ana, old and the five at the table; ana has a session, and so does the admin and the table.
    assert (users["total"], users["new"], users["active"]) == (8, 7, 6)
    assert users["by_role"] == {"basic": 7, "premium": 0, "admin": 1}
    assert users["signed_in"] == 7
    words = body["words"]
    assert (words["categories"], words["words"], words["active"]) == (3, 5, 4)
    assert words["hints"] == {"initial": 3, "suggested": 1}  # the room word has two, Kruh one
    assert words["forbidden"] == {"initial": 0, "suggested": 0}
    assert (words["without_hint"], words["without_forbidden"]) == (2, 4)
    assert words["trio_cards"] == {"total": 1, "active": 0}
    assert body["draws"] == {"total": 5, "period": 4, "by_game": {"imposter": 2, "guess": 1, "trio": 1}}
    assert body["imposter"] == {
        "games": 2, "rounds": 2, "online_rounds": 0, "civilian_wins": 0, "imposter_wins": 2,
    }
    assert body["games"] == {"imposter": 2, "guess": 1, "trio": 1}
    assert body["rooms"] == {"open": 0, "playing": 1, "members": 5}
    assert body["feedback"] == {"up": 1, "down": 1}

    today, yesterday = body["per_day"][-1], body["per_day"][-2]
    assert today["draws"] == {"imposter": 2, "guess": 1, "trio": 0}
    assert yesterday["draws"] == {"imposter": 0, "guess": 0, "trio": 1}
    assert (today["games"], yesterday["games"]) == (
        {"imposter": 2, "guess": 1, "trio": 0}, {"imposter": 0, "guess": 0, "trio": 1},
    )
    assert (today["rounds"], today["new_users"], today["active_users"]) == (2, 7, 6)
    assert (yesterday["rounds"], yesterday["new_users"], yesterday["active_users"]) == (0, 0, 1)
    assert sum(row["draws"]["trio"] for row in body["per_day"]) == 1

    assert body["top_words"][0] == {"id": kruh.pk, "text": "Kruh", "category": "Test", "draws": 3}
    assert body["top_words"][1]["draws"] == 1
    assert body["worst_words"] == [{"id": kruh.pk, "text": "Kruh", "category": "Test", "up": 1, "down": 1}]
    assert Game.objects.filter(game="imposter").count() == 2  # the room's game is stored when its first round is dealt
