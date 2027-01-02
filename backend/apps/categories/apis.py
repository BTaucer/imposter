import uuid

from rest_framework import serializers, status
from rest_framework.exceptions import Throttled
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.categories.models import FORBIDDEN_PER_CARD, Category, TrioCard, Word, WordFeedback
from apps.categories.policies import CategoryPolicy
from apps.categories.selectors import category_list_with_usage
from apps.categories.services import card_draw, trio_card_draw, word_draw, word_feedback_save

MAX_ID = 2**63 - 1
MAX_CARDS = 30
MAX_TRIO_CARDS = 10


class CategoryListApi(APIView):
    class OutputSerializer(serializers.Serializer):
        id = serializers.IntegerField()
        name = serializers.CharField()
        icon = serializers.CharField()
        required_role = serializers.CharField()
        access = serializers.SerializerMethodField()
        words_left = serializers.SerializerMethodField()

        def get_access(self, category: Category) -> str:
            return CategoryPolicy.access(user=self.context["user"], category=category)

        def get_words_left(self, category: Category) -> int | None:
            return CategoryPolicy.words_left(user=self.context["user"], category=category)

    def get(self, request: Request) -> Response:
        categories = category_list_with_usage(user=request.user)
        return Response(self.OutputSerializer(categories, many=True, context={"user": request.user}).data)


class WordDrawApi(APIView):
    class InputSerializer(serializers.Serializer):
        categories = serializers.ListField(
            child=serializers.IntegerField(min_value=1, max_value=MAX_ID), max_length=100
        )

    class OutputSerializer(serializers.Serializer):
        id = serializers.IntegerField()
        category = serializers.IntegerField(source="category_id")
        text = serializers.CharField()
        hints = serializers.SerializerMethodField()

        def get_hints(self, word: Word) -> list[str]:
            return [hint.text for hint in word.initial_hints]

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        word = word_draw(user=request.user, category_ids=serializer.validated_data["categories"])
        # Names this round in later feedback. Nothing is stored for it now.
        return Response({**self.OutputSerializer(word).data, "round_id": str(uuid.uuid4())})


class CardDrawApi(APIView):
    class InputSerializer(serializers.Serializer):
        categories = serializers.ListField(
            child=serializers.IntegerField(min_value=1, max_value=MAX_ID), max_length=100
        )
        count = serializers.IntegerField(min_value=1, max_value=MAX_CARDS)
        forbidden = serializers.BooleanField()

    class OutputSerializer(serializers.Serializer):
        id = serializers.IntegerField()
        text = serializers.CharField()
        forbidden = serializers.SerializerMethodField()

        def get_forbidden(self, word: Word) -> list[str]:
            # Only prefetched when forbidden words are on.
            return [f.text for f in getattr(word, "initial_forbidden_words", [])[:FORBIDDEN_PER_CARD]]

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        words = card_draw(
            user=request.user, category_ids=data["categories"], count=data["count"], forbidden=data["forbidden"]
        )
        return Response(self.OutputSerializer(words, many=True).data)


class TrioCardWordOutputSerializer(serializers.Serializer):
    """One word of a Sveta Trojka card: the word's id and text, and how to show it."""

    id = serializers.IntegerField(source="word_id")
    text = serializers.CharField(source="word.text")
    method = serializers.CharField()


class TrioCardDrawApi(APIView):
    class InputSerializer(serializers.Serializer):
        categories = serializers.ListField(
            child=serializers.IntegerField(min_value=1, max_value=MAX_ID), max_length=100
        )
        count = serializers.IntegerField(min_value=1, max_value=MAX_TRIO_CARDS)

    class OutputSerializer(serializers.Serializer):
        id = serializers.IntegerField()
        category = serializers.IntegerField(source="category_id")
        words = serializers.SerializerMethodField()

        def get_words(self, card: TrioCard) -> list[dict]:
            return TrioCardWordOutputSerializer(card.words.all(), many=True).data

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        cards = trio_card_draw(user=request.user, category_ids=data["categories"], count=data["count"])
        return Response(self.OutputSerializer(cards, many=True).data)


class WordFeedbackApi(APIView):
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "word_feedback"

    class InputSerializer(serializers.Serializer):
        word = serializers.IntegerField(min_value=1, max_value=MAX_ID)
        round_id = serializers.UUIDField()
        rating = serializers.ChoiceField(choices=WordFeedback.Rating.choices)
        comment = serializers.CharField(max_length=1000, allow_blank=True, default="")

    def throttled(self, request: Request, wait: float | None) -> None:
        error = Throttled(detail="Previše ocjena u kratkom vremenu. Pokušaj ponovno kasnije.")
        error.wait = wait  # for the Retry-After header
        raise error

    def post(self, request: Request) -> Response:
        serializer = self.InputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        word_feedback_save(
            user=request.user,
            word_id=data["word"],
            round_id=data["round_id"],
            rating=data["rating"],
            comment=data["comment"],
        )
        return Response(status=status.HTTP_204_NO_CONTENT)
