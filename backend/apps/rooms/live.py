"""The round of an online room, as kept in `Room.live`. Free of Django and the database.

Players are seats: positions in `players`. It is a JSON object:

    key, number, word_id, word       the draw
    phase                            roles | discuss | vote | result | guess | board
    players                          [{"player", "user", "name", "color"}]
    imposters                        [seat]
    hints                            {"seat": hint} of the impostors; empty with hints off
    ready                            [seat]
    votes                            {"seat": target} of the ballot in progress
    ballots                          [{"votes": [{"voter", "target"}], "out", "tied"}]
    timer                            minutes of each discussion, or null: the room's setting at the deal.
                                     Missing in a round dealt before it existed
    discussion_ms, discussion_since  time discussed before, and since when the clock runs; with a timer,
                                     of this discussion only (it starts from 0 after each ballot)
    guessed, winner, points          the outcome; points by seat
    skipped                          the host skipped the round: no winner, no points, not stored.
                                     Missing in a round dealt before it existed
"""

from collections import Counter
from typing import Any

ROLES = "roles"
DISCUSS = "discuss"
VOTE = "vote"
RESULT = "result"
GUESS = "guess"
BOARD = "board"

Live = dict[str, Any]


def seat_of(live: Live, user_id: int) -> int | None:
    return next((seat for seat, player in enumerate(live["players"]) if player["user"] == user_id), None)


def out_seats(live: Live) -> list[int]:
    return [ballot["out"] for ballot in live["ballots"]]


def living_seats(live: Live) -> list[int]:
    out = set(out_seats(live))
    return [seat for seat in range(len(live["players"])) if seat not in out]


def ballot_number(live: Live) -> int:
    """The ballot in progress or the next one, from 1."""
    return len(live["ballots"]) + 1


def tally(votes: list[dict[str, Any]]) -> list[tuple[int, int]]:
    """(seat, votes against), the most voted first."""
    counts = Counter(vote["target"] for vote in votes)
    return sorted(counts.items(), key=lambda item: (-item[1], item[0]))


def judge_seat(live: Live, host_id: int | None) -> int | None:
    """Who enters the verdict on the guess: the host, or the first other player if the host cannot."""
    innocent = [seat for seat in range(len(live["players"])) if seat not in live["imposters"]]
    host = None if host_id is None else seat_of(live, host_id)
    if host in innocent:
        return host
    return innocent[0] if innocent else None
