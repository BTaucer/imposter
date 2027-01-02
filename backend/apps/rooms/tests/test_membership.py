import re
from datetime import timedelta
from typing import Any

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.categories.models import Category
from apps.games.models import Game, GamePlayer, Round
from apps.games.services import game_delete
from apps.games.tests.helpers import make_user
from apps.rooms.models import Room, RoomMember
from apps.rooms.services import membership
from apps.rooms.tests.helpers import Phone, Table
from apps.users.services import user_delete

pytestmark = pytest.mark.django_db


def remove(table: Table, phone: Phone) -> Any:
    return table.host.do("members", {"member": phone.membership().pk, "action": "remove"})


def test_create_and_join(category: Category) -> None:
    host = Phone("ana")
    assert host.state() is None
    state = host.do(body={"name": "  Ana  "})
    assert re.fullmatch(r"\d{4}", state["code"])
    assert state["me"] == {"member": state["members"][0]["id"], "status": "accepted", "is_host": True}
    assert state["members"][0] | {"id": 0} == {"id": 0, "name": "Ana", "color": 0, "is_host": True, "away": False}
    assert state["settings"] == {
        "imposters": 1,
        "hints": True,
        "timer": None,
        "points": {"hit": 1, "first": 1, "allCaught": 1, "civilOut": 2, "hidden": 2, "word": 2},
    }
    assert len(state["categories"]) == 2
    assert host.do(body={"name": "Ana"})["code"] == state["code"]  # a second tap
    assert Room.objects.count() == 1

    guest = Phone("ivo")
    assert guest.refused("join/", {"code": "nope", "name": "Ivo"}) == "Nema sobe s tim kodom."
    assert guest.refused("join/", {"code": state["code"], "name": " "}) == "Upiši svoje ime."
    assert "14" in guest.refused("join/", {"code": state["code"], "name": "x" * 15})
    waiting = guest.do("join/", {"code": state["code"], "name": "Ivo"})
    assert waiting["me"]["status"] == "pending"
    assert guest.do("join/", {"code": state["code"], "name": "Ivo"})["version"] == waiting["version"]
    [request] = host.state()["requests"]
    assert request == {"id": waiting["me"]["member"], "name": "Ivo", "avatar_url": ""}
    state = host.do("members", {"member": request["id"], "action": "accept"})
    assert [(m["name"], m["color"]) for m in state["members"]] == [("Ana", 0), ("Ivo", 1)]
    assert state["requests"] == []
    assert guest.state()["requests"] == []
    assert guest.refused(body={"name": "Ivo"}) == membership.IN_ANOTHER_ROOM
    other = Phone("eva").do(body={"name": "Eva"})
    assert guest.refused("join/", {"code": other["code"], "name": "Ivo"}) == membership.IN_ANOTHER_ROOM


def test_a_waiting_request_is_dropped_on_moving_on(category: Category) -> None:
    first, second = Table.of(1, category, "a"), Table.of(1, category, "b")
    guest = Phone("guest")
    first.ask(guest)
    second.ask(guest)
    assert first.host.state()["requests"] == []
    assert len(second.host.state()["requests"]) == 1
    guest.do(body={"name": "G"})
    assert second.host.state()["requests"] == []
    assert RoomMember.objects.filter(user=guest.user, status__in=["pending", "accepted"]).count() == 1


def test_refused_people_may_ask_twice_more(category: Category) -> None:
    table, guest = Table.of(1, category), Phone("guest")
    for _ in range(3):
        member = table.ask(guest)["me"]["member"]
        table.host.do("members", {"member": member, "action": "decline"})
        assert guest.state() is None
    assert guest.refused("join/", {"code": table.code, "name": "G"}) == "Domaćin te ne prima u ovu sobu."


def test_full_room_and_full_queue(category: Category) -> None:
    table = Table.of(12, category)
    assert [m["color"] for m in table.host.state()["members"]] == list(range(12))
    assert Phone("x").refused("join/", {"code": table.code, "name": "x"}) == "Soba je puna."
    remove(table, table.phones.pop())
    for i in range(20):
        table.ask(Phone(f"q{i}"))
    assert "Previše zahtjeva" in Phone("y").refused("join/", {"code": table.code, "name": "y"})


