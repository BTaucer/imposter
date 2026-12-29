from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any

import pytest
from django.db import connection

from apps.categories.models import Category
from apps.games.models import Ballot, Game, Round, Vote
from apps.rooms.models import Room, RoomMember
from apps.rooms.services import membership
from apps.rooms.tests.helpers import Phone, Table

pytestmark = pytest.mark.django_db(transaction=True)


def at_once(*calls: Callable[[], Any]) -> list[Any]:
    start = Barrier(len(calls))

    def run(call: Callable[[], Any]) -> Any:
        try:
            start.wait()
            return call()
        finally:
            connection.close()

    with ThreadPoolExecutor(len(calls)) as pool:
        return list(pool.map(run, calls))


def test_the_last_two_votes_close_the_ballot_once(table: Table) -> None:
    for i in range(5):
        table.start(after=None if i == 0 else table.key())
        table.ready()
        table.open_voting()
        for voter in (0, 2, 4):
            table.vote(voter, 1)
        body = {"round": table.key(), "ballot": 1}
        answers = at_once(
            lambda: table.phones[1].post("vote", body | {"target": 0}).status_code,
            lambda: table.phones[3].post("vote", body | {"target": 1}).status_code,
        )
        assert answers == [200, 200]
        live = table.room().live
        assert (live["phase"], len(live["ballots"]), live["votes"]) == ("guess", 1, {})
        table.guess(False)
        assert (Round.objects.count(), Ballot.objects.count(), Vote.objects.count()) == (i + 1, i + 1, 5 * (i + 1))


def test_start_tapped_twice(table: Table) -> None:
    assert at_once(*[lambda: table.host.post("start", {"after": None}).status_code] * 2) == [200, 200]
    assert Game.objects.count() == 1


def test_two_rooms_at_once_get_different_codes(category: Category, monkeypatch: pytest.MonkeyPatch) -> None:
    for i in range(5):
        # Both are offered the same code first.
        offered: dict[str, int] = {}

        def new_code() -> str:
            from threading import current_thread

            name = current_thread().name
            offered[name] = offered.get(name, 0) + 1
            return f"{i}{offered[name]:03d}"

        monkeypatch.setattr(membership, "_new_code", new_code)
        one, two = Phone(f"a{i}"), Phone(f"b{i}")
        answers = at_once(lambda: one.do(body={"name": "a"})["code"], lambda: two.do(body={"name": "b"})["code"])
        assert len(set(answers)) == 2
    assert Room.objects.count() == 10


def test_one_person_joining_two_rooms_at_once(category: Category) -> None:
    one, two = Table.of(1, category, "a"), Table.of(1, category, "b")
    for i in range(5):
        guest = Phone(f"g{i}")
        answers = at_once(
            lambda: guest.post("join/", {"code": one.code, "name": "g"}).status_code,
            lambda: guest.post("join/", {"code": two.code, "name": "g"}).status_code,
        )
        assert answers == [200, 200]
        assert RoomMember.objects.filter(user=guest.user, status="pending").count() == 1


def test_parallel_requests_are_all_counted(category: Category) -> None:
    phone = Phone("a")
    codes = at_once(*[lambda: phone.post("join/", {"code": "x", "name": "x"}).status_code] * 16)
    assert sorted(codes) == [400] * 10 + [429] * 6
