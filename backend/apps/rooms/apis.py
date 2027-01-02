from typing import Any

from rest_framework import serializers, status
from rest_framework.exceptions import Throttled
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.games.scoring import MAX_PLAYERS
from apps.rooms.models import RoomMember
from apps.rooms.selectors import room_state_get
from apps.rooms.services import (
    room_claim,
    room_create,
    room_discuss,
    room_game_finish,
    room_guess,
    room_join,
    room_leave,
    room_member_decide,
    room_poll,
    room_ready,
    room_settings_set,
    room_skip,
    room_start,
    room_vote,
    room_voting_open,
)
from apps.rooms.throttles import CommandThrottle, CreateThrottle, JoinPerHourThrottle, JoinPerMinuteThrottle

MAX_ID = 2**63 - 1


def _seat() -> serializers.IntegerField:
    return serializers.IntegerField(min_value=0, max_value=MAX_PLAYERS - 1)


def _id() -> serializers.IntegerField:
    return serializers.IntegerField(min_value=1, max_value=MAX_ID)


def _text() -> serializers.CharField:
    """Checked by the service, which answers with a message for the player."""
    return serializers.CharField(max_length=200, allow_blank=True)


class RoomCurrentApi(APIView):
    def get(self, request: Request) -> Response:
        member = room_poll(user=request.user)
        if member is None:
            return Response({"room": None})
        if request.query_params.get("version") == str(member.room.version):
            return Response(status=status.HTTP_204_NO_CONTENT)
        return Response({"room": room_state_get(member=member)})


class RoomCommandApi(APIView):
    """A POST that changes the room and answers with its new state."""

    throttle_classes = (CommandThrottle,)

    class InputSerializer(serializers.Serializer):
        pass

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        raise NotImplementedError

    def throttled(self, request: Request, wait: float | None) -> None:
        error = Throttled(detail="Previše pokušaja. Pričekaj malo pa pokušaj ponovno.")
        error.wait = wait  # for the Retry-After header
        raise error

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        member = self.perform(request, serializer.validated_data)
        return Response(room_state_get(member=member))


class RoomCreateApi(RoomCommandApi):
    throttle_classes = (CreateThrottle,)

    class InputSerializer(serializers.Serializer):
        name = _text()

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_create(user=request.user, name=data["name"])


class RoomJoinApi(RoomCommandApi):
    throttle_classes = (JoinPerMinuteThrottle, JoinPerHourThrottle)

    class InputSerializer(serializers.Serializer):
        code = _text()
        name = _text()

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_join(user=request.user, code=data["code"], name=data["name"])


class RoomLeaveApi(RoomCommandApi):
    def post(self, request: Request) -> Response:
        room_leave(user=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class RoomMemberDecideApi(RoomCommandApi):
    class InputSerializer(serializers.Serializer):
        member = _id()
        action = serializers.ChoiceField(choices=("accept", "decline", "remove"))

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_member_decide(user=request.user, member_id=data["member"], action=data["action"])


class RoomSettingsApi(RoomCommandApi):
    """POST, or PATCH: either changes only what is sent."""

    class InputSerializer(serializers.Serializer):
        # Uljez's settings, partial ones allowed; checked by the service, which names the wrong one.
        settings = serializers.DictField(required=False)
        categories = serializers.ListField(child=_id(), max_length=100, required=False)

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_settings_set(
            user=request.user, settings=data.get("settings"), category_ids=data.get("categories")
        )

    def patch(self, request: Request) -> Response:
        return self.post(request)


class RoomStartApi(RoomCommandApi):
    class InputSerializer(serializers.Serializer):
        after = serializers.UUIDField(allow_null=True)

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_start(user=request.user, after=data["after"])


class RoomReadyApi(RoomCommandApi):
    class InputSerializer(serializers.Serializer):
        round = serializers.UUIDField()

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_ready(user=request.user, round_key=data["round"])


class BallotInputSerializer(serializers.Serializer):
    round = serializers.UUIDField()
    ballot = serializers.IntegerField(min_value=1, max_value=MAX_PLAYERS)


class RoomDiscussApi(RoomCommandApi):
    InputSerializer = BallotInputSerializer

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_discuss(user=request.user, round_key=data["round"], ballot=data["ballot"])


class RoomVotingApi(RoomCommandApi):
    InputSerializer = BallotInputSerializer

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_voting_open(user=request.user, round_key=data["round"], ballot=data["ballot"])


class RoomSkipApi(RoomCommandApi):
    InputSerializer = BallotInputSerializer

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_skip(user=request.user, round_key=data["round"], ballot=data["ballot"])


class RoomVoteApi(RoomCommandApi):
    class InputSerializer(BallotInputSerializer):
        target = _seat()

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_vote(
            user=request.user,
            round_key=data["round"],
            ballot=data["ballot"],
            target=data["target"],
        )


class RoomGuessApi(RoomCommandApi):
    class InputSerializer(serializers.Serializer):
        round = serializers.UUIDField()
        guessed = serializers.BooleanField()

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_guess(user=request.user, round_key=data["round"], guessed=data["guessed"])


class RoomFinishApi(RoomCommandApi):
    class InputSerializer(serializers.Serializer):
        game = serializers.UUIDField()

    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_game_finish(user=request.user, game_key=data["game"])


class RoomClaimApi(RoomCommandApi):
    def perform(self, request: Request, data: dict[str, Any]) -> RoomMember:
        return room_claim(user=request.user)
