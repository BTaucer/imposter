"""The admin's API, docs/manage-api.md. Every view needs an active admin."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from django.contrib.auth import logout
from django.http import Http404
from rest_framework import serializers, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.categories.models import (
    WORDS_PER_TRIO_CARD,
    Category,
    CategoryIcon,
    ForbiddenWord,
    Hint,
    TrioCard,
    TrioCardWord,
    WordDraw,
    WordFeedback,
)
from apps.categories.selectors import category_list_all, word_list_all
from apps.categories.services import (
    category_create,
    category_delete,
    category_order,
    category_update,
    forbidden_word_create,
    forbidden_word_delete,
    forbidden_word_update,
    forbidden_word_use,
    hint_create,
    hint_delete,
    hint_update,
    hint_use,
    trio_card_create,
    trio_card_delete,
    trio_card_update,
    word_bulk_create,
    word_create,
    word_delete,
    word_feedback_delete,
    word_update,
)
from apps.games.models import Game
from apps.games.selectors import game_list_all_with_history
from apps.games.services import game_delete
from apps.manage.pagination import paginated_response
from apps.manage.permissions import IsAdmin
from apps.manage.selectors import (
    ROOM_CLOSED,
    ROOM_OPEN,
    ROOM_PLAYING,
    category_list_for_manage,
    forbidden_word_list_for_manage,
    game_list_for_manage,
    hint_list_for_manage,
    room_list_for_manage,
    session_counts,
    session_list_for_manage,
    stats_get,
    trio_card_list_for_manage,
    user_get_for_manage,
    user_list_for_manage,
    word_feedback_list_for_manage,
    word_get_for_manage,
    word_list_for_manage,
)
from apps.manage.services import room_close_by_admin
from apps.rooms.models import Room
from apps.users.models import User
from apps.users.selectors import session_id_of, user_list_all
from apps.users.services import session_end, user_delete, user_sign_out, user_update

MAX_ID = 2**63 - 1
MAX_IDS = 1000
ROLE_LABELS = {User.Role.BASIC: "Osnovni", User.Role.PREMIUM: "Premium", User.Role.ADMIN: "Admin"}


class ManageApi(APIView):
    permission_classes = (IsAdmin,)


def _filters(serializer_class: type[serializers.Serializer], request: Request) -> dict[str, Any]:
    """The query string, checked. An empty parameter counts as not given."""
    data = {key: value for key, value in request.query_params.items() if value != ""}
    serializer = serializer_class(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def _id_field() -> serializers.IntegerField:
    return serializers.IntegerField(min_value=1, max_value=MAX_ID, required=False)


def _ids_field() -> serializers.ListField:
    return serializers.ListField(child=serializers.IntegerField(min_value=1, max_value=MAX_ID), max_length=MAX_IDS)


class CategoryRefSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()


class WordRefSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    text = serializers.CharField()


class UserRefSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    email = serializers.EmailField()
    name = serializers.CharField()


class MetaApi(ManageApi):
    def get(self, request: Request) -> Response:
        return Response(
            {
                "icons": [{"value": value, "label": label} for value, label in CategoryIcon.choices],
                "roles": [{"value": role, "label": label} for role, label in ROLE_LABELS.items()],
                "games": [{"id": value, "name": label} for value, label in WordDraw.Game.choices],
                "methods": [{"value": value, "label": label} for value, label in TrioCardWord.Method.choices],
            }
        )


class StatsApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        days = serializers.IntegerField(min_value=1, max_value=365, default=30)

    def get(self, request: Request) -> Response:
        return Response(stats_get(days=_filters(self.FilterSerializer, request)["days"]))


# Categories


class CategoryOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    icon = serializers.CharField()
    required_role = serializers.CharField()
    daily_limit = serializers.IntegerField(allow_null=True)
    position = serializers.IntegerField()
    active = serializers.BooleanField()
    word_count = serializers.IntegerField()
    active_word_count = serializers.IntegerField()


class CategoryInputSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=60)
    icon = serializers.ChoiceField(choices=CategoryIcon.choices, default=CategoryIcon.SHAPES)
    required_role = serializers.ChoiceField(choices=Category.RequiredRole.choices, default=Category.RequiredRole.BASIC)
    daily_limit = serializers.IntegerField(min_value=1, max_value=32767, allow_null=True, default=None)
    active = serializers.BooleanField(default=True)


def _category_data(category_id: int) -> dict[str, Any]:
    return CategoryOutputSerializer(category_list_for_manage().get(pk=category_id)).data


class CategoryListApi(ManageApi):
    def get(self, request: Request) -> Response:
        return Response(CategoryOutputSerializer(category_list_for_manage(), many=True).data)

    def post(self, request: Request) -> Response:
        serializer = CategoryInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category = category_create(user=request.user, **serializer.validated_data)
        return Response(_category_data(category.pk), status=status.HTTP_201_CREATED)


class CategoryDetailApi(ManageApi):
    def patch(self, request: Request, category_id: int) -> Response:
        serializer = CategoryInputSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        category_update(user=request.user, category_id=category_id, data=serializer.validated_data)
        return Response(_category_data(category_id))

    def delete(self, request: Request, category_id: int) -> Response:
        category_delete(user=request.user, category_ids=[category_id])
        return Response(status=status.HTTP_204_NO_CONTENT)


class CategoryOrderApi(ManageApi):
    class InputSerializer(serializers.Serializer):
        ids = _ids_field()

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category_order(user=request.user, category_ids=serializer.validated_data["ids"])
        return Response(status=status.HTTP_204_NO_CONTENT)


# Words


class TextItemSerializer(serializers.Serializer):
    """A hint or a forbidden word."""

    id = serializers.IntegerField()
    text = serializers.CharField()
    status = serializers.CharField()
    created_at = serializers.DateTimeField()


class WordDetailOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    text = serializers.CharField()
    active = serializers.BooleanField()
    category = CategoryRefSerializer()
    hints = TextItemSerializer(many=True, source="hints.all")
    forbidden = TextItemSerializer(many=True, source="forbidden_words.all")
    draws = serializers.IntegerField(source="draw_count")
    feedback = serializers.SerializerMethodField()

    def get_feedback(self, word: Any) -> dict[str, int]:
        return {"up": word.up, "down": word.down}


def _word_data(word_id: int) -> dict[str, Any]:
    word = word_get_for_manage(word_id=word_id)
    if word is None:
        raise Http404
    return WordDetailOutputSerializer(word).data


class WordListApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        category = _id_field()
        q = serializers.CharField(required=False, max_length=100)
        active = serializers.BooleanField(required=False)
        missing = serializers.ChoiceField(choices=["hint", "forbidden"], required=False)
        suggested = serializers.ChoiceField(choices=["hint", "forbidden"], required=False)

    class InputSerializer(serializers.Serializer):
        category = serializers.PrimaryKeyRelatedField(queryset=category_list_all())
        text = serializers.CharField(max_length=60)
        active = serializers.BooleanField(default=True)

    class OutputSerializer(serializers.Serializer):
        id = serializers.IntegerField()
        text = serializers.CharField()
        active = serializers.BooleanField()
        category = CategoryRefSerializer()
        hints = serializers.SerializerMethodField()
        forbidden = serializers.SerializerMethodField()
        draws = serializers.IntegerField(source="draw_count")

        def get_hints(self, word: Any) -> dict[str, int]:
            return {"initial": word.initial_hint_count, "suggested": word.suggested_hint_count}

        def get_forbidden(self, word: Any) -> dict[str, int]:
            return {"initial": word.initial_forbidden_word_count, "suggested": word.suggested_forbidden_word_count}

    def get(self, request: Request) -> Response:
        words = word_list_for_manage(filters=_filters(self.FilterSerializer, request))
        return paginated_response(serializer_class=self.OutputSerializer, rows=words, request=request, view=self)

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        word = word_create(user=request.user, **serializer.validated_data)
        return Response(_word_data(word.pk), status=status.HTTP_201_CREATED)


class WordBulkCreateApi(ManageApi):
    class InputSerializer(serializers.Serializer):
        category = serializers.PrimaryKeyRelatedField(queryset=category_list_all())
        texts = serializers.ListField(
            child=serializers.CharField(max_length=60, allow_blank=True), max_length=MAX_IDS
        )

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        created, skipped = word_bulk_create(user=request.user, category=data["category"], texts=data["texts"])
        return Response({"created": len(created), "skipped": skipped}, status=status.HTTP_201_CREATED)


class WordDetailApi(ManageApi):
    class InputSerializer(serializers.Serializer):
        text = serializers.CharField(max_length=60, required=False)
        category = serializers.PrimaryKeyRelatedField(queryset=category_list_all(), required=False)
        active = serializers.BooleanField(required=False)

    def get(self, request: Request, word_id: int) -> Response:
        return Response(_word_data(word_id))

    def patch(self, request: Request, word_id: int) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        word_update(user=request.user, word_id=word_id, data=serializer.validated_data)
        return Response(_word_data(word_id))

    def delete(self, request: Request, word_id: int) -> Response:
        word_delete(user=request.user, word_ids=[word_id])
        return Response(status=status.HTTP_204_NO_CONTENT)


# Hints and forbidden words: the same endpoints for both.


@dataclass(frozen=True)
class TextKind:
    statuses: list[tuple[str, str]]
    rows: Callable[..., Any]
    create: Callable[..., Any]
    update: Callable[..., Any]
    delete: Callable[..., None]
    use: Callable[..., int]


HINTS = TextKind(
    statuses=Hint.Status.choices,
    rows=hint_list_for_manage,
    create=hint_create,
    update=lambda *, user, item_id, data: hint_update(user=user, hint_id=item_id, data=data),
    delete=lambda *, user, ids: hint_delete(user=user, hint_ids=ids),
    use=lambda *, user, ids: hint_use(user=user, hint_ids=ids),
)
FORBIDDEN = TextKind(
    statuses=ForbiddenWord.Status.choices,
    rows=forbidden_word_list_for_manage,
    create=forbidden_word_create,
    update=lambda *, user, item_id, data: forbidden_word_update(user=user, forbidden_word_id=item_id, data=data),
    delete=lambda *, user, ids: forbidden_word_delete(user=user, forbidden_word_ids=ids),
    use=lambda *, user, ids: forbidden_word_use(user=user, forbidden_word_ids=ids),
)


class TextInputSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=60)
    status = serializers.ChoiceField(choices=Hint.Status.choices, default=Hint.Status.INITIAL)


class TextListOutputSerializer(TextItemSerializer):
    word = WordRefSerializer()
    category = CategoryRefSerializer(source="word.category")


class TextFilterSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Hint.Status.choices, required=False)
    category = _id_field()
    q = serializers.CharField(required=False, max_length=100)


class WordTextCreateApi(ManageApi):
    """POST words/<id>/hints/ and words/<id>/forbidden/."""

    kind: TextKind = HINTS

    def post(self, request: Request, word_id: int) -> Response:
        word = word_list_all().filter(pk=word_id).first()
        if word is None:
            raise Http404
        serializer = TextInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        item = self.kind.create(user=request.user, word=word, **serializer.validated_data)
        return Response(TextItemSerializer(item).data, status=status.HTTP_201_CREATED)


class TextListApi(ManageApi):
    kind: TextKind = HINTS

    def get(self, request: Request) -> Response:
        rows = self.kind.rows(filters=_filters(TextFilterSerializer, request))
        return paginated_response(serializer_class=TextListOutputSerializer, rows=rows, request=request, view=self)


class TextDetailApi(ManageApi):
    kind: TextKind = HINTS

    def patch(self, request: Request, item_id: int) -> Response:
        serializer = TextInputSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        item = self.kind.update(user=request.user, item_id=item_id, data=serializer.validated_data)
        return Response(TextItemSerializer(item).data)

    def delete(self, request: Request, item_id: int) -> Response:
        self.kind.delete(user=request.user, ids=[item_id])
        return Response(status=status.HTTP_204_NO_CONTENT)


class TextUseApi(ManageApi):
    """Put suggested ones into the game."""

    kind: TextKind = HINTS

    class InputSerializer(serializers.Serializer):
        ids = _ids_field()

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response({"updated": self.kind.use(user=request.user, ids=serializer.validated_data["ids"])})


# Sveta Trojka cards


class TrioCardOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    active = serializers.BooleanField()
    category = CategoryRefSerializer()
    words = serializers.SerializerMethodField()
    draws = serializers.SerializerMethodField()

    def get_words(self, card: TrioCard) -> list[dict[str, Any]]:
        return [{"id": row.word_id, "text": row.word.text, "method": row.method} for row in card.words.all()]

    def get_draws(self, card: Any) -> int:
        return card.draw_rows // WORDS_PER_TRIO_CARD


class TrioCardWordInputSerializer(serializers.Serializer):
    word = serializers.PrimaryKeyRelatedField(queryset=word_list_all())
    method = serializers.ChoiceField(choices=TrioCardWord.Method.choices)


class TrioCardInputSerializer(serializers.Serializer):
    category = serializers.PrimaryKeyRelatedField(queryset=category_list_all())
    active = serializers.BooleanField(default=True)
    words = TrioCardWordInputSerializer(many=True, max_length=10)


def _trio_card_data(card_id: int) -> dict[str, Any]:
    card = trio_card_list_for_manage(filters={}).filter(pk=card_id).first()
    if card is None:
        raise Http404
    return TrioCardOutputSerializer(card).data


class TrioCardListApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        category = _id_field()
        q = serializers.CharField(required=False, max_length=100)
        active = serializers.BooleanField(required=False)

    def get(self, request: Request) -> Response:
        cards = trio_card_list_for_manage(filters=_filters(self.FilterSerializer, request))
        return paginated_response(serializer_class=TrioCardOutputSerializer, rows=cards, request=request, view=self)

    def post(self, request: Request) -> Response:
        serializer = TrioCardInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        card = trio_card_create(user=request.user, **serializer.validated_data)
        return Response(_trio_card_data(card.pk), status=status.HTTP_201_CREATED)


class TrioCardDetailApi(ManageApi):
    def get(self, request: Request, card_id: int) -> Response:
        return Response(_trio_card_data(card_id))

    def patch(self, request: Request, card_id: int) -> Response:
        serializer = TrioCardInputSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        trio_card_update(user=request.user, card_id=card_id, data=serializer.validated_data)
        return Response(_trio_card_data(card_id))

    def delete(self, request: Request, card_id: int) -> Response:
        trio_card_delete(user=request.user, card_ids=[card_id])
        return Response(status=status.HTTP_204_NO_CONTENT)


# Word feedback


class WordFeedbackListApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        rating = serializers.ChoiceField(choices=WordFeedback.Rating.choices, required=False)
        category = _id_field()
        q = serializers.CharField(required=False, max_length=100)

    class OutputSerializer(serializers.Serializer):
        id = serializers.IntegerField()
        created_at = serializers.DateTimeField()
        rating = serializers.CharField()
        comment = serializers.CharField()
        word = WordRefSerializer(allow_null=True)
        category = CategoryRefSerializer(source="word.category", allow_null=True)
        user = UserRefSerializer(allow_null=True)

    def get(self, request: Request) -> Response:
        rows = word_feedback_list_for_manage(filters=_filters(self.FilterSerializer, request))
        return paginated_response(serializer_class=self.OutputSerializer, rows=rows, request=request, view=self)


class WordFeedbackDetailApi(ManageApi):
    def delete(self, request: Request, feedback_id: int) -> Response:
        word_feedback_delete(user=request.user, feedback_ids=[feedback_id])
        return Response(status=status.HTTP_204_NO_CONTENT)


# Users and sessions


class UserOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    email = serializers.EmailField()
    name = serializers.CharField()
    avatar_url = serializers.CharField()
    role = serializers.CharField()
    is_active = serializers.BooleanField()
    last_login = serializers.DateTimeField(allow_null=True)
    created_at = serializers.DateTimeField()
    sessions = serializers.SerializerMethodField()
    draws = serializers.IntegerField(source="draw_count")

    def get_sessions(self, user: User) -> int:
        return self.context["sessions"][user.pk]


class UserDetailOutputSerializer(UserOutputSerializer):
    games = serializers.IntegerField(source="game_count")
    draws_by_game = serializers.DictField(child=serializers.IntegerField())


def _user_data(user_id: int) -> dict[str, Any]:
    user = user_get_for_manage(user_id=user_id)
    if user is None:
        raise Http404
    return UserDetailOutputSerializer(user, context={"sessions": session_counts()}).data


class UserListApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        role = serializers.ChoiceField(choices=User.Role.choices, required=False)
        active = serializers.BooleanField(required=False)
        q = serializers.CharField(required=False, max_length=100)

    def get(self, request: Request) -> Response:
        users = user_list_for_manage(filters=_filters(self.FilterSerializer, request))
        return paginated_response(
            serializer_class=UserOutputSerializer,
            rows=users,
            request=request,
            view=self,
            context={"sessions": session_counts()},
        )


class UserDetailApi(ManageApi):
    class InputSerializer(serializers.Serializer):
        role = serializers.ChoiceField(choices=User.Role.choices, required=False)
        is_active = serializers.BooleanField(required=False)

    def get(self, request: Request, user_id: int) -> Response:
        return Response(_user_data(user_id))

    def patch(self, request: Request, user_id: int) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not user_list_all().filter(pk=user_id).exists():
            raise Http404
        user_update(user=request.user, user_id=user_id, data=serializer.validated_data)
        return Response(_user_data(user_id))

    def delete(self, request: Request, user_id: int) -> Response:
        user_delete(user=request.user, user_ids=[user_id])
        return Response(status=status.HTTP_204_NO_CONTENT)


class UserSignOutApi(ManageApi):
    def post(self, request: Request, user_id: int) -> Response:
        ended = user_sign_out(user=request.user, user_id=user_id)
        if user_id == request.user.pk:
            logout(request)  # this request's session is gone too
        return Response({"ended": ended})


def _current_session_id(request: Request) -> str | None:
    key = request.session.session_key
    return session_id_of(key=key) if key else None


class SessionListApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        user = _id_field()

    class OutputSerializer(serializers.Serializer):
        id = serializers.CharField(source="session.id")
        user = UserRefSerializer()
        last_activity = serializers.DateTimeField(source="session.last_activity")
        expires_at = serializers.DateTimeField(source="session.expires_at")
        current = serializers.SerializerMethodField()

        def get_current(self, row: dict[str, Any]) -> bool:
            return row["session"].id == self.context["current"]

    def get(self, request: Request) -> Response:
        rows = session_list_for_manage(filters=_filters(self.FilterSerializer, request))
        return paginated_response(
            serializer_class=self.OutputSerializer,
            rows=rows,
            request=request,
            view=self,
            context={"current": _current_session_id(request)},
        )


class SessionDetailApi(ManageApi):
    def delete(self, request: Request, session_id: str) -> Response:
        current = _current_session_id(request)
        session_end(user=request.user, session_id=session_id)
        if session_id == current:
            logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


# Online rooms


class RoomOutputSerializer(serializers.Serializer):
    """Never the live round: it holds the word and the roles, and an admin may be playing."""

    id = serializers.IntegerField()
    code = serializers.CharField()
    status = serializers.SerializerMethodField()
    host = UserRefSerializer(allow_null=True)
    settings = serializers.DictField()
    members = serializers.SerializerMethodField()
    rounds = serializers.IntegerField(source="round_count")
    created_at = serializers.DateTimeField()
    changed_at = serializers.DateTimeField()
    closed_at = serializers.DateTimeField(allow_null=True)

    def get_status(self, room: Room) -> str:
        if room.closed_at is not None:
            return ROOM_CLOSED
        return ROOM_PLAYING if room.has_round else ROOM_OPEN

    def get_members(self, room: Room) -> list[dict[str, Any]]:
        return [{"name": m.name, "status": m.status, "away": m.away} for m in room.present_members]


class RoomListApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        status = serializers.ChoiceField(choices=[ROOM_OPEN, ROOM_PLAYING, ROOM_CLOSED], required=False)
        q = serializers.CharField(required=False, max_length=100)

    def get(self, request: Request) -> Response:
        rooms = room_list_for_manage(filters=_filters(self.FilterSerializer, request))
        return paginated_response(serializer_class=RoomOutputSerializer, rows=rooms, request=request, view=self)


class RoomCloseApi(ManageApi):
    def post(self, request: Request, room_id: int) -> Response:
        room_close_by_admin(user=request.user, room_id=room_id)
        return Response(RoomOutputSerializer(room_list_for_manage(filters={}).get(pk=room_id)).data)


# Stored games


class GameOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    created_at = serializers.DateTimeField()
    finished_at = serializers.DateTimeField(allow_null=True)
    game = serializers.CharField()
    mode = serializers.CharField()
    settings = serializers.DictField()
    host = UserRefSerializer()
    players = serializers.SerializerMethodField()

    def get_players(self, game: Game) -> list[str]:
        return [player.name for player in game.players.all()]


class GameListOutputSerializer(GameOutputSerializer):
    rounds = serializers.IntegerField(source="round_count")


class GameDetailOutputSerializer(GameOutputSerializer):
    totals = serializers.SerializerMethodField()
    rounds = serializers.SerializerMethodField()

    def get_totals(self, game: Game) -> list[dict[str, Any]]:
        players = sorted(game.players.all(), key=lambda player: (-player.total_points, player.seat))
        return [{"name": player.name, "points": player.total_points} for player in players]

    def get_rounds(self, game: Game) -> list[dict[str, Any]]:
        return [
            {
                "number": round_.number,
                "word": round_.word_text,
                "winner": round_.winner,
                "word_guessed": round_.word_guessed,
                "imposters": [row.player.name for row in round_.players.all() if row.is_imposter],
                "points": [{"name": row.player.name, "points": row.points} for row in round_.players.all()],
                "ballots": [
                    {
                        "number": ballot.number,
                        # A vote has one target; "also" is kept for the format and stays empty.
                        "votes": [
                            {"voter": vote.voter.name, "for": vote.target.name, "also": []}
                            for vote in ballot.votes.all()
                        ],
                        "out": ballot.out.name,
                    }
                    for ballot in round_.ballots.all()
                ],
            }
            for round_ in game.rounds.all()
        ]


class GameListApi(ManageApi):
    class FilterSerializer(serializers.Serializer):
        game = serializers.ChoiceField(choices=Game.Kind.choices, required=False)
        mode = serializers.ChoiceField(choices=Game.Mode.choices, required=False)
        q = serializers.CharField(required=False, max_length=100)

    def get(self, request: Request) -> Response:
        games = game_list_for_manage(filters=_filters(self.FilterSerializer, request))
        return paginated_response(serializer_class=GameListOutputSerializer, rows=games, request=request, view=self)


class GameDetailApi(ManageApi):
    def get(self, request: Request, game_id: int) -> Response:
        game = game_list_all_with_history().filter(pk=game_id).first()
        if game is None:
            raise Http404
        return Response(GameDetailOutputSerializer(game).data)

    def delete(self, request: Request, game_id: int) -> Response:
        game_delete(user=request.user, game_ids=[game_id])
        return Response(status=status.HTTP_204_NO_CONTENT)
