"""Categories and words."""

import uuid
from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.categories.models import Category, ForbiddenWord, Hint, Word, WordDraw, WordFeedback
from apps.categories.tests.helpers import add_forbidden, make_word
from apps.users.models import User

pytestmark = pytest.mark.django_db

CATEGORIES = "/api/manage/categories/"
WORDS = "/api/manage/words/"


@pytest.fixture
def category() -> Category:
    Category.objects.all().delete()  # the seeded ones; rolled back after the test
    category = Category.objects.create(name="Test", position=0)
    make_word(category, "one")
    make_word(category, "two", active=False)
    return category


def texts(response: Any) -> list[str]:
    assert response.status_code == 200, response.json()
    return [row["text"] for row in response.json()["results"]]


def test_category_list_counts_words_without_n_plus_one(
    api: APIClient, category: Category, django_assert_max_num_queries: Any
) -> None:
    for i in range(4):
        make_word(Category.objects.create(name=f"c{i}", position=i + 1), "w")
    # Session and user, the rows, saving the session in a savepoint.
    with django_assert_max_num_queries(6):
        body = api.get(CATEGORIES).json()
    assert [row["name"] for row in body] == ["Test", "c0", "c1", "c2", "c3"]
    assert body[0] == {
        "id": category.pk,
        "name": "Test",
        "icon": "shapes",
        "required_role": "basic",
        "daily_limit": None,
        "position": 0,
        "active": True,
        "word_count": 2,
        "active_word_count": 1,
    }


def test_create_a_category_last_and_edit_it(api: APIClient, category: Category) -> None:
    data = {"name": "New", "icon": "star", "required_role": "basic", "daily_limit": 5, "active": True}
    response = api.post(CATEGORIES, data, format="json")
    assert response.status_code == 201
    made = response.json()
    assert (made["position"], made["word_count"], made["daily_limit"]) == (1, 0, 5)

    response = api.patch(f"{CATEGORIES}{made['id']}/", {"required_role": "premium", "daily_limit": None}, format="json")
    assert response.status_code == 200
    assert (response.json()["required_role"], response.json()["daily_limit"], response.json()["icon"]) == (
        "premium",
        None,
        "star",
    )


@pytest.mark.parametrize(
    "changes", [{"daily_limit": 0}, {"name": "Test"}, {"icon": "nope"}, {"required_role": "nope"}, {"name": ""}]
)
def test_invalid_category_is_a_400(api: APIClient, category: Category, changes: dict[str, Any]) -> None:
    response = api.post(CATEGORIES, {"name": "New", **changes}, format="json")
    assert response.status_code == 400
    assert response.json()["extra"]["fields"]
    assert Category.objects.count() == 1


def test_missing_category_is_a_404(api: APIClient) -> None:
    assert api.patch(f"{CATEGORIES}{10**9}/", {"name": "x"}, format="json").status_code == 404


def test_delete_a_category_with_its_words(api: APIClient, category: Category) -> None:
    assert api.delete(f"{CATEGORIES}{category.pk}/").status_code == 204
    assert not Category.objects.exists()
    assert not Word.objects.exists()


def test_order_the_categories(api: APIClient, category: Category) -> None:
    other = Category.objects.create(name="Other", position=5)
    assert api.post(f"{CATEGORIES}order/", {"ids": [other.pk, category.pk]}, format="json").status_code == 204
    assert [row["name"] for row in api.get(CATEGORIES).json()] == ["Other", "Test"]
    assert list(Category.objects.order_by("position").values_list("position", flat=True)) == [0, 1]

    for ids in ([other.pk], [other.pk, other.pk], [other.pk, category.pk, 10**9]):
        response = api.post(f"{CATEGORIES}order/", {"ids": ids}, format="json")
        assert response.status_code == 400, ids
        assert response.json()["message"] == "Poredak mora navesti svaku kategoriju točno jednom."


def test_word_list_counts_and_filters(api: APIClient, category: Category, boss: User) -> None:
    full = make_word(category, "full", hints=("a",), forbidden=("f1", "f2", "f3", "f4", "f5"))
    Hint.objects.create(word=full, text="čeka", status=Hint.Status.SUGGESTED)
    add_forbidden(full, "zabranjeno", status=ForbiddenWord.Status.SUGGESTED)
    other = Category.objects.create(name="Other")
    make_word(other, "elsewhere", hints=())
    WordDraw.objects.create(user=boss, word=full)
    WordDraw.objects.create(user=boss, word=full, own=False)  # somebody else's online round

    response = api.get(WORDS)
    assert texts(response) == ["elsewhere", "full", "one", "two"]
    row = next(row for row in response.json()["results"] if row["text"] == "full")
    assert row == {
        "id": full.pk,
        "text": "full",
        "active": True,
        "category": {"id": category.pk, "name": "Test"},
        "hints": {"initial": 1, "suggested": 1},
        "forbidden": {"initial": 5, "suggested": 1},
        "draws": 1,
    }
    for query, found in [
        (f"category={category.pk}", ["full", "one", "two"]),
        ("q=zabranj", ["full"]),  # a forbidden word
        ("q=ČEKA", ["full"]),  # a hint, once although it has two
        ("q=on", ["one"]),
        ("active=false", ["two"]),
        ("active=true&missing=hint", ["elsewhere"]),
        ("missing=forbidden", ["elsewhere", "one", "two"]),
        ("suggested=hint", ["full"]),
        ("suggested=forbidden", ["full"]),
        ("category=", ["elsewhere", "full", "one", "two"]),  # empty means not given
    ]:
        assert texts(api.get(f"{WORDS}?{query}")) == found, query
    assert api.get(f"{WORDS}?missing=nope").status_code == 400


