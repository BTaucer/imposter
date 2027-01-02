from typing import Any

from apps.categories.models import Category, ForbiddenWord, Hint, Word


def make_word(
    category: Category, text: str, *, hints: tuple[str, ...] = ("h",), forbidden: tuple[str, ...] = (), **fields: Any
) -> Word:
    word = Word.objects.create(category=category, text=text, **fields)
    Hint.objects.bulk_create([Hint(word=word, text=hint) for hint in hints])
    add_forbidden(word, *forbidden)
    return word


def add_forbidden(word: Word, *texts: str, status: str = ForbiddenWord.Status.INITIAL) -> list[ForbiddenWord]:
    return ForbiddenWord.objects.bulk_create([ForbiddenWord(word=word, text=text, status=status) for text in texts])