@pytest.mark.parametrize("phase", ["roles", "discuss", "vote", "result", "guess"])
@pytest.mark.parametrize("how", ["leave", "remove", "delete account"])
def test_going_away_mid_round_cancels_it(table: Table, imposters: list[int], phase: str, how: str) -> None:
    table.start()
    if phase != "roles":
        table.ready()
    if phase == "vote":
        table.open_voting()
    elif phase == "result":
        table.vote_out(2)
    elif phase == "guess":
        table.vote_out(1)
    assert table.round()["phase"] == phase

    gone = table.phones[3]
    if how == "leave":
        assert gone.post("leave").status_code == 204
        assert gone.state() is None
    elif how == "remove":
        remove(table, gone)
    else:
        user_delete(user=make_user("boss", staff=True), user_ids=[gone.user.pk])
    state = table.host.state()
    assert state["round"] is None and not Round.objects.exists()
    assert [m["name"] for m in state["members"]] == ["p0", "p1", "p2", "p4"]
    assert [p["member"] is None for p in state["game"]["players"]] == [False, False, False, True, False]
    # The game goes on with the others.
    assert len(table.start()["round"]["players"]) == 4


def test_leaving_after_the_round_keeps_it_and_its_points(table: Table) -> None:
    table.start()
    table.ready()
    table.vote_out(1)
    table.guess(False)
    before = table.host.state()
    table.phones[3].post("leave")
    after = table.host.state()
    assert after["round"] == before["round"]
    assert [p["points"] for p in after["game"]["players"]] == [p["points"] for p in before["game"]["players"]]
    assert Round.objects.count() == 1


def test_a_newcomer_leaving_cancels_nothing(table: Table) -> None:
    table.start()
    late = table.seat(Phone("late"))
    late.post("leave")
    assert table.round()["phase"] == "roles"


def test_fewer_than_three_can_still_finish(table: Table) -> None:
    game = table.start()["game"]["key"]
    for phone in table.phones[2:]:
        phone.post("leave")
    assert table.host.refused("start", {"after": None}) == "Za igru treba barem 3 igrača."
    assert table.host.do("finish", {"game": game})["game"] is None


def test_the_host_passes_to_whoever_is_in_longest_and_the_room_closes(table: Table) -> None:
    table.start()
    for i in range(4):
        table.phones[i].post("leave")
        state = table.phones[i + 1].state()
        assert state["me"]["is_host"] and state["host"]["name"] == f"p{i + 1}"
    pending = Phone("waiting")
    table.ask(pending)
    table.phones[4].post("leave")
    room = Room.objects.get()
    assert room.closed_at is not None and pending.state() is None
    assert Game.objects.get().finished_at is not None
    assert not RoomMember.objects.filter(status__in=["pending", "accepted"]).exists()


def test_claiming_from_a_silent_host(table: Table) -> None:
    other = table.phones[2]
    table.host.seen(59)
    assert other.do("claim")["me"]["is_host"] is False
    table.host.seen(61)
    version = table.room().version
    state = other.state()
    assert state["host"]["away"] is True and state["version"] > version
    state = other.do("claim")
    assert state["me"]["is_host"] is True and state["host"] == {"name": "p2", "away": False}
    assert table.phones[3].do("claim")["me"]["is_host"] is False
    assert table.host.refused("start", {"after": None}) == "To može samo domaćin."


def test_away_and_back_reach_the_others(table: Table) -> None:
    host, sleeper = table.phones[0], table.phones[1]
    version = host.state()["version"]
    assert host.poll(version).status_code == 204
    sleeper.seen(21)
    response = host.poll(version)
    assert response.status_code == 200
    state = response.json()["room"]
    assert [m["away"] for m in state["members"]] == [False, True, False, False, False]
    assert state["host"]["away"] is False
    assert host.poll(state["version"]).status_code == 204
    changed_at = table.room().changed_at

    back = sleeper.state()
    assert back["members"][1]["away"] is False and back["version"] > state["version"]
    assert host.poll(state["version"]).status_code == 200
    assert table.room().changed_at == changed_at  # presence is not activity


def test_an_unchanged_poll_is_cheap(table: Table, django_assert_max_num_queries: Any) -> None:
    table.start()
    host = table.phones[0]
    version = host.state()["version"]
    host.seen(6)  # so that this poll also writes the time
    # Session, user, saving the session with its savepoint (3), and at most 3 of the room's.
    with django_assert_max_num_queries(8):
        assert host.poll(version).status_code == 204
    assert timezone.now() - host.membership().last_seen_at < timedelta(seconds=2)
    written = host.membership().last_seen_at
    assert host.poll(version).status_code == 204
    assert host.membership().last_seen_at == written


