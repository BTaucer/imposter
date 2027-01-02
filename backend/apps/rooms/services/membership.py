"""Getting into a room and out of it, and staying known to be there."""

import secrets

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.categories.policies import CategoryAccess, CategoryPolicy
from apps.categories.selectors import category_list_with_usage
from apps.core.exceptions import ApplicationError
from apps.games.settings_schema import IMPOSTER, settings_default
from apps.rooms import live as rounds
from apps.rooms.models import ACTIVE_STATUSES, Room, RoomMember
from apps.rooms.selectors import room_list_all, room_member_current, room_member_list_all
from apps.rooms.services.common import (
    AWAY_AFTER,
    CLAIM_AFTER,
    EXPIRES_AFTER,
    SEEN_EVERY,
    host_is_away,
    presence_sync,
    room_close,
    room_command,
    room_commit,
    room_expire,
    room_is_expired,
    room_lock,
    room_version_raise,
)
from apps.users.models import User
from apps.users.selectors import user_lock

MAX_MEMBERS = 12
MAX_REQUESTS = 20
MAX_REFUSALS = 2  # how often a refused person may ask again
NAME_LENGTH = 14

NO_SUCH_ROOM = "Nema sobe s tim kodom."
IN_ANOTHER_ROOM = "Već si u drugoj sobi. Najprije izađi iz nje."


def room_poll(*, user: User) -> RoomMember | None:
    """The user's place in a room, after noting that they are here.

    The cheap path reads two times and writes at most once. The room is locked only
    when somebody has gone quiet or come back since the others were last told.
    """
    member = room_member_current(user=user)
    if member is None:
        return None
    room = member.room
    if room_is_expired(room=room):
        room_expire(room_id=room.pk)
        return None

    now = timezone.now()
    if now - member.last_seen_at >= SEEN_EVERY:
        member.last_seen_at = now
        room_member_list_all().filter(pk=member.pk).update(last_seen_at=now)
    if member.status != RoomMember.Status.ACCEPTED:
        return member

    others = list(room_member_list_all().filter(room=room, status=RoomMember.Status.ACCEPTED))
    for other in others:
        if other.pk == member.pk:
            other.last_seen_at = now  # polling right now, whatever was last written
    stale = any(other.away != (other.last_seen_at < now - AWAY_AFTER) for other in others)
    if stale or room.host_away != host_is_away(room=room, members=others, now=now):
        with transaction.atomic():
            room = room_lock(room_id=room.pk)
            room_member_list_all().filter(pk=member.pk).update(last_seen_at=now)
            if room.closed_at is None and presence_sync(room=room):
                room_version_raise(room=room)  # not `changed_at`: nobody did anything
                room.save(update_fields=["version", "host_away", "updated_at"])
        member = room_member_current(user=user)
    return member


def room_close_expired() -> None:
    """Close rooms nobody changed for 12 hours, which also frees their codes."""
    cutoff = timezone.now() - EXPIRES_AFTER
    for room_id in list(room_list_all().open().filter(changed_at__lt=cutoff).values_list("pk", flat=True)):
        room_expire(room_id=room_id)


def _clean_name(name: str) -> str:
    name = name.strip()
    if not name:
        raise ApplicationError("Upiši svoje ime.")
    if len(name) > NAME_LENGTH:
        raise ApplicationError(f"Ime može imati najviše {NAME_LENGTH} znakova.")
    return name


def _lock_own_rooms(*, user: User, also: int | None = None) -> tuple[dict[int, Room], RoomMember | None]:
    """Lock the user, then the rooms involved in moving them, always in the same order."""
    user_lock(user=user)
    current = room_member_current(user=user)
    ids = sorted({i for i in (also, current.room_id if current else None) if i is not None})
    locked = {room_id: room_lock(room_id=room_id) for room_id in ids}
    # Read again: the host may have answered the request while we waited.
    current = room_member_current(user=user)
    if current is not None and current.room_id in locked:
        current.room = locked[current.room_id]
    return locked, current