def test_word_list_is_paginated_without_n_plus_one(
    api: APIClient, category: Category, django_assert_max_num_queries: Any
) -> None:
    for i in range(30):
        make_word(category, f"w{i:02}", hints=("a", "b"), forbidden=("c",))
    # Session and user, the count, the rows, saving the session in a savepoint.
    with django_assert_max_num_queries(7):
        body = api.get(f"{WORDS}?page=2&page_size=10").json()
    assert body["count"] == 32
    assert [row["text"] for row in body["results"]] == [f"w{i:02}" for i in range(8, 18)]
    assert len(api.get(f"{WORDS}?page_size=1000").json()["results"]) == 32  # at most 200
    assert api.get(f"{WORDS}?page=9").status_code == 404


def test_create_a_word_and_its_detail(api: APIClient, category: Category, boss: User) -> None:
    response = api.post(WORDS, {"category": category.pk, "text": "Kruh"}, format="json")
    assert response.status_code == 201
    word = response.json()
    assert (word["text"], word["active"], word["hints"], word["forbidden"]) == ("Kruh", True, [], [])

    made = Word.objects.get(pk=word["id"])
    hint = Hint.objects.create(word=made, text="pekara")
    add_forbidden(made, "tost", status=ForbiddenWord.Status.SUGGESTED)
    WordDraw.objects.create(user=boss, word=made)
    WordFeedback.objects.create(word=made, user=boss, round_id=uuid.uuid4(), rating="down")
    detail = api.get(f"{WORDS}{made.pk}/").json()
    assert detail["category"] == {"id": category.pk, "name": "Test"}
    assert [(h["id"], h["text"], h["status"]) for h in detail["hints"]] == [(hint.pk, "pekara", "initial")]
    assert [(f["text"], f["status"]) for f in detail["forbidden"]] == [("tost", "suggested")]
    assert detail["hints"][0]["created_at"]
    assert (detail["draws"], detail["feedback"]) == (1, {"up": 0, "down": 1})


@pytest.mark.parametrize("data", [{"text": "one"}, {"text": ""}, {"category": 10**9}])
def test_invalid_word_is_a_400(api: APIClient, category: Category, data: dict[str, Any]) -> None:
    response = api.post(WORDS, {"category": category.pk, "text": "new"} | data, format="json")
    assert response.status_code == 400
    assert Word.objects.count() == 2


def test_edit_and_delete_a_word(api: APIClient, category: Category) -> None:
    one = category.words.get(text="one")
    other = Category.objects.create(name="Other")
    response = api.patch(f"{WORDS}{one.pk}/", {"text": "uno", "category": other.pk, "active": False}, format="json")
    assert response.status_code == 200
    assert (response.json()["text"], response.json()["category"]["name"], response.json()["active"]) == (
        "uno",
        "Other",
        False,
    )
    assert api.patch(f"{WORDS}{one.pk}/", {"category": category.pk, "text": "two"}, format="json").status_code == 400
    assert api.get(f"{WORDS}{10**9}/").status_code == 404
    assert api.patch(f"{WORDS}{10**9}/", {"text": "x"}, format="json").status_code == 404

    assert api.delete(f"{WORDS}{one.pk}/").status_code == 204
    assert not Word.objects.filter(pk=one.pk).exists()
    assert not Hint.objects.filter(word_id=one.pk).exists()


def test_bulk_create_skips_empty_and_existing(api: APIClient, category: Category) -> None:
    texts = ["Kruh", "  ", "ONE", "Mlijeko ", "kruh", "two"]
    response = api.post(f"{WORDS}bulk/", {"category": category.pk, "texts": texts}, format="json")
    assert response.status_code == 201
    assert response.json() == {"created": 2, "skipped": ["", "ONE", "kruh", "two"]}
    assert sorted(category.words.values_list("text", flat=True)) == ["Kruh", "Mlijeko", "one", "two"]
    assert api.post(f"{WORDS}bulk/", {"category": category.pk, "texts": ["x" * 61]}, format="json").status_code == 400
