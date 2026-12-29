import uuid
from typing import Any

import pytest
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import PermissionDenied
from django.test import Client

from apps.categories.models import Word
from apps.games.models import Ballot, Game, GamePlayer, Round, RoundPlayer, Vote
from apps.games.selectors import game_list
from apps.games.services import game_delete, game_finish, game_round_save
from apps.games.tests.helpers import drawn_word, make_user, next_round, payload
from apps.users.models import User
from apps.users.services import user_delete

pytestmark = pytest.mark.django_db

ADMIN = "/api/admin/games/game/"


def play(user: User, word: Word, *, rounds: int = 1, names: list[str] | None = None) -> Game:
    body = payload(word, game={"players": names} if names else {})
    for number in range(1, rounds + 1):
        data = next_round(body, number)
        game, round_ = data["game"], data["round"]
        game_round_save(
            user=user,
            game_key=uuid.UUID(game["key"]),
            player_names=game["players"],
            hints_on=game["hints_on"],
            round_key=uuid.UUID(round_["key"]),
            number=number,
            word_id=round_["word"],
            imposters=round_["imposters"],
            ballots=round_["ballots"],
            guessed=round_["guessed"],
        )
    return Game.objects.get(key=body["game"]["key"])


@pytest.fixture
def boss(client: Client) -> User:
    user = make_user("boss", staff=True)
    client.force_login(user)
    return user


def test_selector_is_scoped_to_the_owner() -> None:
    ana, bruno = make_user("g1"), make_user("g2")
    game = play(ana, drawn_word(ana))
    assert list(game_list(user=ana)) == [game]
    assert not game_list(user=bruno)
    assert not game_list(user=None)


@pytest.mark.parametrize("games", [1, 4])
def test_list_without_n_plus_one(client: Client, boss: User, games: int, django_assert_num_queries: Any) -> None:
    for i in range(games):
        user = make_user(f"u{i}")
        game = play(user, drawn_word(user, f"w{i}"), rounds=2)
    game_finish(user=user, key=game.key)
    # Session, user, two counts, the rows with owners, saving the session (with its savepoint).
    with django_assert_num_queries(8):
        response = client.get(ADMIN)
    rows = response.context["cl"].result_list
    assert [(g.player_count, g.round_count) for g in rows] == [(5, 2)] * games
    assert f"u{games - 1}@example.com".encode() in response.content


@pytest.mark.parametrize("rounds", [1, 4])
def test_detail_without_n_plus_one(
    client: Client, boss: User, rounds: int, django_assert_num_queries: Any
) -> None:
    user = make_user("g1")
    game = play(user, drawn_word(user), rounds=rounds, names=["<b>Ana</b>", "Bruno", "Cvita", "Dino", "Ema"])
    ContentType.objects.clear_cache()  # otherwise looked up only by the first test that asks
    # Session, user, the game, its players, rounds, their players, ballots, votes, content type,
    # saving the session (with its savepoint).
    with django_assert_num_queries(12):
        response = client.get(f"{ADMIN}{game.pk}/change/")
    page = response.content.decode()
    assert f"<tr><td>1. &lt;b&gt;Ana&lt;/b&gt;</td><td>{6 * rounds}</td></tr>" in page
    assert "<b>Ana</b>" not in page  # typed names are escaped
    assert f"Round {rounds}: Kruh" in page
    assert "Impostors: 1. &lt;b&gt;Ana&lt;/b&gt;, 4. Dino. Winner: Impostors." in page
    assert "<strong>Ballot 1</strong>, out: 4. Dino" in page
    assert "<td>2. Bruno</td><td>4. Dino</td></tr>" in page
    assert "<td>4. Dino</td><td>Impostor</td><td>0</td>" in page


def test_read_only_but_can_delete(client: Client, boss: User) -> None:
    user = make_user("g1")
    one, two = play(user, drawn_word(user)), play(user, drawn_word(user, "Sol"))
    assert client.get(f"{ADMIN}add/").status_code == 403
    assert client.get(f"{ADMIN}abc/change/").status_code == 302  # "doesn't exist"
    assert client.post(f"{ADMIN}{one.pk}/change/", {"mode": "online"}).status_code == 403
    assert client.get(f"{ADMIN}{one.pk}/delete/").status_code == 200
    assert client.post(f"{ADMIN}{one.pk}/delete/", {"post": "yes"}).status_code == 302
    action = {"action": "delete_selected", "post": "yes", "_selected_action": [two.pk]}
    assert client.post(ADMIN, action).status_code == 302
    assert [m.objects.count() for m in (Game, GamePlayer, Round, RoundPlayer, Ballot, Vote)] == [0] * 6


def test_only_admins_delete() -> None:
    user = make_user("g1")
    game = play(user, drawn_word(user))
    with pytest.raises(PermissionDenied):
        game_delete(user=user, game_ids=[game.pk])
    assert Game.objects.exists()


def test_deleting_a_user_deletes_own_games_and_unlinks_from_others(client: Client, boss: User) -> None:
    ana, bruno = make_user("g1"), make_user("g2")
    own, others = play(ana, drawn_word(ana)), play(bruno, drawn_word(bruno, "Sol"))
    GamePlayer.objects.filter(game=others, seat=1).update(user=ana)  # as an online game will

    user_delete(user=boss, user_ids=[ana.pk])

    assert list(Game.objects.all()) == [others]
    assert not Game.objects.filter(pk=own.pk).exists()
    seat = GamePlayer.objects.get(game=others, seat=1)
    assert (seat.user, seat.name) == (None, "Bruno")
    assert Round.objects.count() == 1


def test_the_admin_can_delete_a_user_with_games(client: Client, boss: User) -> None:
    ana = make_user("g1")
    play(ana, drawn_word(ana))
    assert client.post(f"/api/admin/users/user/{ana.pk}/delete/", {"post": "yes"}).status_code == 302
    assert not Game.objects.exists()
    assert not User.objects.filter(pk=ana.pk).exists()