def _withdraw(*, member: RoomMember) -> None:
    """Drop a request that is still waiting."""
    member.status = RoomMember.Status.LEFT
    member.save(update_fields=["status", "updated_at"])
    room_commit(room=member.room)


def _new_code() -> str:
    return f"{secrets.randbelow(10_000):04d}"


def _room_insert(*, user: User) -> Room:
    for _ in range(100):
        code = _new_code()
        if room_list_all().open().filter(code=code).exists():
            continue
        try:
            with transaction.atomic():  # another request may take the code first
                return Room.objects.create(
                    code=code,
                    host=user,
                    version=secrets.randbelow(10**6) + 1,
                    settings=settings_default(IMPOSTER),
                )
        except IntegrityError:
            continue
    raise ApplicationError("Trenutno nema slobodnih soba. Pokušaj ponovno.")


def room_create(*, user: User, name: str) -> RoomMember:
    """Open a room with the user as its host.

    Asked twice by somebody who is alone in the room they host, it answers with that room.
    """
    name = _clean_name(name)
    room_close_expired()
    with transaction.atomic():
        _, current = _lock_own_rooms(user=user)
        if current is not None and current.status == RoomMember.Status.ACCEPTED:
            alone = not room_member_list_all().filter(room=current.room, status__in=ACTIVE_STATUSES).exclude(
                pk=current.pk
            )
            if current.room.host_id == user.pk and alone:
                return current
            raise ApplicationError(IN_ANOTHER_ROOM)
        if current is not None:
            _withdraw(member=current)

        room = _room_insert(user=user)
        open_categories = [
            category.pk
            for category in category_list_with_usage(user=user)
            if CategoryPolicy.access(user=user, category=category) == CategoryAccess.OPEN
        ]
        room.categories.set(open_categories[:2])  # as on one phone
        return RoomMember.objects.create(
            room=room, user=user, name=name, color=0, status=RoomMember.Status.ACCEPTED
        )


def room_join(*, user: User, code: str, name: str) -> RoomMember:
    """Ask to be let into the room with this code."""
    name = _clean_name(name)
    room_close_expired()
    target = room_list_all().open().filter(code=code.strip()).first()
    if target is None:
        raise ApplicationError(NO_SUCH_ROOM)
    current = room_member_current(user=user)
    if current is not None and current.room_id == target.pk:
        return current

    with transaction.atomic():
        locked, current = _lock_own_rooms(user=user, also=target.pk)
        target = locked[target.pk]
        if target.closed_at is not None:
            raise ApplicationError(NO_SUCH_ROOM)
        if current is not None:
            if current.room_id == target.pk:
                return current
            if current.status == RoomMember.Status.ACCEPTED:
                raise ApplicationError(IN_ANOTHER_ROOM)

        members = room_member_list_all().filter(room=target)
        mine = members.filter(user=user).first()
        if mine is not None and mine.refusals > MAX_REFUSALS:
            raise ApplicationError("Domaćin te ne prima u ovu sobu.")
        if members.filter(status=RoomMember.Status.ACCEPTED).count() >= MAX_MEMBERS:
            raise ApplicationError("Soba je puna.")
        if members.filter(status=RoomMember.Status.PENDING).count() >= MAX_REQUESTS:
            raise ApplicationError("Previše zahtjeva čeka na ovu sobu. Pokušaj kasnije.")

        if current is not None:
            _withdraw(member=current)
        now = timezone.now()
        if mine is None:
            mine = RoomMember.objects.create(room=target, user=user, name=name, status=RoomMember.Status.PENDING)
        else:
            mine.name, mine.status, mine.away = name, RoomMember.Status.PENDING, False
            mine.joined_at = mine.last_seen_at = now
            mine.save()
        mine.room = target
        room_commit(room=target)
        return mine


