import json
from pathlib import Path
from typing import Any

import pytest

from apps.core.exceptions import ApplicationError
from apps.games.scoring import score_round

# docs/ is shared with the frontend and lives outside backend/: these tests run from the checkout.
CASES = json.loads((Path(__file__).resolve().parents[4] / "docs" / "scoring-cases.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_shared_case(case: dict[str, Any]) -> None:
    score = score_round(
        players=case["players"], imposters=case["imposters"], ballots=case["ballots"], guessed=case["guessed"]
    )
    assert (score.winner, score.points) == (case["winner"], case["points"])


def ballot(out: int, *votes: tuple[int, int]) -> dict[str, Any]:
    return {"votes": [{"voter": voter, "target": target} for voter, target in votes], "out": out}


# One impostor (seat 0) among four; seat 0 is put out at once.
CAUGHT = ballot(0, (0, 1), (1, 0), (2, 0), (3, 0))
# A civilian goes, the round goes on.
MISSED = ballot(1, (0, 1), (1, 0), (2, 1), (3, 1))
# Two impostors (0 and 1) among five.
TWO = ballot(0, (0, 2), (1, 0), (2, 0), (3, 0), (4, 0))


def one(**changes: Any) -> dict[str, Any]:
    return {"players": 4, "imposters": [0], "ballots": [CAUGHT], "guessed": False, **changes}


def two(**changes: Any) -> dict[str, Any]:
    second = ballot(1, (1, 2), (2, 1), (3, 1), (4, 1))
    return {"players": 5, "imposters": [0, 1], "ballots": [TWO, second], "guessed": None, **changes}


def test_the_bases_of_the_refusals_are_valid() -> None:
    assert score_round(**one()).winner == "civilians"
    assert score_round(**two()).winner == "civilians"


def test_a_tie_can_put_out_any_of_the_top() -> None:
    tie = [(0, 1), (1, 0), (2, 0), (3, 1)]
    assert score_round(**one(ballots=[ballot(0, *tie)])).winner == "civilians"
    assert score_round(**one(ballots=[ballot(1, *tie), ballot(0, (0, 2), (2, 0), (3, 0))])).winner == "civilians"


def test_what_an_earlier_version_sent_with_a_vote_is_ignored() -> None:
    old = [{**b, "votes": [{**v, "suspect": 1} for v in b["votes"]]} for b in two()["ballots"]]
    assert score_round(**two(ballots=old)) == score_round(**two())


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(one(players=2), id="too few players"),
        pytest.param(one(players=13), id="too many players"),
        pytest.param(one(imposters=[]), id="no impostor"),
        pytest.param(one(imposters=[0, 1]), id="too many impostors"),
        pytest.param(one(imposters=[4]), id="impostor not seated"),
        pytest.param(two(imposters=[0, 0]), id="impostor twice"),
        pytest.param(one(ballots=[]), id="no ballot"),
        pytest.param(one(ballots=[MISSED], guessed=None), id="stops too early"),
        pytest.param(one(ballots=[CAUGHT, ballot(1, (1, 2), (2, 1), (3, 1))]), id="goes on after the end"),
        pytest.param(one(ballots=[ballot(0, (1, 0), (2, 0), (3, 0))]), id="a voter missing"),
        pytest.param(one(ballots=[ballot(0, (0, 1), (1, 0), (2, 0), (2, 0))]), id="a voter twice"),
        pytest.param(
            one(ballots=[MISSED, ballot(0, (0, 2), (1, 0), (2, 0), (3, 0))]), id="an eliminated voter"
        ),
        pytest.param(
            one(ballots=[MISSED, ballot(0, (0, 2), (2, 1), (3, 0))], guessed=False), id="target eliminated"
        ),
        pytest.param(one(ballots=[ballot(0, (0, 0), (1, 0), (2, 0), (3, 0))]), id="votes for oneself"),
        pytest.param(one(ballots=[ballot(0, (0, 9), (1, 0), (2, 0), (3, 0))]), id="target not seated"),
        pytest.param(one(ballots=[ballot(1, (0, 1), (1, 0), (2, 0), (3, 0))]), id="out without the most votes"),
        pytest.param(one(ballots=[ballot(9, (0, 1), (1, 0), (2, 0), (3, 0))]), id="out not seated"),
        pytest.param(one(guessed=None), id="guess missing"),
        pytest.param(two(guessed=True), id="guess with two impostors"),
        pytest.param(
            one(ballots=[MISSED, ballot(2, (0, 2), (2, 0), (3, 2))], guessed=False), id="guess when not caught"
        ),
    ],
)
def test_impossible_rounds_are_refused(data: dict[str, Any]) -> None:
    with pytest.raises(ApplicationError):
        score_round(**data)
