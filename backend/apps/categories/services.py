import secrets
from collections.abc import Sequence
from typing import Any
from uuid import UUID

from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.utils import timezone

from apps.categories.models import Category, ForbiddenWord, Hint, Word, WordDraw, WordFeedback
from apps.categories.policies import CategoryAccess, CategoryPolicy, ContentPolicy
from apps.categories.selectors import (
    category_list_all,
    category_list_with_usage,
    forbidden_word_list_all,
    hint_list_all,
    word_feedback_list_all,
    word_get,
    word_list_all,
    word_list_for_cards,
    word_next_for_players,
)
from apps.core.exceptions import ApplicationError
from apps.games.models import Game
from apps.games.selectors import round_list_all, round_player_list_all
from apps.users.models import User
from apps.users.selectors import user_lock


FEEDBACK_REFUSED = "Ovu rundu nije moguće ocijeniti."


def _open_categories(*, user: User, category_ids: list[int]) -> list[Category]:
    """The chosen categories this player may draw from right now; at least one."""
    chosen = list(category_list_with_usage(user=user).filter(pk__in=category_ids))
    access = [CategoryPolicy.access(user=user, category=category) for category in chosen]
    playable = [c for c, a in zip(chosen, access, strict=True) if a == CategoryAccess.OPEN]
    if playable:
        return playable
    if CategoryAccess.USED_UP in access:
        raise ApplicationError("Današnje besplatne riječi su potrošene. Odaberi drugu kategoriju.")
    raise ApplicationError("Za igru odaberi barem jednu kategoriju.")


def _word_or_error(word: Word | None) -> Word:
    if word is None:
        raise ApplicationError("Ova kategorija trenutno nema riječi. Odaberi drugu.")
    return word


@transaction.atomic
def word_draw(*, user: User, category_ids: list[int], others: Sequence[User] = ()) -> Word:
    """Draw the secret word of a round. It counts against the category's daily limit.

    `others` play the round on their own accounts. The word is new to them too if there is
    such a word, but the categories and the limit are only the drawing user's.
    """
    user = user_lock(user=user)  # two taps at once must not both pass the limit
    category = secrets.choice(_open_categories(user=user, category_ids=category_ids))
    word = _word_or_error(word_next_for_players(players=[user, *others], category=category))
    WordDraw.objects.bulk_create(
        [WordDraw(user=user, word=word), *(WordDraw(user=other, word=word, own=False) for other in others)]
    )
    return word


@transaction.atomic
def card_draw(*, user: User, category_ids: list[int], count: int, forbidden: bool) -> list[Word]:
    """Draw words for up to `count` Alias cards, from all the chosen categories together.

    Each counts against its category's daily limit, like the word of an Imposter round.
    There are fewer when the words or the limits run out. With `forbidden`, only words
    that have enough forbidden words come.
    """
    user = user_lock(user=user)
    words: list[Word] = []
    for category in _open_categories(user=user, category_ids=category_ids):
        left = CategoryPolicy.words_left(user=user, category=category)
        wanted = count if left is None else min(count, left)
        words += word_list_for_cards(user=user, category=category, count=wanted, forbidden=forbidden)
    if not words:
        raise ApplicationError("Odabrane kategorije nemaju riječi za Alias. Odaberi drugu.")
    secrets.SystemRandom().shuffle(words)
    words.sort(key=lambda word: word.times_drawn)  # stable: random among the equally often drawn
    words = words[:count]
    WordDraw.objects.bulk_create([WordDraw(user=user, word=word) for word in words])
    return words


@transaction.atomic
def word_feedback_save(*, user: User, word_id: int, round_id: UUID, rating: str, comment: str) -> WordFeedback:
    """A player's opinion of a round's word and hint.

    One row per round and user: a later call changes the rating and comment of the first.
    A round played on one phone has one opinion, its account's; an online round has one
    from each of its players.
    """
    word = word_get(word_id=word_id)
    comment = comment if rating == WordFeedback.Rating.DOWN else ""
    _check_may_rate(user=user, word=word, round_id=round_id)
    # Safe against two calls at once: the unique pair lets only one of them create.
    feedback, created = WordFeedback.objects.get_or_create(
        round_id=round_id, user=user, defaults={"word": word, "rating": rating, "comment": comment}
    )
    if created:
        return feedback
    feedback = word_feedback_list_all().select_for_update().get(pk=feedback.pk)
    if feedback.word_id != word.pk:
        raise ApplicationError(FEEDBACK_REFUSED)
    feedback.rating = rating
    feedback.comment = comment
    feedback.full_clean()
    feedback.save()
    return feedback


