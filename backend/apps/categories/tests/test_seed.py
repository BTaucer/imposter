import json
from pathlib import Path

import pytest

from apps.categories.models import Category, CategoryIcon, Hint, Word

pytestmark = pytest.mark.django_db

SEED_HINTS = Path(__file__).parent.parent / "migrations" / "seed_hints.json"


def test_seed_migration_loaded_the_starting_content() -> None:
    category = Category.objects.get()
    assert (category.name, category.icon) == ("Općenito", CategoryIcon.SHAPES)
    assert (category.required_role, category.daily_limit) == (Category.RequiredRole.BASIC, None)
    assert category.words.count() == Word.objects.count() == 152
    words = list(category.words.order_by("pk"))
    assert (words[0].text, words[-1].text) == ("Pizza", "Karma")
    # The hint each word had in its old column comes first.
    first = [word.hints.order_by("created_at", "pk").first().text for word in (words[0], words[-1])]
    assert first == ["okruglo", "povratak"]


def test_seed_hints_are_all_in() -> None:
    seed = json.loads(SEED_HINTS.read_text(encoding="utf-8"))
    assert Word.objects.filter(text__in=seed).count() == len(seed)
    for word in Word.objects.prefetch_related("hints"):
        stored = [hint.text.lower() for hint in word.hints.all()]
        assert {text.lower() for text in seed.get(word.text, [])} <= set(stored), word.text
        assert len(stored) == len(set(stored)), word.text
    assert not Hint.objects.exclude(status=Hint.Status.INITIAL).exists()
