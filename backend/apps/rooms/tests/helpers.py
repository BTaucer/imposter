"""A table of signed-in phones. Player 0 hosts, and a player's number is their seat."""

from datetime import timedelta
from typing import Any

from django.utils import timezone
from rest_framework.test import APIClient

from apps.categories.models import Category
from apps.games.tests.helpers import client_of, make_user
from apps.rooms.models import Room, RoomMember
from apps.users.models import User

URL = "/api/rooms/"
WORD = "TajnaRijec"
HINTS = ("hintprvi", "hintdrugi")


class Phone:
    def __init__(self, google_id: str) -> None:
        self.user: User = make_user(google_id)
        self.client: APIClient = client_of(self.user)
        self.name = google_id

    def post(self, path: str = "", body: dict[str, Any] | None = None) -> Any:
        url = URL + (path if path in ("", "join/") else f"current/{path}/")
        return self.client.post(url, body or {}, format="json")

    def do(self, path: str = "", body: dict[str, Any] | None = None) -> Any:
        """A command that must succeed; returns the new state."""
        response = self.post(path, body)
        assert response.status_code == 200, response.json()
        return response.json()

    def refused(self, path: str = "", body: dict[str, Any] | None = None) -> str:
        response = self.post(path, body)
        assert response.status_code == 400, (response.status_code, response.content)
        return response.json()["message"]

    def state(self) -> Any:
        response = self.client.get(f"{URL}current/")
        assert response.status_code == 200, response.content
        return response.json()["room"]

    def poll(self, version: int) -> Any:
        return self.client.get(f"{URL}current/?version={version}")

    def membership(self) -> RoomMember:
        return RoomMember.objects.filter(user=self.user).latest("updated_at")

    def seen(self, seconds_ago: float) -> None:
        moment = timezone.now() - timedelta(seconds=seconds_ago)
        RoomMember.objects.filter(user=self.user).update(last_seen_at=moment)


class Table:
    def __init__(self, phones: list[Phone], code: str) -> None:
        self.phones = phones
        self.code = code

    @classmethod
    def of(cls, size: int, category: Category, prefix: str = "p") -> "Table":
        host = Phone(f"{prefix}0")
        state = host.do(body={"name": host.name})
        table = cls([host], state["code"])
        host.do("settings", {"settings": {"imposters": 1, "hints": True}, "categories": [category.pk]})
        for i in range(1, size):
            table.seat(Phone(f"{prefix}{i}"))
        return table

    def seat(self, phone: Phone) -> Phone:
        """Ask to join and be accepted."""
        member = self.ask(phone)["me"]["member"]
        self.host.do("members", {"member": member, "action": "accept"})
        self.phones.append(phone)
        return phone

    def ask(self, phone: Phone) -> Any:
        return phone.do("join/", {"code": self.code, "name": phone.name})

    @property
    def host(self) -> Phone:
        return self.phones[0]

    def room(self) -> Room:
        return Room.objects.get(code=self.code, closed_at=None)

    def round(self) -> Any:
        return self.host.state()["round"]

    def key(self) -> str:
        return self.room().live["key"]

    def room_live_update(self, **changes: Any) -> None:
        room = self.room()
        room.live.update(changes)
        room.save(update_fields=["live"])

    def settings(self, category: Category, *, imposters: int = 1, hints: bool = True, **more: Any) -> None:
        body = {"settings": {"imposters": imposters, "hints": hints, **more}, "categories": [category.pk]}
        self.host.do("settings", body)

    def start(self, after: str | None = None) -> Any:
        return self.host.do("start", {"after": after})

    def ready(self) -> None:
        for phone in self.phones:
            phone.do("ready", {"round": self.key()})

    def open_voting(self) -> None:
        live = self.room().live
        self.host.do("voting", {"round": live["key"], "ballot": len(live["ballots"]) + 1})

    def vote(self, seat: int, target: int) -> Any:
        live = self.room().live
        body = {"round": live["key"], "ballot": len(live["ballots"]) + 1, "target": target}
        return self.phones[seat].do("vote", body)

    def ballot(self, votes: list[tuple[int, int]]) -> None:
        self.open_voting()
        for voter, target in votes:
            self.vote(voter, target)

    def vote_out(self, seat: int) -> None:
        """Everybody still in votes for `seat`, and `seat` for the next one."""
        live = self.room().live
        out = {ballot["out"] for ballot in live["ballots"]}
        living = [s for s in range(len(live["players"])) if s not in out]
        other = next(s for s in living if s != seat)
        self.ballot([(voter, seat if voter != seat else other) for voter in living])

    def guess(self, guessed: bool, by: int = 0) -> Any:
        return self.phones[by].do("guess", {"round": self.key(), "guessed": guessed})
