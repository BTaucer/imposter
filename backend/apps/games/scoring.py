"""Checking and scoring one round: the rules of docs/scoring.md, free of Django and the database.

Players are their seats, 0 to players - 1. A ballot is
`{"votes": [{"voter": int, "target": int}], "out": int}`.
The frontend has the same rules in TypeScript; both must pass docs/scoring-cases.json.
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from apps.core.exceptions import ApplicationError

MIN_PLAYERS = 3
MAX_PLAYERS = 12
CIVILIANS = "civilians"
IMPOSTERS = "imposters"


@dataclass(frozen=True)
class RoundScore:
    winner: str
    points: list[int]  # by seat


def max_imposters(players: int) -> int:
    return max(1, (players - 1) // 2)


def score_round(
    *, players: int, imposters: Sequence[int], ballots: Sequence[Mapping[str, Any]], guessed: bool | None
) -> RoundScore:
    """Winner and points of a round. Refuses one the rules make impossible."""
    imps = _check_setup(players=players, imposters=imposters)
    living = set(range(players))
    survived: Counter[int] = Counter()  # ballots that put out a civilian while the impostor stayed
    winner = None
    for ballot in ballots:
        if winner is not None:
            raise ApplicationError("Runda je već završila, a glasanje se nastavlja.")
        _check_ballot(ballot=ballot, living=living)
        out = ballot["out"]
        living.remove(out)
        if out not in imps:
            survived.update(imps & living)
        winner = winner_of(living=living, imposters=imps)
    if winner is None:
        raise ApplicationError("Runda još nije završila.")

    lone_caught = len(imps) == 1 and winner == CIVILIANS
    if (guessed is not None) != lone_caught:
        raise ApplicationError("Riječ pogađa samo jedini uljez kad je uhvaćen.")

    points = [
        _imposter_points(seat=seat, living=living, survived=survived[seat], guessed=guessed)
        if seat in imps
        else _civilian_points(seat=seat, imposters=imps, ballots=ballots, winner=winner)
        for seat in range(players)
    ]
    return RoundScore(winner=winner, points=points)


def _check_setup(*, players: int, imposters: Sequence[int]) -> set[int]:
    if not MIN_PLAYERS <= players <= MAX_PLAYERS:
        raise ApplicationError(f"Igrati može od {MIN_PLAYERS} do {MAX_PLAYERS} igrača.")
    imps = set(imposters)
    if len(imps) != len(imposters) or not imps <= set(range(players)):
        raise ApplicationError("Popis uljeza nije ispravan.")
    if not 1 <= len(imps) <= max_imposters(players):
        raise ApplicationError("Broj uljeza ne odgovara broju igrača.")
    return imps


def _check_ballot(*, ballot: Mapping[str, Any], living: set[int]) -> None:
    votes = ballot["votes"]
    if sorted(vote["voter"] for vote in votes) != sorted(living):
        raise ApplicationError("Glasati mora svatko tko je još u igri, i to jednom.")
    for vote in votes:
        if vote["target"] not in living or vote["target"] == vote["voter"]:
            raise ApplicationError("Glasati se može samo za drugog igrača koji je još u igri.")
    tally = Counter(vote["target"] for vote in votes)
    if tally[ballot["out"]] != max(tally.values()):
        raise ApplicationError("Ispasti može samo netko s najviše glasova.")


def winner_of(*, living: set[int], imposters: set[int]) -> str | None:
    """Who has won with these seats still in, or None while the round goes on."""
    hidden = len(living & imposters)
    if not hidden:
        return CIVILIANS
    if len(living) - hidden <= hidden:
        return IMPOSTERS
    return None


def _civilian_points(
    *, seat: int, imposters: set[int], ballots: Sequence[Mapping[str, Any]], winner: str
) -> int:
    hits = [
        any(vote["voter"] == seat and vote["target"] in imposters for vote in ballot["votes"])
        for ballot in ballots
    ]
    return any(hits) + hits[0] + (winner == CIVILIANS)


def _imposter_points(*, seat: int, living: set[int], survived: int, guessed: bool | None) -> int:
    points = 2 * min(survived, 2)
    if seat in living:
        points += 2
    if guessed:  # only ever set for a lone impostor who was caught
        points += 2
    return points
