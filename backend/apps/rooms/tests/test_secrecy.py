"""What a phone receives, in every phase, for every kind of person."""

import json
from typing import Any

import pytest

from apps.categories.models import Category
from apps.rooms.tests.helpers import HINTS, WORD, Phone, Table

pytestmark = pytest.mark.django_db

ROUND_KEYS = {
    "key", "number", "phase", "players", "me", "ready", "voted", "out", "ballot",
    "timer", "discussion_ms", "discussion_since", "last_ballot", "judge", "result",
}  # fmt: skip


def check(table: Table, imposters: list[int], outsiders: dict[str, Phone]) -> None:
    """Nobody has more than their own secret, however they ask."""
    hints = table.room().live["hints"]
    key = table.key()
    for seat, phone in enumerate(table.phones):
        # A repeated command answers with a state too.
        stale = phone.do("ready", {"round": "00000000-0000-0000-0000-000000000000"})
        for state in (phone.state(), stale):
            text = json.dumps(state)
            round_ = state["round"]
            assert set(round_) == ROUND_KEYS and round_["result"] is None
            assert all(set(player) == {"player", "name", "color"} for player in round_["players"])
            if round_["last_ballot"]:
                assert set(round_["last_ballot"]) == {"out", "was_imposter", "counts", "tied"}
            assert round_["voted"] == sorted(int(s) for s in table.room().live["votes"])
            mine = hints.get(str(seat))
            if seat in imposters:
                assert round_["me"] == {"seat": seat, "role": "imposter", "secret": mine}
                assert WORD not in text
            else:
                assert round_["me"] == {"seat": seat, "role": "civilian", "secret": WORD}
            assert all(hint not in text for hint in HINTS if hint != mine)
            assert '"target"' not in text

    late, waiting, declined = outsiders["late"].state(), outsiders["waiting"].state(), outsiders["declined"].state()
    assert late["round"]["me"] is None and late["round"]["result"] is None
    assert all(secret not in json.dumps(late) for secret in (WORD, *HINTS))
    assert declined is None
    assert waiting["me"]["status"] == "pending"
    assert set(waiting) == {
        "version", "server_now", "code", "me", "host", "members", "requests", "settings", "categories", "last_game",
        "game", "round",
    }  # fmt: skip
    assert waiting["members"] == [] and waiting["requests"] == []
    assert [waiting[k] for k in ("settings", "categories", "last_game", "game", "round")] == [None] * 5
    assert set(waiting["host"]) == {"name", "away"}

    for phone in (*table.phones, *outsiders.values()):
        for path, body in [
            ("vote", {"round": key, "ballot": 1, "target": 11}),
            ("guess", {"round": key, "guessed": True}),
            ("ready", {"round": key}),
        ]:
            response = phone.post(path, body)
            if response.status_code != 200:
                assert set(response.json()) == {"message", "extra"}
                assert all(secret not in response.content.decode() for secret in (WORD, *HINTS))


@pytest.mark.parametrize("seats", [[1], [1, 3]])
def test_nothing_leaks_before_the_board(category: Category, imposters: list[int], seats: list[int]) -> None:
    imposters[:] = seats
    table = Table.of(6, category)
    table.settings(category, imposters=len(seats))
    declined = Phone("declined")
    member = table.ask(declined)["me"]["member"]
    table.host.do("members", {"member": member, "action": "decline"})
    table.start()
    late = table.seat(Phone("late"))
    table.phones.remove(late)
    waiting = Phone("waiting")
    table.ask(waiting)
    outsiders: dict[str, Any] = {"late": late, "waiting": waiting, "declined": declined}

    # `check` itself sends ready for everybody, so look at the roles before it can finish.
    assert table.round()["phase"] == "roles"
    for seat, phone in enumerate(table.phones):
        me = phone.state()["round"]["me"]
        assert (me["role"] == "imposter") == (seat in seats)
    check(table, seats, outsiders)
    assert table.round()["phase"] == "discuss"
    check(table, seats, outsiders)
    table.open_voting()
    table.vote(0, 1)
    table.vote(2, 1)
    check(table, seats, outsiders)
    for voter in (1, 3, 4, 5):
        target = 2 if voter == 1 else 1
        table.vote(voter, target)
    assert table.round()["phase"] == ("guess" if len(seats) == 1 else "result")
    check(table, seats, outsiders)

    if len(seats) == 1:
        table.guess(False)
    else:
        table.vote_out(3)
    result = outsiders["late"].state()["round"]["result"]
    assert (result["word"]["text"], result["imposters"]) == (WORD, seats)
