from uuid import UUID

from rest_framework import serializers, status
from rest_framework.exceptions import Throttled
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.games.scoring import MAX_PLAYERS
from apps.games.services import game_finish, game_round_save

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
    hints_on = serializers.BooleanField()


class RoundInputSerializer(serializers.Serializer):
    key = serializers.UUIDField()
    number = serializers.IntegerField(min_value=1, max_value=32767)
    word = serializers.IntegerField(min_value=1, max_value=MAX_ID)
    imposters = serializers.ListField(child=_seat(), max_length=MAX_PLAYERS)
    ballots = BallotInputSerializer(many=True, max_length=MAX_PLAYERS)
    guessed = serializers.BooleanField(allow_null=True)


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
        score = game_round_save(
            user=request.user,
            game_key=game["key"],
            player_names=game["players"],
            hints_on=game["hints_on"],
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
