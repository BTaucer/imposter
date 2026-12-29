from typing import Any

from apps.categories.models import Category, Hint, Word


def make_word(category: Category, text: str, *, hints: tuple[str, ...] = ("h",), **fields: Any) -> Word:
    word = Word.objects.create(category=category, text=text, **fields)
    Hint.objects.bulk_create([Hint(word=word, text=hint) for hint in hints])
    return word
