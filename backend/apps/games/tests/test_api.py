import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any

import pytest
from django.db import connection
from rest_framework.test import APIClient

from apps.categories.models import Word
from apps.games.models import Ballot, Game, GamePlayer, Round, RoundPlayer, Vote
from apps.games.tests.helpers import NAMES, URL, client_of, drawn_word, make_user, next_round, payload
from apps.users.models import User

pytestmark = pytest.mark.django_db

REFUSED = {"message": "Ovu rundu nije moguće spremiti.", "extra": {}}
MODELS = (Game, GamePlayer, Round, RoundPlayer, Ballot, Vote)


@pytest.fixture
def user() -> User:
    return make_user()


@pytest.fixture
def player(user: User) -> APIClient:
    return client_of(user)


@pytest.fixture
def word(user: User) -> Word:
    return drawn_word(user)


def counts() -> list[int]:
    return [model.objects.count() for model in MODELS]


def send(client: APIClient, body: dict[str, Any]) -> Any:
    return client.post(URL, body, format="json")


def finish(client: APIClient, key: str) -> Any:
    return client.post(f"/api/games/{key}/finish/")


def test_first_round_stores_the_game(user: User, player: APIClient, word: Word) -> None:
    body = payload(word, round={"points": [99] * 5, "winner": "civilians"})  # ignored
    response = send(player, body)

    assert response.status_code == 200, response.json()
    assert response.json() == {"points": [6, 2, 2, 0, 2], "winner": "imposters"}
    game = Game.objects.get()
    assert (str(game.key), game.owner, game.mode, game.hints_on, game.imposter_count, game.finished_at) == (
        body["game"]["key"], user, "single_phone", True, 2, None,
    )
    assert list(game.players.order_by("seat").values_list("seat", "name", "user")) == [
        (seat, name, None) for seat, name in enumerate(NAMES)
    ]
    round_ = Round.objects.get()
    assert (str(round_.key), round_.number, round_.word, round_.word_text, round_.word_guessed, round_.winner) == (
        body["round"]["key"], 1, word, "Kruh", None, "imposters",
    )
    rows = round_.players.order_by("player__seat")
    assert list(rows.values_list("is_imposter", "points")) == [
        (True, 6), (False, 2), (False, 2), (True, 0), (False, 2),
    ]
    assert list(round_.ballots.order_by("number").values_list("number", "out__seat")) == [(1, 3), (2, 1), (3, 2)]
    first = Vote.objects.filter(ballot__number=1).order_by("voter__seat")
    assert list(first.values_list("voter__seat", "target__seat"))[:2] == [(0, 1), (1, 3)]
    assert Vote.objects.count() == 5 + 4 + 3


def test_a_round_queued_by_an_earlier_version_is_stored(player: APIClient, word: Word) -> None:
    body = payload(word)
    for ballot in body["round"]["ballots"]:
        ballot["votes"] = [{**vote, "suspect": 11} for vote in ballot["votes"]]
    response = send(player, body)
    assert (response.status_code, response.json()["points"]) == (200, [6, 2, 2, 0, 2])


def test_same_round_again_writes_nothing(player: APIClient, word: Word) -> None:
    body = payload(word)
    first = send(player, body).json()
    stored = counts()
    # The stored result is given, whatever else comes with the key.
    body["round"] |= {"number": 9, "imposters": [1], "ballots": []}
    word.delete()

    response = send(player, body)
    assert (response.status_code, response.json()) == (200, first)
    assert counts() == stored
    assert (Round.objects.get().word, Round.objects.get().word_text) == (None, "Kruh")


def test_later_rounds_late_and_out_of_order(player: APIClient, word: Word) -> None:
    body = payload(word)
    assert send(player, next_round(body, 3)).status_code == 200
    assert finish(player, body["game"]["key"]).status_code == 204
    assert send(player, next_round(body, 1)).status_code == 200
    assert list(Round.objects.order_by("number").values_list("number", flat=True)) == [1, 3]
    assert (Game.objects.count(), GamePlayer.objects.count()) == (1, 5)


def test_a_number_is_used_once(player: APIClient, word: Word) -> None:
    body = payload(word)
    send(player, body)
    stored = counts()
    response = send(player, next_round(body, 1))
    assert (response.status_code, response.json()) == (400, REFUSED)
    assert counts() == stored


@pytest.mark.parametrize(
    "players", [["Ana", "Bruno", "Cvita", "Dino", "Iva"], [NAMES[1], NAMES[0], *NAMES[2:]], [*NAMES, "Fran"]]
)
def test_players_must_match_the_game(player: APIClient, word: Word, players: list[str]) -> None:
    body = payload(word)
    send(player, body)
    other = next_round(body)
    other["game"] = {**body["game"], "players": players}
    if len(players) == 6:  # a sixth player has to vote too, or the round itself is refused
        other["round"] |= {
            "imposters": [0],
            "guessed": False,
            "ballots": [
                {"votes": [{"voter": i, "target": 0 if i else 1} for i in range(6)], "out": 0}
            ],
        }
    stored = counts()
    response = send(player, other)
    assert response.status_code == 400
    assert response.json()["message"] == "Popis igrača ne odgovara ovoj partiji."
    assert counts() == stored


