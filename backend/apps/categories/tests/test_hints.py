from typing import Any

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from rest_framework.test import APIClient

from apps.categories.models import Category, Hint, Word
from apps.categories.selectors import category_list_with_usage, word_next_for_players
from apps.categories.services import hint_create, hint_update, hint_use, word_draw
from apps.categories.tests.helpers import make_word
from apps.core.exceptions import ApplicationError
from apps.games.tests.helpers import make_user
from apps.users.models import User

pytestmark = pytest.mark.django_db

@pytest.fixture
def category() -> Category:
    Category.objects.all().delete()  # the seeded one; rolled back after the test
    return Category.objects.create(name="Test")


@pytest.fixture
def admin_user() -> User:
    return make_user(staff=True)


def draw(user: User, category: Category) -> Any:
    client = APIClient()
    client.force_login(user)
    return client.post("/api/words/draw/", {"categories": [category.pk]}, format="json")


def texts(word: Word) -> list[tuple[str, str]]:
    return list(word.hints.order_by("pk").values_list("text", "status"))


def test_draw_gives_every_initial_hint_and_no_suggested_one(category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", hints=("pekara", "mrvice", "tost"))
    Hint.objects.create(word=word, text="kvasac", status=Hint.Status.SUGGESTED)
    for _ in range(10):
        body = draw(admin_user, category).json()
        assert sorted(body["hints"]) == ["mrvice", "pekara", "tost"]
        assert "hint" not in body


def test_draw_order_is_random(category: Category, admin_user: User) -> None:
    make_word(category, "Kruh", hints=("a", "b", "c", "d"))
    first = {word_draw(user=admin_user, category_ids=[category.pk]).initial_hints[0].text for _ in range(100)}
    assert first == {"a", "b", "c", "d"}  # a miss by chance: about 1 in 10^12


@pytest.mark.parametrize("hints", [(), ("s",)])
def test_a_word_without_an_initial_hint_is_not_playable(
    category: Category, admin_user: User, hints: tuple[str, ...]
) -> None:
    word = make_word(category, "Kruh", hints=hints)
    word.hints.update(status=Hint.Status.SUGGESTED)
    assert not category_list_with_usage(user=admin_user).exists()
    assert word_next_for_players(players=[admin_user], category=category) is None
    with pytest.raises(ApplicationError):
        word_draw(user=admin_user, category_ids=[category.pk])

    make_word(category, "Sol")
    assert category_list_with_usage(user=admin_user).exists()
    for _ in range(5):
        assert word_draw(user=admin_user, category_ids=[category.pk]).text == "Sol"


@pytest.mark.parametrize("hints", [1, 20])
def test_draw_queries_do_not_grow_with_hints(
    category: Category, admin_user: User, django_assert_num_queries: Any, hints: int
) -> None:
    make_word(category, "Kruh", hints=tuple(f"h{i}" for i in range(hints)))
    client = APIClient()
    client.force_authenticate(admin_user)
    # Savepoint, user lock, categories, the word, its hints, the draw, release.
    with django_assert_num_queries(7):
        response = client.post("/api/words/draw/", {"categories": [category.pk]}, format="json")
    assert len(response.json()["hints"]) == hints


def test_hint_is_unique_per_word_whatever_the_case(category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", hints=("Peć",))
    make_word(category, "Pizza", hints=("peć",))  # another word may have it
    with pytest.raises(ValidationError, match="već ima taj trag"):
        hint_create(user=admin_user, word=word, text="PEĆ", status=Hint.Status.SUGGESTED)
    other = hint_create(user=admin_user, word=word, text="brašno", status=Hint.Status.INITIAL)
    with pytest.raises(ValidationError):
        hint_update(user=admin_user, hint_id=other.pk, data={"text": "peć"})
    with pytest.raises(IntegrityError):
        Hint.objects.create(word=word, text="peć")


def test_status_is_constrained(category: Category) -> None:
    make_word(category, "Kruh")
    with pytest.raises(IntegrityError):
        Hint.objects.update(status="nope")


def test_hint_use_counts_only_what_changes(category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", hints=("a",))
    new = Hint.objects.create(word=word, text="b", status=Hint.Status.SUGGESTED)
    assert hint_use(user=admin_user, hint_ids=list(word.hints.values_list("pk", flat=True))) == 1
    new.refresh_from_db()
    assert new.status == Hint.Status.INITIAL
    assert new.updated_at > new.created_at
