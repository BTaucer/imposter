import uuid
from typing import Any

import pytest
from django.db import IntegrityError, transaction

from apps.games.models import Ballot, Game, GamePlayer, Round, RoundPlayer, Vote
from apps.games.tests.helpers import make_user

pytestmark = pytest.mark.django_db


def refused(model: type, **fields: Any) -> None:
    with pytest.raises(IntegrityError), transaction.atomic():
        model.objects.create(**fields)


def test_database_constraints() -> None:
    user = make_user()
    game_fields = {"game": "imposter", "host": user, "mode": "online", "settings": {}}
    game = Game.objects.create(key=uuid.uuid4(), **game_fields)
    refused(Game, key=game.key, **game_fields)
    refused(Game, key=uuid.uuid4(), **{**game_fields, "mode": "post"})
    refused(Game, key=uuid.uuid4(), **{**game_fields, "game": "chess"})
    refused(Game, key=uuid.uuid4(), **{**game_fields, "game": "guess"})  # only Uljez is played online
    Game.objects.create(key=uuid.uuid4(), **{**game_fields, "game": "trio", "mode": "single_phone"})

    a = GamePlayer.objects.create(game=game, seat=0, name="A", user=user)
    b, c = (GamePlayer.objects.create(game=game, seat=seat, name="B") for seat in (1, 2))
    refused(GamePlayer, game=game, seat=0, name="X")
    refused(GamePlayer, game=game, seat=3, name="")
    refused(GamePlayer, game=game, seat=12, name="X")
    refused(GamePlayer, game=game, seat=3, name="X", user=user)

    round_fields = {"game": game, "word_text": "Kruh", "winner": "civilians"}
    round_ = Round.objects.create(key=uuid.uuid4(), number=1, **round_fields)
    refused(Round, key=round_.key, number=2, **round_fields)
    refused(Round, key=uuid.uuid4(), number=1, **round_fields)
    refused(Round, key=uuid.uuid4(), number=0, **round_fields)
    refused(Round, key=uuid.uuid4(), number=2, **{**round_fields, "winner": "nobody"})

    RoundPlayer.objects.create(round=round_, player=a, is_imposter=True, points=0)
    refused(RoundPlayer, round=round_, player=a, is_imposter=True, points=0)
    refused(RoundPlayer, round=round_, player=b, is_imposter=False, points=-1)

    ballot = Ballot.objects.create(round=round_, number=1, out=a)
    refused(Ballot, round=round_, number=1, out=b)

    refused(Vote, ballot=ballot, voter=a, target=a)
    Vote.objects.create(ballot=ballot, voter=a, target=b)
    refused(Vote, ballot=ballot, voter=a, target=c)
    Vote.objects.create(ballot=ballot, voter=b, target=a)