def test_somebody_elses_keys_reveal_nothing(player: APIClient, word: Word) -> None:
    mine = payload(word)
    send(player, mine)
    stored = counts()

    stranger = make_user("g2")
    client, theirs = client_of(stranger), payload(drawn_word(stranger, "Sol"))
    for game_key, round_key in [
        (mine["game"]["key"], theirs["round"]["key"]),  # their game
        (theirs["game"]["key"], mine["round"]["key"]),  # their round
        (mine["game"]["key"], mine["round"]["key"]),  # both
    ]:
        body = {
            "game": {**theirs["game"], "key": game_key},
            "round": {**theirs["round"], "key": round_key},
        }
        response = send(client, body)
        assert (response.status_code, response.json()) == (400, REFUSED)
    assert counts() == stored


def test_own_round_key_under_another_game_is_refused(player: APIClient, word: Word) -> None:
    body = payload(word)
    send(player, body)
    body["game"]["key"] = str(uuid.uuid4())
    assert send(player, body).json() == REFUSED
    assert Game.objects.count() == 1


def test_word_must_have_been_drawn_by_the_user(player: APIClient, word: Word) -> None:
    others = drawn_word(make_user("g2"), "Sol")
    for word_id in (others.pk, 10**9):
        response = send(player, payload(word, round={"word": word_id}))
        assert (response.status_code, response.json()) == (400, REFUSED)
    assert counts() == [0] * 6


def test_impossible_round_is_refused_and_stores_nothing(player: APIClient, word: Word) -> None:
    response = send(player, payload(word, round={"guessed": True}))
    assert response.status_code == 400
    assert response.json()["message"] == "Riječ pogađa samo jedini uljez kad je uhvaćen."
    assert counts() == [0] * 6


@pytest.mark.parametrize(
    "changes",
    [
        {"game": {"key": "nope"}},
        {"game": {"players": ["x" * 41, "b", "c", "d", "e"]}},
        {"game": {"players": [" ", "b", "c", "d", "e"]}},
        {"game": {"players": ["a"] * 13}},
        {"game": {"hints_on": None}},
        {"round": {"number": 0}},
        {"round": {"word": 0}},
        {"round": {"imposters": [-1]}},
        {"round": {"ballots": [{"out": 0}]}},
        {"round": {"ballots": [{"votes": [{"voter": 0, "target": 1}], "out": 1}]}},
    ],
)
def test_bad_input_is_refused(player: APIClient, word: Word, changes: dict[str, Any]) -> None:
    assert send(player, payload(word, **changes)).status_code == 400
    assert counts() == [0] * 6


def test_finish_once_and_only_ones_own(player: APIClient, word: Word) -> None:
    body = payload(word)
    send(player, body)
    key = body["game"]["key"]

    assert finish(client_of(make_user("g2")), key).status_code == 404
    assert finish(player, str(uuid.uuid4())).status_code == 404
    assert Game.objects.get().finished_at is None

    assert finish(player, key).status_code == 204
    finished = Game.objects.get().finished_at
    assert finished is not None
    assert finish(player, key).status_code == 204
    assert Game.objects.get().finished_at == finished


def test_signing_in_is_required(word: Word) -> None:
    assert send(APIClient(), payload(word)).status_code == 403
    assert finish(APIClient(), str(uuid.uuid4())).status_code == 403
    assert not Game.objects.exists()


def test_throttled_after_240_an_hour(player: APIClient, word: Word) -> None:
    body = payload(word)
    for _ in range(240):
        assert send(player, body).status_code == 200
    response = send(player, body)
    assert response.status_code == 429
    assert response.json() == {"message": "Previše rundi u kratkom vremenu. Pokušaj ponovno kasnije.", "extra": {}}
    assert response["Retry-After"]
    # Another user has their own count.
    other = make_user("g2")
    assert send(client_of(other), payload(drawn_word(other, "Sol"))).status_code == 200


@pytest.mark.django_db(transaction=True)
def test_the_same_round_twice_at_once(user: User, word: Word) -> None:
    for i in range(10):
        body, start = payload(word), Barrier(2)

        def post(client: APIClient) -> tuple[int, Any]:
            try:
                start.wait()
                response = send(client, body)
                return response.status_code, response.json()
            finally:
                connection.close()

        with ThreadPoolExecutor(2) as pool:
            answers = list(pool.map(post, [client_of(user), client_of(user)]))
        assert answers == [(200, {"points": [6, 2, 2, 0, 2], "winner": "imposters"})] * 2
        assert counts() == [n * (i + 1) for n in (1, 5, 1, 5, 3, 12)]
