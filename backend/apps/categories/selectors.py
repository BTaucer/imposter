from collections.abc import Iterable

from django.db.models import Count, Exists, F, Func, IntegerField, OuterRef, Prefetch, QuerySet, Subquery
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone

from apps.categories.models import (
    Category,
    CategoryQuerySet,
    ForbiddenWord,
    ForbiddenWordQuerySet,
    Hint,
    HintQuerySet,
    TrioCard,
    TrioCardQuerySet,
    TrioCardWord,
    Word,
    WordDraw,
    WordDrawQuerySet,
    WordFeedback,
    WordQuerySet,
)
from apps.categories.policies import role_reaches
from apps.users.models import User


def category_list_all() -> CategoryQuerySet:
    """Every category, retired ones included. For staff editing."""
    return Category.objects.all()


def category_list_all_with_word_count() -> CategoryQuerySet:
    """Every category with its number of words as `word_count`, and of active ones as `active_word_count`.

    For the admin.
    """
    return category_list_all().annotate(
        word_count=_count_per(word_list_all(), "category"),
        active_word_count=_count_per(word_list_all().active(), "category"),
    )


def category_list(*, user: User | None) -> CategoryQuerySet:
    """Active categories, for a signed-in user. Closed ones are listed too, only their words are not given.

    Admin categories are the exception: only admins know about them.
    """
    # An anonymous user is not active either.
    if user is None or not user.is_active:
        return Category.objects.none()
    categories = category_list_all().active()
    admin = Category.RequiredRole.ADMIN
    if role_reaches(user=user, required_role=admin):
        return categories
    return categories.exclude(required_role=admin)


def word_list_all() -> WordQuerySet:
    """Every word, unscoped. For staff editing and for drawing a word."""
    return Word.objects.all()


def word_list_all_with_counts() -> WordQuerySet:
    """Every word with its category and `initial_hint_count`, `suggested_hint_count`,
    `initial_forbidden_word_count`, `suggested_forbidden_word_count` and `draw_count` (own draws).

    For the admin.
    """
    return (
        word_list_all()
        .select_related("category")
        .annotate(
            initial_hint_count=_count_per(hint_list_all().initial(), "word"),
            suggested_hint_count=_count_per(hint_list_all().suggested(), "word"),
            initial_forbidden_word_count=_count_per(forbidden_word_list_all().initial(), "word"),
            suggested_forbidden_word_count=_count_per(forbidden_word_list_all().suggested(), "word"),
            draw_count=_count_per(word_draw_list_all().own(), "word"),
        )
    )


def hint_list_all() -> HintQuerySet:
    """Every hint, suggested ones included. For staff editing."""
    return Hint.objects.all()


def forbidden_word_list_all() -> ForbiddenWordQuerySet:
    """Every forbidden word, suggested ones included. For staff editing."""
    return ForbiddenWord.objects.all()


def _initial_hints(lookup: str, order: str) -> Prefetch:
    """The hints a word is played with, as `initial_hints`."""
    return Prefetch(lookup, queryset=hint_list_all().initial().order_by(order), to_attr="initial_hints")


def word_get(*, word_id: int) -> Word:
    """One word, retired ones included: it may have been retired after it was drawn."""
    return get_object_or_404(word_list_all(), pk=word_id)


def word_drawn_get(*, user: User, word_id: int) -> Word | None:
    """The word, if the user has ever drawn it themselves; None otherwise."""
    drawn = word_draw_list(user=user).own().filter(word=OuterRef("pk"))
    return word_list_all().filter(Exists(drawn), pk=word_id).first()


def word_feedback_list_all() -> QuerySet[WordFeedback]:
    """All feedback. For staff."""
    return WordFeedback.objects.all()


def word_draw_list_all() -> WordDrawQuerySet:
    """Everybody's draws. For drawing a word that several players share."""
    return WordDraw.objects.all()


def word_draw_list(*, user: User | None) -> WordDrawQuerySet:
    """The words the user got, also in online rounds of other hosts; `own()` leaves those out."""
    if user is None or not user.is_authenticated:
        return WordDraw.objects.none()
    return word_draw_list_all().filter(user=user)


def _count_per(rows: QuerySet, field: str) -> Coalesce:
    counted = rows.filter(**{field: OuterRef("pk")}).order_by().values(field).annotate(n=Count("pk"))
    return Coalesce(Subquery(counted.values("n"), output_field=IntegerField()), 0)


def category_list_with_usage(*, user: User | None) -> CategoryQuerySet:
    """Playable categories in display order, with how many words the user drew today as `used_today`.

    One without words, such as a category staff has just added, is left out.
    """
    midnight = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    draws_today = word_draw_list(user=user).own().since(midnight)
    return (
        category_list(user=user)
        .filter(Exists(word_list_all().playable().filter(category=OuterRef("pk"))))
        .annotate(used_today=_count_per(draws_today, "word__category"))
        .order_by("position", "pk")
    )


def word_next_for_players(*, players: Iterable[User], category: Category) -> Word | None:
    """A random playable word among those the players together got least often, so none repeats too early.

    Its `initial_hints` come in a random order.
    """
    times_drawn = _count_per(word_draw_list_all().filter(user__in=players), "word")
    return (
        word_list_all()
        .playable()
        .filter(category=category)
        .annotate(times_drawn=times_drawn)
        .order_by("times_drawn", "?")
        .prefetch_related(_initial_hints("hints", "?"))
    ).first()


def word_list_for_cards(*, user: User, category: Category, count: int, forbidden: bool) -> list[Word]:
    """Up to `count` random words of the category for Alias cards, those the user got least often first.

    Each has its `times_drawn`. With `forbidden`, each also has its `initial_forbidden_words` in a random order.
    """
    words = word_list_all().for_cards(forbidden=forbidden).filter(category=category)
    times_drawn = _count_per(word_draw_list(user=user), "word")
    words = words.annotate(times_drawn=times_drawn).order_by("times_drawn", "?")
    if forbidden:
        initial = forbidden_word_list_all().initial().order_by("?")
        words = words.prefetch_related(Prefetch("forbidden_words", queryset=initial, to_attr="initial_forbidden_words"))
    return list(words[:count])


def trio_card_list_all() -> TrioCardQuerySet:
    """Every Sveta Trojka card, inactive ones included. For staff editing and for drawing."""
    return TrioCard.objects.all()


def trio_card_words_prefetch() -> Prefetch:
    """A card's `words` in order, each with its word."""
    return Prefetch("words", queryset=TrioCardWord.objects.select_related("word").order_by("position"))


def trio_card_list_for_draw(*, user: User, category: Category, count: int) -> list[TrioCard]:
    """Up to `count` random playable cards of the category, those whose words the user got least often first.

    Each has its `times_drawn` and its `words` in order.
    """
    drawn = (
        word_draw_list(user=user)
        .filter(word__trio_card_words__card=OuterRef("pk"))
        .order_by()
        .annotate(n=Func(F("pk"), function="COUNT"))
        .values("n")
    )
    cards = (
        trio_card_list_all()
        .playable()
        .filter(category=category)
        .annotate(times_drawn=Coalesce(Subquery(drawn, output_field=IntegerField()), 0))
        .order_by("times_drawn", "?")
        .prefetch_related(trio_card_words_prefetch())
    )
    return list(cards[:count])
