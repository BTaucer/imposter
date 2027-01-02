"""Settings, rounds and voting. The rules are docs/online.md and docs/scoring.md."""

import secrets
import uuid
from typing import Any

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.categories.selectors import category_list, word_list_all
from apps.categories.services import word_draw
from apps.core.exceptions import ApplicationError
from apps.games.scoring import MIN_PLAYERS, max_imposters, score_round, winner_of
from apps.games.selectors import game_player_list_all, round_list_all
from apps.games.services import game_close, game_online_create, game_players_join, round_store
from apps.games.settings_schema import IMPOSTER, settings_complete
from apps.rooms import live as rounds
from apps.rooms.models import Room, RoomMember
from apps.rooms.selectors import room_member_list_all
from apps.rooms.services.common import room_command, room_commit
from apps.users.models import User

_random = secrets.SystemRandom()


def _pick_imposters(players: int, count: int) -> list[int]:
    return sorted(_random.sample(range(players), count))


def _break_tie(tied: list[int]) -> int:
    return secrets.choice(tied)


def _between_rounds(room: Room) -> bool:
    return room.live is None or room.live["phase"] == rounds.BOARD


def _running(room: Room, round_key: uuid.UUID, *phases: str) -> rounds.Live | None:
    """The live round, if the command is still about it; None for a late or repeated one."""
    live = room.live
    if live is None or live["key"] != str(round_key) or live["phase"] not in phases:
        return None
    return live


def _own_seat(live: rounds.Live, user: User) -> int:
    seat = rounds.seat_of(live, user.pk)
    if seat is None:
        raise ApplicationError("Ne sudjeluješ u ovoj rundi.")
    return seat


def room_settings_set(
    *, user: User, settings: dict[str, Any] | None = None, category_ids: list[int] | None = None
) -> RoomMember:
    """Choose how the next round is played. Ignored while a round is running.

    `settings` are Uljez's, partial ones allowed: what is left out stays as it was. None leaves the
    settings, or the categories, as they are. A game's rounds are all played with its own copy of the
    settings, so settings that differ from it end the game going on, as "finish" does; the next
    round starts a new one.
    """
    with room_command(user=user, host=True) as (room, member):
        if settings is not None:
            settings = settings_complete(IMPOSTER, _merged(room.settings, settings))
        if _between_rounds(room):
            if settings is not None:
                room.settings = settings
                if room.game_id is not None and room.game.settings != settings:
                    _game_end(room=room)
            if category_ids is not None:
                room.categories.set(category_list(user=user).filter(pk__in=category_ids))
            room_commit(room=room)
    return member


def _merged(old: dict[str, Any], new: dict[str, Any]) -> dict[str, Any]:
    """`new` over `old`, group by group. A value that is not a group replaces the old one."""
    merged = dict(old)
    for key, value in new.items():
        if isinstance(value, dict) and isinstance(old.get(key), dict):
            merged[key] = _merged(old[key], value)
        else:
            merged[key] = value
    return merged


def room_start(*, user: User, after: uuid.UUID | None) -> RoomMember:
    """Deal the first round, or the one after `after`."""
    with room_command(user=user, host=True) as (room, member):
        live = room.live
        previous = None if after is None else str(after)
        if live is None:
            if previous is not None:
                return member
        elif live["phase"] != rounds.BOARD or live["key"] != previous:
            return member

        members = list(
            room_member_list_all()
            .filter(room=room, status=RoomMember.Status.ACCEPTED)
            .select_related("user")
            .order_by("joined_at", "pk")
        )
        count = len(members)
        if count < MIN_PLAYERS:
            raise ApplicationError(f"Za igru treba barem {MIN_PLAYERS} igrača.")
        settings = room.settings
        imposter_count = min(settings["imposters"], max_imposters(count))
        word = word_draw(
            user=user,
            category_ids=list(room.categories.values_list("pk", flat=True)),
            others=[m.user for m in members if m.user_id != user.pk],
        )

        if room.game_id is None:
            room.game = game_online_create(host=user, settings=settings)
        players = game_players_join(game=room.game, people=[(m.user_id, m.name) for m in members])
        colors = {m.user_id: m.color for m in members}
        imposters = _pick_imposters(count, imposter_count)
        hints = [hint.text for hint in word.initial_hints]  # already in a random order
        stored = round_list_all().filter(game=room.game).order_by("-number").values_list("number", flat=True)
        room.live = {
            "key": str(uuid.uuid4()),
            "number": (stored.first() or 0) + 1,
            "word_id": word.pk,
            "word": word.text,
            "phase": rounds.ROLES,
            "players": [
                {"player": p.pk, "user": p.user_id, "name": p.name, "color": colors[p.user_id]} for p in players
            ],
            "imposters": imposters,
            "hints": (
                {str(seat): hints[i % len(hints)] for i, seat in enumerate(imposters)} if settings["hints"] else {}
            ),
            "timer": settings["timer"],
            "ready": [],
            "votes": {},
            "ballots": [],
            "discussion_ms": 0,
            "discussion_since": None,
            "guessed": None,
            "winner": None,
            "points": None,
            "skipped": False,
        }
        room_commit(room=room)
    return member


def _discussion_start(live: rounds.Live) -> None:
    """With a timer, each discussion has the whole time again, as on one phone."""
    if live.get("timer") is not None:
        live["discussion_ms"] = 0
    live["phase"] = rounds.DISCUSS
    live["discussion_since"] = timezone.now().isoformat().replace("+00:00", "Z")


def _discussion_stop(live: rounds.Live) -> None:
    since = live["discussion_since"]
    if since is not None:
        passed = timezone.now() - parse_datetime(since)
        live["discussion_ms"] += max(0, int(passed.total_seconds() * 1000))
        live["discussion_since"] = None