def _check_may_rate(*, user: User, word: Word, round_id: UUID) -> None:
    online = round_list_all().filter(key=round_id, game__mode=Game.Mode.ONLINE).first()
    if online is not None:
        if online.word_id != word.pk or not round_player_list_all().filter(round=online, player__user=user):
            raise ApplicationError(FEEDBACK_REFUSED)
    # A row of somebody else, or of a deleted account, takes a one-phone round.
    elif word_feedback_list_all().filter(round_id=round_id).exclude(user=user).exists():
        raise ApplicationError(FEEDBACK_REFUSED)


@transaction.atomic
def word_feedback_delete(*, user: User, feedback_ids: list[int]) -> None:
    _check_can_manage(user=user)
    word_feedback_list_all().filter(pk__in=feedback_ids).delete()


def _check_can_manage(*, user: User) -> None:
    if not ContentPolicy.can_manage(user=user):
        raise PermissionDenied("Only staff can edit categories and words.")


@transaction.atomic
def category_create(
    *, user: User, name: str, icon: str, required_role: str, daily_limit: int | None, position: int, active: bool
) -> Category:
    _check_can_manage(user=user)
    category = Category(
        name=name,
        icon=icon,
        required_role=required_role,
        daily_limit=daily_limit,
        position=position,
        active=active,
    )
    category.full_clean()
    category.save()
    return category


@transaction.atomic
def category_update(*, user: User, category_id: int, data: dict[str, Any]) -> Category:
    _check_can_manage(user=user)
    category = category_list_all().select_for_update().get(pk=category_id)
    for field, value in data.items():
        setattr(category, field, value)
    category.full_clean()
    category.save()
    return category


@transaction.atomic
def category_delete(*, user: User, category_ids: list[int]) -> None:
    """Their words, and the record of who drew them, go too."""
    _check_can_manage(user=user)
    category_list_all().filter(pk__in=category_ids).delete()


@transaction.atomic
def word_create(*, user: User, category: Category, text: str, active: bool) -> Word:
    _check_can_manage(user=user)
    word = Word(category=category, text=text, active=active)
    word.full_clean()
    word.save()
    return word


@transaction.atomic
def word_update(*, user: User, word_id: int, data: dict[str, Any]) -> Word:
    _check_can_manage(user=user)
    word = word_list_all().select_for_update().get(pk=word_id)
    for field, value in data.items():
        setattr(word, field, value)
    word.full_clean()
    word.save()
    return word


@transaction.atomic
def word_delete(*, user: User, word_ids: list[int]) -> None:
    _check_can_manage(user=user)
    word_list_all().filter(pk__in=word_ids).delete()


@transaction.atomic
def hint_create(*, user: User, word: Word, text: str, status: str) -> Hint:
    _check_can_manage(user=user)
    hint = Hint(word=word, text=text, status=status)
    hint.full_clean()
    hint.save()
    return hint


@transaction.atomic
def hint_update(*, user: User, hint_id: int, data: dict[str, Any]) -> Hint:
    _check_can_manage(user=user)
    hint = hint_list_all().select_for_update().get(pk=hint_id)
    for field, value in data.items():
        setattr(hint, field, value)
    hint.full_clean()
    hint.save()
    return hint


@transaction.atomic
def hint_delete(*, user: User, hint_ids: list[int]) -> None:
    _check_can_manage(user=user)
    hint_list_all().filter(pk__in=hint_ids).delete()


@transaction.atomic
def hint_use(*, user: User, hint_ids: list[int]) -> int:
    """Put suggested hints into the game. Returns how many changed."""
    _check_can_manage(user=user)
    suggested = hint_list_all().suggested().filter(pk__in=hint_ids)
    return suggested.update(status=Hint.Status.INITIAL, updated_at=timezone.now())


@transaction.atomic
def forbidden_word_create(*, user: User, word: Word, text: str, status: str) -> ForbiddenWord:
    _check_can_manage(user=user)
    forbidden_word = ForbiddenWord(word=word, text=text, status=status)
    forbidden_word.full_clean()
    forbidden_word.save()
    return forbidden_word


@transaction.atomic
def forbidden_word_update(*, user: User, forbidden_word_id: int, data: dict[str, Any]) -> ForbiddenWord:
    _check_can_manage(user=user)
    forbidden_word = forbidden_word_list_all().select_for_update().get(pk=forbidden_word_id)
    for field, value in data.items():
        setattr(forbidden_word, field, value)
    forbidden_word.full_clean()
    forbidden_word.save()
    return forbidden_word


@transaction.atomic
def forbidden_word_delete(*, user: User, forbidden_word_ids: list[int]) -> None:
    _check_can_manage(user=user)
    forbidden_word_list_all().filter(pk__in=forbidden_word_ids).delete()


@transaction.atomic
def forbidden_word_use(*, user: User, forbidden_word_ids: list[int]) -> int:
    """Put suggested forbidden words into the game. Returns how many changed."""
    _check_can_manage(user=user)
    suggested = forbidden_word_list_all().suggested().filter(pk__in=forbidden_word_ids)
    return suggested.update(status=ForbiddenWord.Status.INITIAL, updated_at=timezone.now())
