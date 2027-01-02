import secrets
from collections.abc import Sequence
from typing import Any
from uuid import UUID

from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.db.models import Max
from django.shortcuts import get_object_or_404
from django.utils import timezone

from apps.categories.models import (
    WORDS_PER_TRIO_CARD,
    Category,
    ForbiddenWord,
    Hint,
    TrioCard,
    TrioCardWord,
    Word,
    WordDraw,
    WordFeedback,
)
from apps.categories.policies import CategoryAccess, CategoryPolicy, ContentPolicy
from apps.categories.selectors import (
    category_list_all,
    category_list_with_usage,
    forbidden_word_list_all,
    hint_list_all,
    trio_card_list_all,
    trio_card_list_for_draw,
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
NO_TRIO_CARDS = "Odabrane kategorije nemaju kartica za Svetu Trojku. Odaberi drugu."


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
    imposter = WordDraw.Game.IMPOSTER
    WordDraw.objects.bulk_create(
        [
            WordDraw(user=user, word=word, game=imposter),
            *(WordDraw(user=other, word=word, own=False, game=imposter) for other in others),
        ]
    )
    return word


@transaction.atomic
def card_draw(*, user: User, category_ids: list[int], count: int, forbidden: bool) -> list[Word]:
    """Draw words for up to `count` Pogađaj cards, from all the chosen categories together.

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
    WordDraw.objects.bulk_create([WordDraw(user=user, word=word, game=WordDraw.Game.GUESS) for word in words])
    return words


@transaction.atomic
def trio_card_draw(*, user: User, category_ids: list[int], count: int) -> list[TrioCard]:
    """Draw up to `count` Sveta Trojka cards from all the chosen categories together.

    Each of a card's three words is a draw that counts against the category's daily limit,
    so a card needs three words left in it.
    """
    user = user_lock(user=user)
    cards: list[TrioCard] = []
    for category in _open_categories(user=user, category_ids=category_ids):
        left = CategoryPolicy.words_left(user=user, category=category)
        wanted = count if left is None else min(count, left // WORDS_PER_TRIO_CARD)
        if wanted:
            cards += trio_card_list_for_draw(user=user, category=category, count=wanted)
    if not cards:
        raise ApplicationError(NO_TRIO_CARDS)
    secrets.SystemRandom().shuffle(cards)
    cards.sort(key=lambda card: card.times_drawn)  # stable: random among the equally often drawn
    cards = cards[:count]
    WordDraw.objects.bulk_create(
        WordDraw(user=user, word=row.word, game=WordDraw.Game.TRIO, trio_card=card)
        for card in cards
        for row in card.words.all()
    )
    return cards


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
        raise PermissionDenied("Only admins can edit categories and words.")


@transaction.atomic
def category_create(
    *,
    user: User,
    name: str,
    icon: str,
    required_role: str,
    daily_limit: int | None,
    active: bool,
    position: int | None = None,
) -> Category:
    """Without a `position`, the category goes after all the others."""
    _check_can_manage(user=user)
    if position is None:
        last = category_list_all().aggregate(last=Max("position"))["last"]
        position = 0 if last is None else last + 1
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
    category = get_object_or_404(category_list_all().select_for_update(), pk=category_id)
    for field, value in data.items():
        setattr(category, field, value)
    category.full_clean()
    category.save()
    return category


@transaction.atomic
def category_order(*, user: User, category_ids: list[int]) -> None:
    """Put every category in the given order. The list must name each of them once."""
    _check_can_manage(user=user)
    categories = {category.pk: category for category in category_list_all().select_for_update()}
    if len(category_ids) != len(set(category_ids)) or set(category_ids) != categories.keys():
        raise ApplicationError("Poredak mora navesti svaku kategoriju točno jednom.")
    now = timezone.now()
    for position, category_id in enumerate(category_ids):
        categories[category_id].position = position
        categories[category_id].updated_at = now
    category_list_all().bulk_update(categories.values(), ["position", "updated_at"])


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
def word_bulk_create(*, user: User, category: Category, texts: list[str]) -> tuple[list[Word], list[str]]:
    """Add many words at once, without hints. Returns the new words and the texts skipped.

    A text is skipped when it is empty or the category already has it, in any letter case.
    """
    _check_can_manage(user=user)
    category = get_object_or_404(category_list_all().select_for_update(), pk=category.pk)
    taken = {text.lower() for text in word_list_all().filter(category=category).values_list("text", flat=True)}
    new: list[Word] = []
    skipped: list[str] = []
    for text in texts:
        cleaned = text.strip()
        if not cleaned or cleaned.lower() in taken:
            skipped.append(text)
            continue
        taken.add(cleaned.lower())
        word = Word(category=category, text=cleaned, active=True)
        word.full_clean()
        new.append(word)
    return Word.objects.bulk_create(new), skipped


@transaction.atomic
def word_update(*, user: User, word_id: int, data: dict[str, Any]) -> Word:
    _check_can_manage(user=user)
    word = get_object_or_404(word_list_all().select_for_update(), pk=word_id)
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
    hint = get_object_or_404(hint_list_all().select_for_update(), pk=hint_id)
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
    forbidden_word = get_object_or_404(forbidden_word_list_all().select_for_update(), pk=forbidden_word_id)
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


def _trio_card_check(*, category: Category, words: list[dict[str, Any]]) -> None:
    """`words` are `{"word": Word, "method": str}`, from the easiest to the hardest."""
    if len(words) != WORDS_PER_TRIO_CARD:
        raise ApplicationError("Kartica mora imati točno tri riječi.")
    if len({item["word"].pk for item in words}) != WORDS_PER_TRIO_CARD:
        raise ApplicationError("Riječi na kartici moraju biti različite.")
    if any(item["word"].category_id != category.pk for item in words):
        raise ApplicationError("Riječi na kartici moraju biti iz njezine kategorije.")


def _trio_card_words_set(*, card: TrioCard, words: list[dict[str, Any]]) -> None:
    card.words.all().delete()
    rows = [
        TrioCardWord(card=card, position=position, word=item["word"], method=item["method"])
        for position, item in enumerate(words, start=1)
    ]
    for row in rows:
        row.full_clean(exclude=["card"])
    TrioCardWord.objects.bulk_create(rows)


@transaction.atomic
def trio_card_create(*, user: User, category: Category, words: list[dict[str, Any]], active: bool = True) -> TrioCard:
    """A Sveta Trojka card of three different words of `category`, from the easiest to the hardest."""
    _check_can_manage(user=user)
    _trio_card_check(category=category, words=words)
    card = TrioCard(category=category, active=active)
    card.full_clean()
    card.save()
    _trio_card_words_set(card=card, words=words)
    return card


@transaction.atomic
def trio_card_update(*, user: User, card_id: int, data: dict[str, Any]) -> TrioCard:
    """Change any of `category`, `active` and `words`; the words must fit the category afterwards."""
    _check_can_manage(user=user)
    card = get_object_or_404(trio_card_list_all().select_for_update(), pk=card_id)
    category = data.get("category", card.category)
    words = data.get("words")
    if words is None:
        rows = card.words.select_related("word").order_by("position")
        current = [{"word": row.word, "method": row.method} for row in rows]
        _trio_card_check(category=category, words=current)
    else:
        _trio_card_check(category=category, words=words)
    card.category = category
    card.active = data.get("active", card.active)
    card.full_clean()
    card.save()
    if words is not None:
        _trio_card_words_set(card=card, words=words)
    return card


@transaction.atomic
def trio_card_delete(*, user: User, card_ids: list[int]) -> None:
    _check_can_manage(user=user)
    trio_card_list_all().filter(pk__in=card_ids).delete()
