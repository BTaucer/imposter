"""Hints, forbidden words and word feedback."""

import uuid
from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.categories.models import Category, ForbiddenWord, Hint, Word, WordFeedback
from apps.categories.tests.helpers import make_word
from apps.games.tests.helpers import make_user
from apps.users.models import User
from apps.users.services import user_delete

pytestmark = pytest.mark.django_db

KINDS = [
    pytest.param(("hints", Hint, "Ova riječ već ima taj trag."), id="hints"),
    pytest.param(("forbidden", ForbiddenWord, "Ova riječ već ima tu zabranjenu riječ."), id="forbidden"),
]


@pytest.fixture
def category() -> Category:
    Category.objects.all().delete()  # the seeded ones; rolled back after the test
    return Category.objects.create(name="Test")


@pytest.fixture
def word(category: Category) -> Word:
    return make_word(category, "Kruh", hints=())


def rows(word: Word, model: Any) -> list[tuple[str, str]]:
    return list(model.objects.filter(word=word).order_by("pk").values_list("text", "status"))


@pytest.mark.parametrize("kind", KINDS)
def test_add_edit_and_delete(api: APIClient, word: Word, kind: Any) -> None:
    prefix, model, duplicate = kind
    url = f"/api/manage/words/{word.pk}/{prefix}/"
    response = api.post(url, {"text": "Pekara"}, format="json")
    assert response.status_code == 201
    made = response.json()
    assert (made["text"], made["status"]) == ("Pekara", "initial")
    assert api.post(url, {"text": "kvasac", "status": "suggested"}, format="json").status_code == 201

    response = api.post(url, {"text": "PEKARA"}, format="json")
    assert response.status_code == 400
    assert duplicate in str(response.json()["extra"])
    assert api.post(url, {"text": "x", "status": "nope"}, format="json").status_code == 400
    assert api.post(f"/api/manage/words/{10**9}/{prefix}/", {"text": "x"}, format="json").status_code == 404

    detail = f"/api/manage/{prefix}/{made['id']}/"
    response = api.patch(detail, {"text": "Peć", "status": "suggested"}, format="json")
    assert response.status_code == 200
    assert (response.json()["text"], response.json()["status"]) == ("Peć", "suggested")
    assert api.patch(detail, {"text": "KVASAC"}, format="json").status_code == 400
    assert api.patch(f"/api/manage/{prefix}/{10**9}/", {"text": "x"}, format="json").status_code == 404
    assert rows(word, model) == [("Peć", "suggested"), ("kvasac", "suggested")]

    assert api.delete(detail).status_code == 204
    assert rows(word, model) == [("kvasac", "suggested")]


@pytest.mark.parametrize("kind", KINDS)
def test_list_filters_searches_and_approves(
    api: APIClient, category: Category, kind: Any, django_assert_max_num_queries: Any
) -> None:
    prefix, model, _ = kind
    other = Category.objects.create(name="Other")
    for i in range(5):
        word = make_word(category if i < 4 else other, f"w{i}", hints=())
        model.objects.create(word=word, text=f"a{i}")
    new = model.objects.create(word=word, text="novi", status="suggested")
    url = f"/api/manage/{prefix}/"
    with django_assert_max_num_queries(7):  # session, user, count, rows, saving the session
        body = api.get(url).json()
    assert body["count"] == 6
    assert body["results"][0] == {
        "id": new.pk,
        "text": "novi",
        "status": "suggested",
        "created_at": body["results"][0]["created_at"],
        "word": {"id": word.pk, "text": "w4"},
        "category": {"id": other.pk, "name": "Other"},
    }
    for query, found in [("status=suggested", 1), ("q=novi", 1), ("q=w3", 1), (f"category={other.pk}", 2)]:
        assert api.get(f"{url}?{query}").json()["count"] == found, query

    ids = list(model.objects.values_list("pk", flat=True))
    response = api.post(f"{url}use/", {"ids": ids}, format="json")
    assert response.json() == {"updated": 1}
    new.refresh_from_db()
    assert new.status == "initial"


def test_hints_and_forbidden_words_are_separate(api: APIClient, word: Word) -> None:
    api.post(f"/api/manage/words/{word.pk}/hints/", {"text": "peć"}, format="json")
    assert api.post(f"/api/manage/words/{word.pk}/forbidden/", {"text": "peć"}, format="json").status_code == 201
    assert (rows(word, Hint), rows(word, ForbiddenWord)) == ([("peć", "initial")], [("peć", "initial")])


def test_feedback_list_newest_first_without_n_plus_one(
    api: APIClient, category: Category, django_assert_max_num_queries: Any
) -> None:
    other = Category.objects.create(name="Other")
    for i in range(5):
        word = make_word(category if i else other, f"w{i}")
        WordFeedback.objects.create(
            word=word, user=make_user(f"u{i}"), round_id=uuid.uuid4(), rating="down", comment=f"c{i}"
        )
    WordFeedback.objects.create(word=word, user=None, round_id=uuid.uuid4(), rating="up")
    with django_assert_max_num_queries(7):  # session, user, count, rows, saving the session
        body = api.get("/api/manage/feedback/").json()
    assert [row["comment"] for row in body["results"]] == ["", "c4", "c3", "c2", "c1", "c0"]
    assert body["results"][0]["user"] is None
    assert body["results"][1] == {
        "id": body["results"][1]["id"],
        "created_at": body["results"][1]["created_at"],
        "rating": "down",
        "comment": "c4",
        "word": {"id": word.pk, "text": "w4"},
        "category": {"id": category.pk, "name": "Test"},
        "user": {"id": User.objects.get(google_id="u4").pk, "email": "u4@example.com", "name": "Ana"},
    }
    for query, found in [("q=w3", 1), ("q=c2", 1), ("rating=up", 1), (f"category={other.pk}", 1)]:
        assert api.get(f"/api/manage/feedback/?{query}").json()["count"] == found, query


def test_feedback_stays_without_its_user_and_can_be_deleted(api: APIClient, word: Word, boss: User) -> None:
    ana = make_user("ana")
    row = WordFeedback.objects.create(word=word, user=ana, round_id=uuid.uuid4(), rating="down")
    user_delete(user=boss, user_ids=[ana.pk])
    assert api.get("/api/manage/feedback/").json()["results"][0]["user"] is None
    assert api.delete(f"/api/manage/feedback/{row.pk}/").status_code == 204
    assert not WordFeedback.objects.exists()
