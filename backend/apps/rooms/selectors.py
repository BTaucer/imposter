from datetime import datetime
from typing import Any

from django.db.models import Prefetch, QuerySet
from django.utils import timezone

from apps.games.models import Game
from apps.games.selectors import game_player_list_all_with_points, round_list_all
from apps.rooms import live as rounds
from apps.rooms.models import ACTIVE_STATUSES, Room, RoomMember, RoomQuerySet
from apps.users.models import User


def room_list_all() -> RoomQuerySet:
    """Every room. For finding one by its code, locking and expiry."""
    return Room.objects.all()


def room_list_all_with_members() -> RoomQuerySet:
    """Every room with its host and `present_members`, waiting ones included. For the admin."""
    present = room_member_list_all().filter(status__in=ACTIVE_STATUSES).order_by("joined_at", "pk")
    return (
        room_list_all()
        .select_related("host")
        .prefetch_related(Prefetch("members", queryset=present, to_attr="present_members"))
    )


def room_member_list_all() -> QuerySet[RoomMember]:
    return RoomMember.objects.all()


def room_member_list(*, user: User | None) -> QuerySet[RoomMember]:
    """The user's own memberships."""
    if user is None or not user.is_active:
        return RoomMember.objects.none()
    return room_member_list_all().filter(user=user)


def room_member_current(*, user: User) -> RoomMember | None:
    """The user's place or request in an open room, with the room."""
    return room_member_list(user=user).filter(status__in=ACTIVE_STATUSES).select_related("room").first()


def room_state_get(*, member: RoomMember) -> dict[str, Any]:
    """Everything this member may see of their room. The only place that decides it.

    `member` is pending or accepted, with `member.room` loaded.
    """
    room, user_id = member.room, member.user_id
    rows = list(room_member_list_all().filter(room=room).select_related("user").order_by("joined_at", "pk"))
    accepted = [row for row in rows if row.status == RoomMember.Status.ACCEPTED]
    is_host = room.host_id == user_id
    host = next((row for row in accepted if row.user_id == room.host_id), None)
    state: dict[str, Any] = {
        "version": room.version,
        "server_now": _iso(timezone.now()),
        "code": room.code,
        "me": {"member": member.pk, "status": member.status, "is_host": is_host},
        "host": {"name": host.name if host else "", "away": room.host_away},
        "members": [],
        "requests": [],
        "settings": None,
        "categories": None,
        "last_game": None,
        "game": None,
        "round": None,
    }
    if member.status != RoomMember.Status.ACCEPTED:
        return state

    state["members"] = [
        {
            "id": row.pk,
            "name": row.name,
            "color": row.color,
            "is_host": row.user_id == room.host_id,
            "away": row.away,
        }
        for row in accepted
    ]
    if is_host:
        state["requests"] = [
            {"id": row.pk, "name": row.name, "avatar_url": row.user.avatar_url}
            for row in rows
            if row.status == RoomMember.Status.PENDING
        ]
    state["settings"] = room.settings
    state["categories"] = sorted(room.categories.values_list("pk", flat=True))
    if room.last_game_id is not None:
        players = _players_state(game=room.last_game_id, rows=rows)
        state["last_game"] = {"players": sorted(players, key=lambda player: -player["points"])}
    if room.game_id is not None:
        state["game"] = _game_state(game=room.game, rows=rows)
        if room.live is not None:
            state["round"] = _round_state(live=room.live, user_id=user_id, host_id=room.host_id)
    return state


def _iso(moment: datetime) -> str:
    return moment.isoformat().replace("+00:00", "Z")


def _game_state(*, game: Game, rows: list[RoomMember]) -> dict[str, Any]:
    return {
        "key": str(game.key),
        "settings": game.settings,
        "rounds": round_list_all().filter(game=game).count(),
        "players": _players_state(game=game.pk, rows=rows),
    }


def _players_state(*, game: int, rows: list[RoomMember]) -> list[dict[str, Any]]:
    members = {row.user_id: row for row in rows}
    players = []
    for player in game_player_list_all_with_points(game_id=game):
        row = members.get(player.user_id)
        present = row is not None and row.status == RoomMember.Status.ACCEPTED
        players.append(
            {
                "id": player.pk,
                "member": row.pk if present else None,
                "name": player.name,
                "color": row.color if row is not None and row.color is not None else player.seat % 12,
                "points": player.total_points,
            }
        )
    return players


def _round_state(*, live: rounds.Live, user_id: int, host_id: int | None) -> dict[str, Any]:
    """The word, roles, hints and votes leave this function only as the phase allows."""
    phase = live["phase"]
    seat = rounds.seat_of(live, user_id)
    me = None
    if seat is not None:
        imposter = seat in live["imposters"]
        me = {
            "seat": seat,
            "role": "imposter" if imposter else "civilian",
            "secret": live["hints"].get(str(seat)) if imposter else live["word"],
        }
    last = live["ballots"][-1] if live["ballots"] else None
    result = None
    if phase == rounds.BOARD:
        result = {
            "skipped": live.get("skipped", False),
            "winner": live["winner"],
            "word": {"id": live["word_id"], "text": live["word"]},
            "hints": [live["hints"][str(s)] for s in live["imposters"] if str(s) in live["hints"]],
            "imposters": live["imposters"],
            "guessed": live["guessed"],
            "points": live["points"],
            "ballots": [{"votes": ballot["votes"], "out": ballot["out"]} for ballot in live["ballots"]],
        }
    return {
        "key": live["key"],
        "number": live["number"],
        "phase": phase,
        "players": [{key: player[key] for key in ("player", "name", "color")} for player in live["players"]],
        "me": me,
        "ready": sorted(live["ready"]),
        "voted": sorted(int(voter) for voter in live["votes"]),
        "out": rounds.out_seats(live),
        "ballot": rounds.ballot_number(live),
        "timer": live.get("timer"),
        "discussion_ms": live["discussion_ms"],
        "discussion_since": live["discussion_since"],
        "last_ballot": None
        if last is None
        else {
            "out": last["out"],
            "was_imposter": last["out"] in live["imposters"],
            "counts": [{"seat": s, "votes": n} for s, n in rounds.tally(last["votes"])],
            "tied": last["tied"],
        },
        "judge": rounds.judge_seat(live, host_id) if phase == rounds.GUESS else None,
        "result": result,
    }