def room_ready(*, user: User, round_key: uuid.UUID) -> RoomMember:
    """The player has seen their role. The last one starts the discussion."""
    with room_command(user=user) as (room, member):
        live = _running(room, round_key, rounds.ROLES)
        if live is not None:
            seat = _own_seat(live, user)
            if seat not in live["ready"]:
                live["ready"].append(seat)
                if len(live["ready"]) == len(live["players"]):
                    _discussion_start(live)
                room_commit(room=room)
    return member


def room_discuss(*, user: User, round_key: uuid.UUID, ballot: int) -> RoomMember:
    with room_command(user=user, host=True) as (room, member):
        live = _running(room, round_key, rounds.ROLES, rounds.RESULT)
        if live is not None and ballot == rounds.ballot_number(live):
            _discussion_start(live)
            room_commit(room=room)
    return member


def room_voting_open(*, user: User, round_key: uuid.UUID, ballot: int) -> RoomMember:
    with room_command(user=user, host=True) as (room, member):
        live = _running(room, round_key, rounds.DISCUSS, rounds.RESULT)
        if live is not None and ballot == rounds.ballot_number(live):
            _discussion_stop(live)
            live["phase"] = rounds.VOTE
            room_commit(room=room)
    return member


def room_skip(*, user: User, round_key: uuid.UUID, ballot: int) -> RoomMember:
    """End the round without a winner, for example because of a bad word. It gives no points and is not stored."""
    with room_command(user=user, host=True) as (room, member):
        live = _running(room, round_key, rounds.ROLES, rounds.DISCUSS, rounds.RESULT)
        if live is not None and ballot == rounds.ballot_number(live):
            _discussion_stop(live)
            live.update(phase=rounds.BOARD, skipped=True, points=[0] * len(live["players"]))
            room_commit(room=room)
    return member


def room_vote(*, user: User, round_key: uuid.UUID, ballot: int, target: int) -> RoomMember:
    """One secret vote. The last one closes the ballot, which the room lock lets happen once."""
    with room_command(user=user) as (room, member):
        live = _running(room, round_key, rounds.VOTE)
        if live is None or ballot != rounds.ballot_number(live):
            return member
        seat = _own_seat(live, user)
        living = rounds.living_seats(live)
        if seat not in living:
            raise ApplicationError("Izbačen si i više ne glasaš.")
        if str(seat) in live["votes"]:
            return member
        if target not in living or target == seat:
            raise ApplicationError("Glasati se može samo za drugog igrača koji je još u igri.")

        live["votes"][str(seat)] = target
        if len(live["votes"]) == len(living):
            _ballot_close(room=room)
        room_commit(room=room)
    return member


def _ballot_close(*, room: Room) -> None:
    live = room.live
    # A vote cast before an upgrade may be stored as a list that starts with the target.
    votes = [{"voter": int(v), "target": t[0] if isinstance(t, list) else t} for v, t in live["votes"].items()]
    votes.sort(key=lambda vote: vote["voter"])
    counts = rounds.tally(votes)
    tied = [seat for seat, n in counts if n == counts[0][1]]
    out = _break_tie(tied) if len(tied) > 1 else tied[0]
    live["ballots"].append({"votes": votes, "out": out, "tied": tied if len(tied) > 1 else []})
    live["votes"] = {}

    imposters = set(live["imposters"])
    winner = winner_of(living=set(rounds.living_seats(live)), imposters=imposters)
    if winner is None:
        live["phase"] = rounds.RESULT
    elif len(imposters) == 1 and imposters <= set(rounds.out_seats(live)):
        live["phase"] = rounds.GUESS
    else:
        _finish_round(room=room, guessed=None)


def _finish_round(*, room: Room, guessed: bool | None) -> None:
    """Score the round, store it and show the board, in the command's transaction."""
    live = room.live
    score = score_round(
        players=len(live["players"]),
        imposters=live["imposters"],
        ballots=live["ballots"],
        guessed=guessed,
        points=room.game.settings["points"],
    )
    found = {p.pk: p for p in game_player_list_all().filter(game=room.game)}
    stored = round_store(
        game=room.game,
        players=[found[player["player"]] for player in live["players"]],
        key=uuid.UUID(live["key"]),
        number=live["number"],
        word=word_list_all().filter(pk=live["word_id"]).first(),
        word_text=live["word"],
        imposters=live["imposters"],
        ballots=live["ballots"],
        guessed=guessed,
        score=score,
    )
    if stored is None:
        raise ApplicationError("Ovu rundu nije moguće spremiti.")
    live.update(phase=rounds.BOARD, guessed=guessed, winner=score.winner, points=score.points)


def room_guess(*, user: User, round_key: uuid.UUID, guessed: bool) -> RoomMember:
    """Whether the caught impostor named the word, as the judge heard it."""
    with room_command(user=user) as (room, member):
        live = _running(room, round_key, rounds.GUESS)
        if live is not None:
            if rounds.seat_of(live, user.pk) != rounds.judge_seat(live, room.host_id):
                raise ApplicationError("Presudu upisuje drugi igrač.")
            _finish_round(room=room, guessed=guessed)
            room_commit(room=room)
    return member


def room_game_finish(*, user: User, game_key: uuid.UUID) -> RoomMember:
    """End the game and return to the waiting room. Ignored while a round is running."""
    with room_command(user=user, host=True) as (room, member):
        if room.game_id is not None and room.game.key == game_key and _between_rounds(room):
            _game_end(room=room)
            room_commit(room=room)
    return member


def _game_end(*, room: Room) -> None:
    """Close the room's game and go back to the waiting room. The caller commits."""
    game_close(game=room.game)
    if round_list_all().filter(game=room.game).exists():
        room.last_game = room.game
    room.game, room.live = None, None
