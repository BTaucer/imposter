"""What every room command shares: the lock, the version and who has gone quiet."""

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from functools import partial

from django.db import transaction
from django.utils import timezone

from apps.core.exceptions import ApplicationError
from apps.games.services import game_close
from apps.rooms.events import room_changed_send
from apps.rooms.models import ACTIVE_STATUSES, Room, RoomMember
from apps.rooms.selectors import room_list_all, room_member_current, room_member_list_all
from apps.users.models import User

AWAY_AFTER = timedelta(seconds=20)
CLAIM_AFTER = timedelta(seconds=60)
SEEN_EVERY = timedelta(seconds=5)
EXPIRES_AFTER = timedelta(hours=12)

NOT_IN_A_ROOM = "Nisi ni u jednoj sobi."


def room_lock(*, room_id: int) -> Room:
    """The room's row, locked until the transaction ends. Every change of a room starts here."""
    return room_list_all().select_for_update(of=("self",), no_key=True).get(pk=room_id)


def room_is_expired(*, room: Room) -> bool:
    return room.changed_at < timezone.now() - EXPIRES_AFTER


def presence_sync(*, room: Room) -> bool:
    """Bring the away flags up to date; True if one flipped. The room must be locked."""
    now = timezone.now()
    members = list(room_member_list_all().filter(room=room, status=RoomMember.Status.ACCEPTED))
    flipped = []
    for member in members:
        away = member.last_seen_at < now - AWAY_AFTER
        if member.away != away:
            member.away = away
            flipped.append(member)
    room_member_list_all().bulk_update(flipped, ["away"])
    host_away = host_is_away(room=room, members=members, now=now)
    changed = bool(flipped) or host_away != room.host_away
    room.host_away = host_away
    return changed


def host_is_away(*, room: Room, members: list[RoomMember], now: datetime) -> bool:
    host = next((member for member in members if member.user_id == room.host_id), None)
    return host is None or host.last_seen_at < now - CLAIM_AFTER


def room_version_raise(*, room: Room) -> None:
    """The only place the version goes up. The caller saves the room in the same transaction;
    once that commits, the room's sockets are told (apps/rooms/events.py)."""
    room.version += 1
    transaction.on_commit(partial(room_changed_send, room_id=room.pk, version=room.version))


def room_commit(*, room: Room) -> None:
    """Record a change made by a command: the others are told once it commits."""
    presence_sync(room=room)
    room_version_raise(room=room)
    room.changed_at = timezone.now()
    room.save()


def room_close(*, room: Room) -> None:
    """Close a locked room: everybody is out of it and its game is over."""
    now = timezone.now()
    room_member_list_all().filter(room=room, status__in=ACTIVE_STATUSES).update(
        status=RoomMember.Status.LEFT, updated_at=now
    )
    if room.game_id is not None:
        game_close(game=room.game)
        room.last_game = room.game
        room.game = None
    room.live = None
    room.closed_at = now
    room_version_raise(room=room)
    room.save()


@transaction.atomic
def room_expire(*, room_id: int) -> None:
    room = room_lock(room_id=room_id)
    if room.closed_at is None and room_is_expired(room=room):
        room_close(room=room)


@contextmanager
def room_command(*, user: User, host: bool = False) -> Iterator[tuple[Room, RoomMember]]:
    """The locked room of an accepted member, for one command in one transaction."""
    member = room_member_current(user=user)
    if member is not None and room_is_expired(room=member.room):
        room_expire(room_id=member.room_id)  # committed before the refusal
        member = None
    if member is None:
        raise ApplicationError(NOT_IN_A_ROOM)
    with transaction.atomic():
        room = room_lock(room_id=member.room_id)
        member = room_member_list_all().get(pk=member.pk)
        if room.closed_at is not None or member.status not in ACTIVE_STATUSES:
            raise ApplicationError(NOT_IN_A_ROOM)
        if member.status == RoomMember.Status.PENDING:
            raise ApplicationError("Domaćin te još nije primio.")
        if host and room.host_id != user.pk:
            raise ApplicationError("To može samo domaćin.")
        member.room = room
        member.last_seen_at = timezone.now()
        member.save(update_fields=["last_seen_at", "updated_at"])
        if room.game_id is None:
            room.live = None  # an admin deleted the game under the round
        yield room, member
