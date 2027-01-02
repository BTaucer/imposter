import json
import uuid
from pathlib import Path
from typing import Any

import pytest

from apps.categories.models import Category, WordDraw
from apps.categories.services import word_draw
from apps.categories.tests.helpers import make_word
from apps.games.models import Ballot, Game, GamePlayer, Round, RoundPlayer, Vote
from apps.rooms.services import play
from apps.rooms.tests.helpers import HINTS, WORD, Phone, Table

pytestmark = pytest.mark.django_db

CASES = json.loads((Path(__file__).resolve().parents[4] / "docs" / "scoring-cases.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_scoring_cases_played_online(
    case: dict[str, Any], category: Category, imposters: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    imposters[:] = case["imposters"]
    table = Table.of(case["players"], category)
    table.settings(category, imposters=len(case["imposters"]))
    table.start()
    table.ready()
    for ballot in case["ballots"]:
        monkeypatch.setattr(play, "_break_tie", lambda tied, out=ballot["out"]: out)
        table.ballot([(v["voter"], v["target"]) for v in ballot["votes"]])
    if case["guessed"] is not None:
        assert table.round()["phase"] == "guess"
        judge = table.round()["judge"]
        table.guess(case["guessed"], by=judge)

    round_ = table.round()
    assert round_["phase"] == "board"
    assert (round_["result"]["winner"], round_["result"]["points"]) == (case["winner"], case["points"])
    assert [(b["out"], b["votes"]) for b in round_["result"]["ballots"]] == [
        (b["out"], sorted(b["votes"], key=lambda v: v["voter"])) for b in case["ballots"]
    ]
    stored = Round.objects.get()
    assert (stored.winner, stored.word_guessed, stored.word_text) == (case["winner"], case["guessed"], WORD)
    assert list(stored.players.order_by("player__seat").values_list("points", flat=True)) == case["points"]
    assert [p["points"] for p in table.host.state()["game"]["players"]] == case["points"]
    assert Ballot.objects.count() == len(case["ballots"])
    assert Vote.objects.count() == sum(len(b["votes"]) for b in case["ballots"])


def test_one_impostor_is_caught_and_guesses(table: Table, imposters: list[int]) -> None:
    state = table.start()
    round_ = state["round"]
    assert (round_["phase"], round_["number"], round_["ballot"], state["game"]["rounds"]) == ("roles", 1, 1, 0)
    assert round_["me"] == {"seat": 0, "role": "civilian", "secret": WORD}
    mine = table.phones[1].state()["round"]["me"]
    assert (mine["role"], mine["secret"] in HINTS) == ("imposter", True)
    game = Game.objects.get()
    assert (game.game, game.mode, game.host, game.settings["imposters"], game.settings["hints"]) == (
        "imposter", "online", table.host.user, 1, True,
    )
    assert [p.user for p in game.players.order_by("seat")] == [phone.user for phone in table.phones]
    draws = WordDraw.objects.order_by("user__google_id")
    assert [(draw.user, draw.own) for draw in draws] == [(p.user, p is table.host) for p in table.phones]

    table.ready()
    assert table.round()["phase"] == "discuss"
    assert table.round()["discussion_since"] is not None
    table.open_voting()
    assert table.round()["discussion_since"] is None
    assert table.vote(0, 1)["round"]["voted"] == [0]
    for seat, target in [(1, 0), (2, 1), (3, 1), (4, 1)]:
        table.vote(seat, target)

    round_ = table.round()
    assert (round_["phase"], round_["judge"], round_["out"], round_["result"]) == ("guess", 0, [1], None)
    assert round_["last_ballot"] == {
        "out": 1,
        "was_imposter": True,
        "counts": [{"seat": 1, "votes": 4}, {"seat": 0, "votes": 1}],
        "tied": [],
    }
    assert not Round.objects.exists()
    assert table.phones[2].refused("guess", {"round": table.key(), "guessed": True}) == "Presudu upisuje drugi igrač."

    state = table.guess(True)
    result = state["round"]["result"]
    assert (state["round"]["phase"], result["winner"], result["guessed"]) == ("board", "civilians", True)
    assert (result["word"]["text"], result["imposters"]) == (WORD, [1])
    assert len(result["hints"]) == 1
    assert state["game"]["rounds"] == 1
    assert Round.objects.count() == 1


def test_the_host_as_impostor_does_not_judge(table: Table, imposters: list[int]) -> None:
    imposters[:] = [0]
    table.start()
    table.ready()
    table.vote_out(0)
    assert table.round()["judge"] == 1
    assert table.host.refused("guess", {"round": table.key(), "guessed": True}) == "Presudu upisuje drugi igrač."
    assert table.guess(False, by=1)["round"]["phase"] == "board"


def test_two_impostors_get_different_hints_and_can_win(category: Category, imposters: list[int]) -> None:
    imposters[:] = [1, 3]
    table = Table.of(6, category)
    table.settings(category, imposters=2)
    table.start()
    hints = {table.phones[seat].state()["round"]["me"]["secret"] for seat in imposters}
    assert hints == set(HINTS)
    table.ready()
    table.open_voting()
    for voter in range(6):
        table.vote(voter, 0 if voter else 2)
    round_ = table.round()
    assert (round_["phase"], round_["ballot"]) == ("result", 2)
    # Voted out: looks on, does not vote.
    table.open_voting()
    body = {"round": table.key(), "ballot": 2, "target": 1}
    assert table.host.refused("vote", body) == "Izbačen si i više ne glasaš."
    for voter, target in [(1, 2), (2, 4), (3, 2), (4, 2), (5, 2)]:
        table.vote(voter, target)
    round_ = table.round()
    assert (round_["phase"], round_["result"]["winner"]) == ("board", "imposters")


def test_two_impostors_caught_leave_nothing_to_guess(category: Category, imposters: list[int]) -> None:
    imposters[:] = [1, 3]
    table = Table.of(5, category)
    table.settings(category, imposters=2, hints=False)
    table.start()
    assert table.phones[1].state()["round"]["me"]["secret"] is None
    table.ready()
    table.vote_out(1)
    table.vote_out(3)
    result = table.round()["result"]
    assert (result["winner"], result["guessed"], result["hints"]) == ("civilians", None, [])


def test_too_many_impostors_are_lowered(category: Category, monkeypatch: pytest.MonkeyPatch) -> None:
    table = Table.of(4, category)
    table.settings(category, imposters=3)
    table.start()
    assert len(table.room().live["imposters"]) == 1
    assert table.host.state()["settings"]["imposters"] == 3


def test_a_tie_is_broken_at_random(table: Table) -> None:
    assert {play._break_tie([2, 3]) for _ in range(200)} == {2, 3}
    table.start()
    table.ready()
    table.ballot([(0, 2), (1, 2), (2, 3), (3, 4), (4, 3)])
    last = table.round()["last_ballot"]
    assert last["tied"] == [2, 3] and last["out"] in (2, 3)


def test_next_round_and_finish(table: Table, category: Category) -> None:
    state = table.start()
    game, first = state["game"]["key"], state["round"]["key"]
    # Not over yet: neither another round nor the end of the game.
    assert table.start(after=None)["round"]["key"] == first
    assert table.start(after=first)["round"]["key"] == first
    assert table.host.do("finish", {"game": game})["game"] is not None
    table.ready()
    table.vote_out(1)
    table.guess(False)

    assert table.start(after=None)["round"]["key"] == first  # a late tap on "start"
    state = table.start(after=first)
    second = state["round"]["key"]
    assert (state["round"]["number"], state["game"]["rounds"], second != first) == (2, 1, True)
    assert table.start(after=first)["round"]["key"] == second
    table.ready()
    table.vote_out(2)
    table.vote_out(3)
    table.vote_out(4)
    assert table.round()["result"]["winner"] == "imposters"

    assert table.host.do("finish", {"game": str(uuid.uuid4())})["game"] is not None
    state = table.host.do("finish", {"game": game})
    assert (state["game"], state["round"]) == (None, None)
    points = [p["points"] for p in state["last_game"]["players"]]
    assert points == sorted(points, reverse=True) and sum(points) > 0
    assert Game.objects.get().finished_at is not None
    assert table.host.do("finish", {"game": game}) | {"server_now": ""} == state | {"server_now": ""}
    assert table.start(after=second)["game"] is None

    again = table.start()
    assert again["game"]["key"] != game
    assert [p["points"] for p in again["game"]["players"]] == [0] * 5


def test_repeated_and_late_commands_change_nothing(table: Table) -> None:
    table.start()
    key = table.key()
    table.host.do("ready", {"round": key})
    version = table.room().version
    assert table.host.do("ready", {"round": key})["version"] == version
    assert table.host.do("ready", {"round": str(uuid.uuid4())})["version"] == version
    assert table.host.do("voting", {"round": key, "ballot": 1})["round"]["phase"] == "roles"
    assert table.host.do("discuss", {"round": key, "ballot": 2})["round"]["phase"] == "roles"

    assert table.host.do("discuss", {"round": key, "ballot": 1})["round"]["phase"] == "discuss"
    table.open_voting()
    table.vote(0, 1)
    version = table.room().version
    assert table.vote(0, 2)["version"] == version  # one vote each, the first one
    assert table.room().live["votes"] == {"0": 1}
    late = {"round": key, "ballot": 2, "target": 1}
    assert table.phones[2].do("vote", late)["version"] == version
    assert table.host.do("guess", {"round": key, "guessed": True})["version"] == version
    assert table.host.do("vote", {**late, "ballot": 1, "target": 9})["version"] == version  # voted already
    body = {"round": key, "ballot": 1, "target": 1}
    assert table.phones[1].refused("vote", body).startswith("Glasati se može")


def test_a_round_goes_on_through_an_upgrade(category: Category, imposters: list[int]) -> None:
    """Votes stored and sent by the previous version, which also asked for a second suspect."""
    imposters[:] = [1, 3]
    table = Table.of(5, category)
    table.settings(category, imposters=2)
    table.start()
    table.ready()
    table.open_voting()
    room = table.room()
    room.live["votes"] = {"0": [1, 3], "1": [0, None]}
    room.save(update_fields=["live"])
    for voter in (2, 3, 4):
        table.phones[voter].do("vote", {"round": table.key(), "ballot": 1, "target": 1, "suspect": voter})
    assert table.room().live["ballots"][0]["votes"] == [
        {"voter": voter, "target": 0 if voter == 1 else 1} for voter in range(5)
    ]
    assert (table.round()["phase"], table.round()["out"]) == ("result", [1])


def test_who_may_do_what(table: Table, category: Category) -> None:
    other = table.phones[1]
    for path, body in [
        ("start", {"after": None}),
        ("settings", {"settings": {"imposters": 1, "hints": True}, "categories": []}),
        ("members", {"member": 1, "action": "remove"}),
        ("discuss", {"round": str(uuid.uuid4()), "ballot": 1}),
        ("voting", {"round": str(uuid.uuid4()), "ballot": 1}),
        ("skip", {"round": str(uuid.uuid4()), "ballot": 1}),
        ("finish", {"game": str(uuid.uuid4())}),
    ]:
        assert other.refused(path, body) == "To može samo domaćin."
    stranger = Phone("stranger")
    assert stranger.refused("claim") == "Nisi ni u jednoj sobi."
    table.ask(stranger)
    assert stranger.refused("claim") == "Domaćin te još nije primio."
    assert stranger.post("leave").status_code == 204
    assert stranger.post("leave").status_code == 204

    table.start()
    late = table.seat(Phone("late"))
    assert late.state()["round"]["me"] is None
    assert late.refused("ready", {"round": table.key()}) == "Ne sudjeluješ u ovoj rundi."
    assert Phone("anon").client.__class__().get("/api/rooms/current/").status_code == 403


def test_start_needs_three_players_and_a_category(category: Category) -> None:
    table = Table.of(2, category)
    assert table.host.refused("start", {"after": None}) == "Za igru treba barem 3 igrača."
    table.seat(Phone("third"))
    table.host.do("settings", {"settings": {"imposters": 1, "hints": True}, "categories": []})
    assert table.host.refused("start", {"after": None}) == "Za igru odaberi barem jednu kategoriju."
    assert not Game.objects.exists() and not GamePlayer.objects.exists() and not RoundPlayer.objects.exists()


def test_a_game_has_at_most_twelve_seats(table: Table) -> None:
    table.start()
    for i in range(5, 12):
        table.seat(Phone(f"p{i}"))
    table.host.do("members", {"member": table.phones[1].membership().pk, "action": "remove"})
    table.phones.pop(1)
    table.start()  # eleven players, twelve seats
    assert GamePlayer.objects.count() == 12
    table.host.do("members", {"member": table.phones[1].membership().pk, "action": "remove"})
    table.phones.pop(1)
    table.seat(Phone("thirteenth"))
    assert "najviše 12 igrača" in table.host.refused("start", {"after": None})
    state = table.host.do("finish", {"game": str(Game.objects.get().key)})
    assert state["last_game"] is None  # nothing was ever stored
    assert len(table.start()["game"]["players"]) == 11


def _word_of_next_round(table: Table) -> str:
    table.start(None if table.room().live is None else table.key())
    return table.room().live["word"]


def test_word_that_any_player_has_had_comes_last(table: Table, category: Category) -> None:
    make_word(category, "Nova")
    old = category.words.get(text=WORD)
    WordDraw.objects.create(user=table.phones[3].user, word=old)
    assert _word_of_next_round(table) == "Nova"


def test_word_is_not_repeated_when_another_player_hosts(table: Table, category: Category) -> None:
    make_word(category, "Nova")
    first = _word_of_next_round(table)
    for phone in table.phones:
        phone.post("leave")

    again = Table([table.phones[1]], table.phones[1].do(body={"name": "p1"})["code"])
    again.settings(category)
    for phone in (table.phones[2], Phone("new"), Phone("newer")):
        again.seat(phone)
    assert _word_of_next_round(again) != first


def test_round_counts_only_against_the_hosts_limit(table: Table, category: Category) -> None:
    Category.objects.filter(pk=category.pk).update(daily_limit=1)
    table.start()
    words_left = [
        next(c["words_left"] for c in phone.client.get("/api/categories/").json() if c["id"] == category.pk)
        for phone in table.phones
    ]
    assert words_left == [0, 1, 1, 1, 1]


def test_players_limits_do_not_stop_the_host(table: Table, category: Category) -> None:
    Category.objects.filter(pk=category.pk).update(daily_limit=1)
    word_draw(user=table.phones[1].user, category_ids=[category.pk])
    assert table.start()["round"]["phase"] == "roles"
