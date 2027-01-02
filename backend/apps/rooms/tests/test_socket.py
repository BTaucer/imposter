"""The room's WebSocket: who may open it, what it says and that it counts as being there."""

import json
from collections.abc import AsyncIterator, Callable
from typing import Any

import pytest
import pytest_asyncio
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.conf import settings
from django.db import connections

from apps.rooms.consumers import CLOSE_NOT_IN_ROOM
from apps.rooms.models import RoomMember
from apps.rooms.tests.helpers import HINTS, WORD, Phone, Table
from config.asgi import application

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.asyncio]

PATH = "/api/rooms/current/socket/"
ORIGIN = b"http://localhost:3000"


def socket(phone: Phone | None, origin: bytes = ORIGIN, path: str = PATH) -> WebsocketCommunicator:
    headers = [(b"origin", origin), (b"host", b"imposter-backend:8000")]
    if phone is not None:
        session = phone.client.cookies[settings.SESSION_COOKIE_NAME].value
        headers.append((b"cookie", f"{settings.SESSION_COOKIE_NAME}={session}".encode()))
    return WebsocketCommunicator(application, path, headers=headers)


@pytest_asyncio.fixture(autouse=True)
async def close_thread_connections() -> AsyncIterator[None]:
    """The consumer and `sync_to_async` share one thread; its connection must not outlive the test."""
    yield
    await sync_to_async(connections.close_all)()


@pytest_asyncio.fixture
async def opened() -> AsyncIterator[Callable[..., Any]]:
    """Connects and expects the first message; disconnects everything at the end."""
    sockets: list[WebsocketCommunicator] = []

    async def open_(phone: Phone, path: str = PATH) -> tuple[WebsocketCommunicator, Any]:
        communicator = socket(phone, path=path)
        sockets.append(communicator)
        connected, _ = await communicator.connect()
        assert connected
        return communicator, await communicator.receive_json_from()

    yield open_
    for communicator in sockets:
        await communicator.disconnect()


async def refused(communicator: WebsocketCommunicator) -> None:
    connected, _ = await communicator.connect()
    assert not connected
    await communicator.disconnect()


async def test_nobody_signed_out_foreign_or_outside_the_room_gets_in(table: Table) -> None:
    await refused(socket(None))
    await refused(socket(table.host, origin=b"https://evil.example"))
    outsider = await sync_to_async(Phone)("outsider")
    await refused(socket(outsider))
    assert (await sync_to_async(table.phones[4].post)("leave")).status_code == 204
    await refused(socket(table.phones[4]))


async def test_members_hear_of_changes_as_versions(table: Table, opened: Any) -> None:
    host_socket, hello = await opened(table.host)
    version = (await sync_to_async(table.room)()).version
    assert hello == {"type": "changed", "version": version}
    other_socket, _ = await opened(table.phones[2], path=PATH.rstrip("/"))

    await sync_to_async(table.start)()
    version = (await sync_to_async(table.room)()).version
    for communicator in (host_socket, other_socket):
        assert await communicator.receive_json_from() == {"type": "changed", "version": version}


async def test_nothing_secret_travels_on_the_socket(table: Table, imposters: list[int], opened: Any) -> None:
    sockets = [(await opened(phone))[0] for phone in table.phones]
    await sync_to_async(table.start)()
    await sync_to_async(table.ready)()
    await sync_to_async(table.vote_out)(0)
    heard = []
    for communicator in sockets:
        while not await communicator.receive_nothing(timeout=0.05):
            heard.append(await communicator.receive_output())
    assert heard
    for message in heard:
        assert set(json.loads(message["text"])) == {"type", "version"}
        assert WORD not in message["text"] and all(hint not in message["text"] for hint in HINTS)


async def test_someone_waiting_may_listen_and_hears_the_answer(table: Table, opened: Any) -> None:
    newcomer = await sync_to_async(Phone)("newcomer")
    member = (await sync_to_async(table.ask)(newcomer))["me"]["member"]
    communicator, _ = await opened(newcomer)
    await sync_to_async(table.host.do)("members", {"member": member, "action": "decline"})
    assert (await communicator.receive_json_from())["type"] == "changed"
    # The next ping finds them out of the room.
    await communicator.send_json_to({"type": "ping"})
    assert (await communicator.receive_output())["code"] == CLOSE_NOT_IN_ROOM


async def test_a_ping_counts_as_being_there(table: Table, opened: Any) -> None:
    host, sleeper = table.phones[0], table.phones[1]
    communicator, _ = await opened(host)
    await sync_to_async(sleeper.seen)(21)
    await sync_to_async(host.seen)(6)

    # The host's ping notes the host and tells everyone the sleeper is away.
    await communicator.send_json_to({"type": "ping"})
    heard = {message["type"]: message for message in [await communicator.receive_json_from() for _ in range(2)]}
    assert heard["pong"]["version"] == heard["changed"]["version"]
    assert (await sync_to_async(lambda: sleeper.membership().away)()) is True
    state = await sync_to_async(host.state)()
    assert [m["away"] for m in state["members"]] == [False, True, False, False, False]

    # Pings in a burst are not all answered.
    await communicator.send_json_to({"type": "ping"})
    assert await communicator.receive_nothing(timeout=0.1)

    # Connecting is being back.
    sleeper_socket, _ = await opened(sleeper)
    assert (await sync_to_async(lambda: sleeper.membership().away)()) is False
    assert (await communicator.receive_json_from())["type"] == "changed"
    await sleeper_socket.send_to(text_data="not json")
    assert await sleeper_socket.receive_nothing(timeout=0.1)


async def test_a_host_on_the_socket_keeps_the_room_and_a_silent_one_loses_it(table: Table, opened: Any) -> None:
    communicator, _ = await opened(table.host)
    other = table.phones[2]
    await sync_to_async(table.host.seen)(61)
    await communicator.send_json_to({"type": "ping"})
    await communicator.receive_json_from()  # pong
    assert (await sync_to_async(other.do)("claim"))["me"]["is_host"] is False

    await communicator.disconnect()
    await sync_to_async(table.host.seen)(61)
    await sync_to_async(other.state)()  # somebody else notices
    state = await sync_to_async(other.do)("claim")
    assert state["me"]["is_host"] is True
    member = await sync_to_async(RoomMember.objects.get)(pk=state["me"]["member"])
    assert member.status == RoomMember.Status.ACCEPTED