def _depart(*, room: Room, member: RoomMember, status: str) -> None:
    """Take a member or a request out of a locked room. The caller commits."""
    was_accepted = member.status == RoomMember.Status.ACCEPTED
    member.status = status
    member.save(update_fields=["status", "refusals", "updated_at"])
    if not was_accepted:
        return

    live = room.live
    if live is not None and live["phase"] != rounds.BOARD and rounds.seat_of(live, member.user_id) is not None:
        room.live = None  # the round is cancelled: no points, nothing stored

    rest = room_member_list_all().filter(room=room, status=RoomMember.Status.ACCEPTED).order_by("joined_at", "pk")
    first = rest.first()
    if first is None:
        room_close(room=room)
    elif room.host_id == member.user_id:
        room.host_id = first.user_id


def room_leave(*, user: User) -> None:
    """Leave the room, or withdraw the request. Leaving no room does nothing."""
    with transaction.atomic():
        _, current = _lock_own_rooms(user=user)
        if current is None:
            return
        room = current.room
        _depart(room=room, member=current, status=RoomMember.Status.LEFT)
        if room.closed_at is None:
            room_commit(room=room)


def room_member_decide(*, user: User, member_id: int, action: str) -> RoomMember:
    """The host accepts or declines a request, or removes a member.

    A decision that no longer applies does nothing.
    """
    Status = RoomMember.Status
    with room_command(user=user, host=True) as (room, host):
        members = room_member_list_all().filter(room=room)
        target = members.filter(pk=member_id).first()
        if target is None or target.pk == host.pk:
            return host
        if action == "accept" and target.status == Status.PENDING:
            taken = set(members.filter(status=Status.ACCEPTED).values_list("color", flat=True))
            if len(taken) >= MAX_MEMBERS:
                raise ApplicationError("Soba je puna.")
            if target.color is None or target.color in taken:
                target.color = min(set(range(MAX_MEMBERS)) - taken)
            now = timezone.now()
            target.status, target.joined_at = Status.ACCEPTED, now
            target.away = target.last_seen_at < now - AWAY_AFTER
            target.save()
        elif action == "decline" and target.status == Status.PENDING:
            target.refusals += 1
            _depart(room=room, member=target, status=Status.DECLINED)
        elif action == "remove" and target.status == Status.ACCEPTED:
            target.refusals += 1
            _depart(room=room, member=target, status=Status.REMOVED)
        else:
            return host
        room_commit(room=room)
    return host


def room_claim(*, user: User) -> RoomMember:
    """Take over from a host who has not polled for a minute. Otherwise nothing happens."""
    with room_command(user=user) as (room, member):
        if room.host_id != user.pk:
            host = room_member_list_all().filter(room=room, user=room.host_id).first()
            if host is None or host.last_seen_at < timezone.now() - CLAIM_AFTER:
                room.host = user
                room_commit(room=room)
    return member


def room_forget_users(*, user_ids: list[int]) -> None:
    """Before accounts are deleted: take them out of their rooms so that the rooms go on."""
    touched = set(
        room_member_list_all().filter(user__in=user_ids, status__in=ACTIVE_STATUSES).values_list("room", flat=True)
    ) | set(room_list_all().open().filter(game__host__in=user_ids).values_list("pk", flat=True))
    with transaction.atomic():
        for room_id in sorted(touched):
            room = room_lock(room_id=room_id)
            if room.game_id is not None and room.game.host_id in user_ids:
                room.game, room.live = None, None  # the game is deleted with its host
            leaving = room_member_list_all().filter(room=room, user__in=user_ids, status__in=ACTIVE_STATUSES)
            for member in list(leaving):
                if room.closed_at is None:
                    _depart(room=room, member=member, status=RoomMember.Status.LEFT)
            if room.closed_at is None:
                if room.host_id in user_ids:
                    room.host = None
                room_commit(room=room)
