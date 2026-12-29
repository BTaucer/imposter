"""The host skips a round: everybody sees the word, nobody gets points and nothing is stored."""

import uuid
from typing import Any

import pytest

from apps.categories.models import Category, WordFeedback
from apps.games.models import Round
from apps.rooms.tests.helpers import WORD, Phone, Table

pytestmark = pytest.mark.django_db


def skip(table: Table, ballot: int = 1) -> Any:
    return table.host.do("skip", {"round": table.key(), "ballot": ballot})


def to_result(category: Category, imposters: list[int]) -> Table:
    """Two impostors, one of them caught."""
    imposters[:] = [1, 3]
    table = Table.of(6, category)
    table.settings(category, imposters=2)
    table.start()
    table.ready()
    table.vote_out(1)
    assert table.round()["phase"] == "result"
    return table


def check_skipped(table: Table, imposters: list[int]) -> None:
    for phone in table.phones:
        state = phone.state()
        result = state["round"]["result"]
        assert (state["round"]["phase"], result["skipped"]) == ("board", True)
        assert (result["winner"], result["guessed"]) == (None, None)
        assert result["points"] == [0] * len(table.phones)
        assert (result["word"]["text"], result["imposters"]) == (WORD, imposters)
        assert state["game"]["rounds"] == 0
        assert {player["points"] for player in state["game"]["players"]} == {0}
    assert not Round.objects.exists()


def test_skipped_while_roles_are_shown(table: Table, imposters: list[int]) -> None:
    table.start()
    assert WORD not in str(table.phones[1].state())
    skip(table)
    check_skipped(table, imposters)
    assert table.round()["result"]["ballots"] == []


def test_skipped_during_the_discussion(table: Table, imposters: list[int]) -> None:
    table.start()
    table.ready()
    skip(table)
    check_skipped(table, imposters)
    assert table.round()["discussion_since"] is None


def test_skipped_after_a_ballot(category: Category, imposters: list[int]) -> None:
    table = to_result(category, imposters)
    skip(table, ballot=2)
    check_skipped(table, imposters)
    assert [ballot["out"] for ballot in table.round()["result"]["ballots"]] == [1]


def test_only_the_host_skips(table: Table) -> None:
    table.start()
    body = {"round": table.key(), "ballot": 1}
    assert table.phones[1].refused("skip", body) == "To može samo domaćin."
    assert table.round()["phase"] == "roles"


def test_ignored_while_voting_guessing_and_on_the_board(table: Table) -> None:
    table.start()
    table.ready()
    table.open_voting()
    version = table.room().version
    assert skip(table)["version"] == version
    for voter in range(5):
        table.vote(voter, 0 if voter == 1 else 1)
    version = table.room().version
    state = skip(table, ballot=2)
    assert (state["round"]["phase"], state["version"]) == ("guess", version)
    table.guess(False)
    version = table.room().version
    state = skip(table, ballot=2)
    assert (state["version"], state["round"]["result"]["skipped"]) == (version, False)
    assert Round.objects.count() == 1


def test_late_and_repeated_taps_change_nothing(category: Category, imposters: list[int]) -> None:
    table = to_result(category, imposters)
    key, version = table.key(), table.room().version
    assert skip(table, ballot=1)["version"] == version  # meant for before the ballot
    assert table.host.do("skip", {"round": str(uuid.uuid4()), "ballot": 2})["version"] == version
    version = skip(table, ballot=2)["version"]
    assert skip(table, ballot=2)["version"] == version
    assert table.host.do("discuss", {"round": key, "ballot": 2})["version"] == version
    assert table.host.do("voting", {"round": key, "ballot": 2})["version"] == version

    second = table.start(after=key)["round"]["key"]
    state = table.host.do("skip", {"round": key, "ballot": 1})
    assert (state["round"]["key"], state["round"]["phase"]) == (second, "roles")


def test_play_goes_on_after_a_skipped_round(table: Table) -> None:
    table.start()
    table.ready()
    table.vote_out(1)
    table.guess(False)
    points = [player["points"] for player in table.host.state()["game"]["players"]]
    assert sum(points) > 0
    table.start(after=table.key())
    state = skip(table)
    assert [player["points"] for player in state["game"]["players"]] == points
    assert (state["game"]["rounds"], state["round"]["number"]) == (1, 2)

    state = table.start(after=table.key())
    assert (state["round"]["number"], state["round"]["phase"]) == (2, "roles")
    table.ready()
    table.vote_out(1)
    table.guess(False)
    assert list(Round.objects.order_by("number").values_list("number", flat=True)) == [1, 2]
    state = table.host.do("finish", {"game": table.host.state()["game"]["key"]})
    assert state["game"] is None and state["last_game"] is not None


def test_finishing_right_after_a_skipped_round(table: Table) -> None:
    game = table.start()["game"]["key"]
    skip(table)
    state = table.host.do("finish", {"game": game})
    assert (state["game"], state["round"], state["last_game"]) == (None, None, None)


def test_a_round_dealt_before_an_upgrade(table: Table) -> None:
    table.start()
    room = table.room()
    del room.live["skipped"]
    room.save(update_fields=["live"])
    table.ready()
    table.vote_out(1)
    assert table.guess(False)["round"]["result"]["skipped"] is False
    table.start(after=table.key())
    room = table.room()
    del room.live["skipped"]
    room.save(update_fields=["live"])
    assert skip(table)["round"]["result"]["skipped"] is True


def test_the_host_rates_the_word_of_a_skipped_round(table: Table) -> None:
    table.start()
    key = table.key()
    word = skip(table)["round"]["result"]["word"]["id"]

    def rate(phone: Phone, rating: str, comment: str = "") -> int:
        body = {"word": word, "round_id": key, "rating": rating, "comment": comment}
        return phone.client.post("/api/words/feedback/", body, format="json").status_code

    assert rate(table.host, "up") == 204
    assert rate(table.host, "down", "Preteško") == 204
    assert rate(table.phones[1], "up") == 400  # one opinion for a round that is not stored
    feedback = WordFeedback.objects.get()
    assert (feedback.user, feedback.rating, feedback.comment) == (table.host.user, "down", "Preteško")
