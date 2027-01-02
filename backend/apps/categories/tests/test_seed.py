import json
from pathlib import Path

import pytest

from apps.categories.models import Category, CategoryIcon, ForbiddenWord, Hint, Word

pytestmark = pytest.mark.django_db

MIGRATIONS = Path(__file__).parent.parent / "migrations"
SEED_HINTS = MIGRATIONS / "seed_hints.json"
SEED_GENERAL = MIGRATIONS / "seed_general.json"


def test_seed_migration_loaded_the_starting_content() -> None:
    category = Category.objects.get()
    assert (category.name, category.icon) == ("Općenito", CategoryIcon.SHAPES)
    assert (category.required_role, category.daily_limit) == (Category.RequiredRole.BASIC, None)
    first = json.loads((MIGRATIONS / "seed_categories.json").read_text(encoding="utf-8"))[0]["words"]
    general = json.loads(SEED_GENERAL.read_text(encoding="utf-8"))
    texts = {word["text"] for word in first} | {entry["text"] for entry in general}
    assert set(category.words.values_list("text", flat=True)) == texts
    assert category.words.count() == Word.objects.count() == len(texts)
    # The hint each word had in its old column comes first.
    words = [category.words.get(text=text) for text in ("Pizza", "Karma")]
    assert [word.hints.order_by("created_at", "pk").first().text for word in words] == ["okruglo", "povratak"]


def test_seed_hints_are_all_in() -> None:
    seed = json.loads(SEED_HINTS.read_text(encoding="utf-8"))
    assert Word.objects.filter(text__in=seed).count() == len(seed)
    for word in Word.objects.prefetch_related("hints"):
        stored = [hint.text.lower() for hint in word.hints.all()]
        assert {text.lower() for text in seed.get(word.text, [])} <= set(stored), word.text
        assert len(stored) == len(set(stored)), word.text
    assert not Hint.objects.exclude(status=Hint.Status.INITIAL).exists()


def test_seed_general_is_all_in() -> None:
    seed = {entry["text"]: entry for entry in json.loads(SEED_GENERAL.read_text(encoding="utf-8"))}
    words = Word.objects.filter(category__name="Općenito", text__in=seed).prefetch_related("hints", "forbidden_words")
    assert len(words) == len(seed)
    for word in words:
        for field, rows in [("hints", word.hints.all()), ("forbidden", word.forbidden_words.all())]:
            stored = [row.text.lower() for row in rows]
            assert {text.lower() for text in seed[word.text][field]} <= set(stored), (word.text, field)
            assert len(stored) == len(set(stored)), (word.text, field)
    assert not ForbiddenWord.objects.exclude(status=ForbiddenWord.Status.INITIAL).exists()
