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
    assert (str(game.key), game.game, game.host, game.mode, game.finished_at) == (
        body["game"]["key"], "imposter", user, "single_phone", None,
    )
    assert game.settings == {
        "imposters": 2,
        "hints": True,
        "timer": None,
        "points": {"hit": 1, "first": 1, "allCaught": 1, "civilOut": 2, "hidden": 2, "word": 2},
    }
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
        {"game": {"settings": None}},
        {"game": {"settings": [1]}},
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


CUSTOM = {"hit": 0, "first": 0, "allCaught": 0, "civilOut": 1, "hidden": 5, "word": 0}


def test_a_round_is_scored_with_the_games_points(player: APIClient, word: Word) -> None:
    body = payload(word, game={"settings": {"imposters": 2, "timer": 3, "points": CUSTOM}})
    response = send(player, body)
    # Impostor 0 outlived two civilians and stayed hidden; impostor 3 outlived none.
    assert response.json() == {"points": [7, 0, 0, 0, 0], "winner": "imposters"}
    game = Game.objects.get()
    assert (game.settings["timer"], game.settings["points"], game.settings["hints"]) == (3, CUSTOM, True)

    # A later round that sends other settings is scored by the game's.
    later = next_round(body)
    later["game"] = {**body["game"], "settings": {"imposters": 2}}
    assert send(player, later).json()["points"] == [7, 0, 0, 0, 0]
    assert Game.objects.get().settings["points"] == CUSTOM


def test_a_wrong_setting_is_named(player: APIClient, word: Word) -> None:
    response = send(player, payload(word, game={"settings": {"points": {"hit": 9}}}))
    assert response.status_code == 400
    assert response.json()["extra"] == {"field": "points.hit"}
    assert counts() == [0] * 6


def test_a_round_queued_with_hints_on_is_stored(player: APIClient, word: Word) -> None:
    body = payload(word)
    body["game"] = {"key": body["game"]["key"], "players": list(NAMES), "hints_on": False}
    response = send(player, body)
    assert (response.status_code, response.json()["points"]) == (200, [6, 2, 2, 0, 2])
    settings = Game.objects.get().settings
    assert (settings["imposters"], settings["hints"], settings["timer"]) == (2, False, None)


START = "/api/games/"


def start(client: APIClient, **changes: Any) -> Any:
    return client.post(START, {"key": str(uuid.uuid4()), "game": "guess", "settings": {}, **changes}, format="json")


@pytest.mark.parametrize("game", ["guess", "trio"])
def test_a_game_of_guess_or_trio_is_stored_once(user: User, player: APIClient, game: str) -> None:
    key = str(uuid.uuid4())
    response = start(player, key=key, game=game, settings={"seconds": 120})
    assert response.status_code == 201, response.json()
    body = response.json()
    assert (body["key"], body["game"], body["settings"]["seconds"]) == (key, game, 120)
    stored = Game.objects.get()
    assert (stored.game, stored.host, stored.mode, stored.settings) == (game, user, "single_phone", body["settings"])

    again = start(player, key=key, game=game, settings={"seconds": 30})
    assert (again.status_code, again.json()) == (200, body)
    assert Game.objects.count() == 1
    assert not GamePlayer.objects.exists()

    assert finish(player, key).status_code == 204
    assert Game.objects.get().finished_at is not None


def test_trio_settings_are_completed(player: APIClient) -> None:
    settings = start(player, game="trio", settings={"coins": {"words": [2, 4, 6]}}).json()["settings"]
    assert settings == {
        "seconds": 90, "betting": True, "coins": {"start": 9, "words": [2, 4, 6], "bonus": 3, "maxStake": 10},
    }  # fmt: skip
    assert start(player, game="guess").json()["settings"]["points"] == {"hit": 1, "forbidden": -1, "skip": 0}


def test_a_key_that_is_taken_reveals_nothing(player: APIClient, word: Word) -> None:
    refused = {"message": "Ovu igru nije moguće spremiti.", "extra": {}}
    theirs = start(client_of(make_user("g2"))).json()["key"]
    response = start(player, key=theirs)
    assert (response.status_code, response.json()) == (400, refused)

    mine = start(player).json()["key"]  # a game of Pogađaj
    response = start(player, key=mine, game="trio")
    assert (response.status_code, response.json()) == (400, refused)
    uljez = payload(word)
    send(player, uljez)
    response = start(player, key=uljez["game"]["key"])
    assert (response.status_code, response.json()) == (400, refused)
    # Nor can a round of Uljez go into a game of Pogađaj.
    response = send(player, {**uljez, "game": {**uljez["game"], "key": mine}, "round": next_round(uljez)["round"]})
    assert (response.status_code, response.json()) == (400, REFUSED)
    assert Game.objects.count() == 3


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"settings": {"seconds": 20}}, "seconds"),
        ({"settings": {"points": {"forbidden": 2}}}, "points.forbidden"),
        ({"game": "trio", "settings": {"coins": {"maxStake": 51}}}, "coins.maxStake"),
    ],
)
def test_a_wrong_setting_of_a_new_game_is_named(player: APIClient, changes: dict[str, Any], field: str) -> None:
    response = start(player, **changes)
    assert (response.status_code, response.json()["extra"]) == (400, {"field": field})
    assert not Game.objects.exists()


@pytest.mark.parametrize("changes", [{"game": "imposter"}, {"game": "chess"}, {"key": "nope"}, {"settings": [1]}])
def test_bad_new_games_are_refused(player: APIClient, changes: dict[str, Any]) -> None:
    assert start(player, **changes).status_code == 400
    assert not Game.objects.exists()


def test_starting_a_game_needs_a_sign_in() -> None:
    assert start(APIClient()).status_code == 403
    assert not Game.objects.exists()