def test_state_without_n_plus_one(category: Category) -> None:
    counts = []
    for size, prefix in [(3, "a"), (9, "b")]:
        table = Table.of(size, category, prefix)
        table.ask(Phone(f"{prefix}w1"))
        table.ask(Phone(f"{prefix}w2"))
        table.start()
        table.host.do("finish", {"game": table.host.state()["game"]["key"]})
        table.start()
        table.ready()
        table.vote_out(1)
        with CaptureQueriesContext(connection) as queries:
            table.host.state()
        counts.append(len(queries))
    assert counts[0] == counts[1]


def test_twelve_quiet_hours_close_the_room(table: Table) -> None:
    old = timezone.now() - timedelta(hours=12, minutes=1)
    Room.objects.update(changed_at=old)
    assert table.host.state() is None
    assert Room.objects.get().closed_at is not None
    assert Phone("x").refused("join/", {"code": table.code, "name": "x"}) == "Nema sobe s tim kodom."
    assert table.phones[1].refused("claim") == "Nisi ni u jednoj sobi."
    table.host.do(body={"name": "again"})


def test_codes_are_reused_only_after_closing(category: Category, monkeypatch: pytest.MonkeyPatch) -> None:
    codes = iter(["0007", "0007", "0008", "0007"])
    monkeypatch.setattr(membership, "_new_code", lambda: next(codes))
    one, two = Phone("a"), Phone("b")
    assert one.do(body={"name": "a"})["code"] == "0007"
    assert two.do(body={"name": "b"})["code"] == "0008"
    one.post("leave")
    assert Phone("c").do(body={"name": "c"})["code"] == "0007"


def test_deleting_users_leaves_the_room_working(table: Table) -> None:
    table.start()
    boss = make_user("boss", staff=True)
    owner = table.phones.pop(0)
    user_delete(user=boss, user_ids=[owner.user.pk])  # host and owner of the running game
    state = table.phones[0].state()
    assert state["me"]["is_host"] and state["game"] is None and state["round"] is None
    assert len(state["members"]) == 4 and not Game.objects.exists()
    assert len(table.start()["game"]["players"]) == 4

    user_delete(user=boss, user_ids=[phone.user.pk for phone in table.phones])
    assert Room.objects.get().closed_at is not None


def test_deleting_a_finished_player_keeps_the_game(table: Table) -> None:
    table.start()
    table.ready()
    table.vote_out(1)
    table.guess(False)
    user_delete(user=make_user("boss", staff=True), user_ids=[table.phones[4].user.pk])
    state = table.host.state()
    assert state["round"]["phase"] == "board" and len(state["game"]["players"]) == 5
    assert GamePlayer.objects.get(seat=4).user is None


def test_an_admin_deleting_the_running_game(table: Table) -> None:
    table.start()
    game_delete(user=make_user("boss", staff=True), game_ids=[Game.objects.get().pk])
    state = table.host.state()
    assert state["game"] is None and state["round"] is None
    assert table.start()["round"]["number"] == 1


@pytest.mark.parametrize(
    "path,body,allowed", [("join/", {"code": "x", "name": "x"}, 10), ("", {"name": " "}, 20), ("claim", {}, 120)]
)
def test_limits(path: str, body: dict[str, str], allowed: int) -> None:
    phone = Phone("a")
    for _ in range(allowed):
        assert phone.post(path, body).status_code == 400
    response = phone.post(path, body)
    assert response.status_code == 429 and response["Retry-After"]
    assert response.json()["message"].startswith("Previše")
    assert Phone("b").post(path, body).status_code == 400
    assert phone.client.get("/api/rooms/current/").status_code == 200


def test_join_is_also_limited_by_the_hour(monkeypatch: pytest.MonkeyPatch) -> None:
    from apps.rooms.throttles import JoinPerMinuteThrottle

    monkeypatch.setattr(JoinPerMinuteThrottle, "get_rate", lambda self: "1000/min")
    phone = Phone("a")
    for _ in range(60):
        assert phone.post("join/", {"code": "x", "name": "x"}).status_code == 400
    assert phone.post("join/", {"code": "x", "name": "x"}).status_code == 429
