from typing import Any
from uuid import UUID

from rest_framework import serializers, status
from rest_framework.exceptions import Throttled
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.games.models import Game
from apps.games.scoring import MAX_PLAYERS
from apps.games.services import game_finish, game_round_save, game_start
from apps.games.settings_schema import settings_schema

MAX_ID = 2**63 - 1


def _seat() -> serializers.IntegerField:
    return serializers.IntegerField(min_value=0, max_value=MAX_PLAYERS - 1)


class VoteInputSerializer(serializers.Serializer):
    voter = _seat()
    target = _seat()


class BallotInputSerializer(serializers.Serializer):
    votes = VoteInputSerializer(many=True, max_length=MAX_PLAYERS)
    out = _seat()


class GameInputSerializer(serializers.Serializer):
    key = serializers.UUIDField()
    players = serializers.ListField(child=serializers.CharField(max_length=40), max_length=MAX_PLAYERS)
    # Checked by the service, which names the wrong setting in `extra.field`.
    settings = serializers.DictField(required=False)
    # Rounds queued by an earlier version send only this.
    hints_on = serializers.BooleanField(required=False)

    def validate(self, data: dict[str, Any]) -> dict[str, Any]:
        if "settings" not in data and "hints_on" not in data:
            raise serializers.ValidationError({"settings": "This field is required."})
        return data


class RoundInputSerializer(serializers.Serializer):
    key = serializers.UUIDField()
    number = serializers.IntegerField(min_value=1, max_value=32767)
    word = serializers.IntegerField(min_value=1, max_value=MAX_ID)
    imposters = serializers.ListField(child=_seat(), max_length=MAX_PLAYERS)
    ballots = BallotInputSerializer(many=True, max_length=MAX_PLAYERS)
    guessed = serializers.BooleanField(allow_null=True)


class GameSettingsApi(APIView):
    """The defaults and allowed values of every game's settings."""

    permission_classes = (AllowAny,)

    def get(self, request: Request) -> Response:
        return Response(settings_schema())


class GameStartApi(APIView):
    """A game of Pogađaj or Sveta Trojka has started: only the game and its settings are stored."""

    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "game_start"

    class InputSerializer(serializers.Serializer):
        key = serializers.UUIDField()
        game = serializers.ChoiceField(choices=(Game.Kind.GUESS, Game.Kind.TRIO))
        settings = serializers.DictField(required=False, default=dict)

    class OutputSerializer(serializers.Serializer):
        key = serializers.UUIDField()
        game = serializers.CharField()
        settings = serializers.DictField()

    def throttled(self, request: Request, wait: float | None) -> None:
        error = Throttled(detail="Previše igara u kratkom vremenu. Pokušaj ponovno kasnije.")
        error.wait = wait  # for the Retry-After header
        raise error

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        game, created = game_start(user=request.user, key=data["key"], game=data["game"], settings=data["settings"])
        return Response(
            self.OutputSerializer(game).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK
        )


class GameRoundSaveApi(APIView):
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "game_round"

    class InputSerializer(serializers.Serializer):
        game = GameInputSerializer()
        round = RoundInputSerializer()

    def throttled(self, request: Request, wait: float | None) -> None:
        error = Throttled(detail="Previše rundi u kratkom vremenu. Pokušaj ponovno kasnije.")
        error.wait = wait  # for the Retry-After header
        raise error

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        game, round_ = serializer.validated_data["game"], serializer.validated_data["round"]
        settings = game.get("settings")
        if settings is None:  # as the old columns were filled
            settings = {"hints": game["hints_on"], "imposters": min(max(len(round_["imposters"]), 1), 5)}
        score = game_round_save(
            user=request.user,
            game_key=game["key"],
            player_names=game["players"],
            settings=settings,
            round_key=round_["key"],
            number=round_["number"],
            word_id=round_["word"],
            imposters=round_["imposters"],
            ballots=round_["ballots"],
            guessed=round_["guessed"],
        )
        return Response({"points": score.points, "winner": score.winner})


class GameFinishApi(APIView):
    def post(self, request: Request, key: UUID) -> Response:
        game_finish(user=request.user, key=key)
        return Response(status=status.HTTP_204_NO_CONTENT)
