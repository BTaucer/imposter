from typing import Any

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.test import Client

from apps.categories.models import Category, ForbiddenWord, Word
from apps.categories.services import forbidden_word_create, forbidden_word_update, forbidden_word_use
from apps.categories.tests.helpers import add_forbidden, make_word
from apps.categories.tests.test_admin import FORBIDDEN_WORDS, WORDS, forbidden_forms, make_user
from apps.users.models import User

pytestmark = pytest.mark.django_db


@pytest.fixture
def category() -> Category:
    Category.objects.all().delete()  # the seeded one; rolled back after the test
    return Category.objects.create(name="Test")


@pytest.fixture
def admin_user() -> User:
    return make_user(staff=True)


@pytest.fixture
def staff(client: Client, admin_user: User) -> Client:
    client.force_login(admin_user)
    return client


def texts(word: Word) -> list[tuple[str, str]]:
    return list(word.forbidden_words.order_by("pk").values_list("text", "status"))


def test_forbidden_word_is_unique_per_word_whatever_the_case(category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", forbidden=("Peć",))
    make_word(category, "Pizza", forbidden=("peć",))  # another word may have it
    make_word(category, "Tost", hints=("peć",), forbidden=("peć",))  # and so may a hint
    with pytest.raises(ValidationError, match="already has this forbidden word"):
        forbidden_word_create(user=admin_user, word=word, text="PEĆ", status=ForbiddenWord.Status.SUGGESTED)
    other = forbidden_word_create(user=admin_user, word=word, text="brašno", status=ForbiddenWord.Status.INITIAL)
    with pytest.raises(ValidationError):
        forbidden_word_update(user=admin_user, forbidden_word_id=other.pk, data={"text": "peć"})
    with pytest.raises(IntegrityError):
        ForbiddenWord.objects.create(word=word, text="peć")


def test_status_is_constrained(category: Category) -> None:
    make_word(category, "Kruh", forbidden=("a",))
    with pytest.raises(IntegrityError):
        ForbiddenWord.objects.update(status="nope")


def test_forbidden_word_use_counts_only_what_changes(category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", forbidden=("a",))
    [new] = add_forbidden(word, "b", status=ForbiddenWord.Status.SUGGESTED)
    ids = list(word.forbidden_words.values_list("pk", flat=True))
    assert forbidden_word_use(user=admin_user, forbidden_word_ids=ids) == 1
    new.refresh_from_db()
    assert new.status == ForbiddenWord.Status.INITIAL
    assert new.updated_at > new.created_at


def test_create_a_word_with_its_forbidden_words_on_one_page(staff: Client, category: Category) -> None:
    rows = forbidden_forms(
        {"text": "pekara", "status": "initial"},
        {"text": "kvasac", "status": "suggested"},
        {"text": "", "status": "initial"},  # an untouched empty row
    )
    response = staff.post(f"{WORDS}add/", {"category": category.pk, "text": "Kruh", "active": "on"} | rows)
    assert response.status_code == 302
    word = Word.objects.get(text="Kruh")
    assert texts(word) == [("pekara", "initial"), ("kvasac", "suggested")]
    assert not word.hints.exists()


def test_edit_add_and_delete_forbidden_words_on_the_word_page(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", hints=("h",), forbidden=("a", "b"))
    one, two = word.forbidden_words.order_by("pk")
    assert staff.get(f"{WORDS}{word.pk}/change/").status_code == 200
    rows = forbidden_forms(
        {"id": one.pk, "word": word.pk, "text": "a2", "status": "suggested"},
        {"id": two.pk, "word": word.pk, "text": "b", "status": "initial", "DELETE": "on"},
        {"text": "c", "status": "initial"},
        initial=2,
    )
    data = {"category": category.pk, "text": "Kruh", "active": "on"}
    assert staff.post(f"{WORDS}{word.pk}/change/", data | rows).status_code == 302
    assert texts(word) == [("a2", "suggested"), ("c", "initial")]
    assert list(word.hints.values_list("text", flat=True)) == ["h"]  # the hints are left alone


def test_the_same_forbidden_word_twice_is_a_form_error(staff: Client, category: Category) -> None:
    rows = forbidden_forms({"text": "Peć", "status": "initial"}, {"text": "peć", "status": "suggested"})
    response = staff.post(f"{WORDS}add/", {"category": category.pk, "text": "Kruh", "active": "on"} | rows)
    assert response.status_code == 200
    assert "forbidden word" in str(response.context["inline_admin_formsets"][1].formset.non_form_errors())
    assert not ForbiddenWord.objects.exists()


def test_an_existing_forbidden_word_in_another_case_is_a_form_error(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", forbidden=("peć",))
    rows = forbidden_forms({"text": "PEĆ", "status": "initial"})
    response = staff.post(f"{WORDS}{word.pk}/change/", {"category": category.pk, "text": "Kruh"} | rows)
    assert response.status_code == 200
    assert response.context["inline_admin_formsets"][1].formset.errors[0]


def test_word_list_counts_and_searches_forbidden_words(staff: Client, category: Category) -> None:
    for i in range(3):
        word = make_word(category, f"w{i}", forbidden=("a", "b"))
    add_forbidden(word, "zabranjeno", status=ForbiddenWord.Status.SUGGESTED)
    cl = staff.get(WORDS).context["cl"]
    assert {w.text: w.initial_forbidden_word_count for w in cl.result_list} == {"w0": 2, "w1": 2, "w2": 2}
    assert [w.text for w in staff.get(f"{WORDS}?q=zabranjeno").context["cl"].result_list] == ["w2"]


def test_forbidden_word_list_filters_searches_and_approves(
    staff: Client, category: Category, django_assert_num_queries: Any
) -> None:
    for i in range(5):
        word = make_word(category, f"w{i}", forbidden=(f"a{i}",))
    [new] = add_forbidden(word, "novi", status=ForbiddenWord.Status.SUGGESTED)
    # Session and user, two counts, the rows, saving the session.
    with django_assert_num_queries(8):
        response = staff.get(FORBIDDEN_WORDS)
    assert response.context["cl"].result_count == 6
    for query, found in [("status__exact=suggested", 1), ("q=novi", 1), ("q=w3", 1)]:
        assert staff.get(f"{FORBIDDEN_WORDS}?{query}").context["cl"].result_count == found, query

    action = {"action": "use_in_the_game", "_selected_action": [new.pk]}
    assert staff.post(FORBIDDEN_WORDS, action).status_code == 302
    new.refresh_from_db()
    assert new.status == ForbiddenWord.Status.INITIAL


def test_forbidden_word_list_edits_and_deletes_but_does_not_add(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", forbidden=("a",))
    forbidden = word.forbidden_words.get()
    assert staff.get(f"{FORBIDDEN_WORDS}add/").status_code == 403
    assert staff.get(f"{FORBIDDEN_WORDS}{forbidden.pk}/change/").status_code == 200
    response = staff.post(f"{FORBIDDEN_WORDS}{forbidden.pk}/change/", {"text": "b", "status": "suggested"})
    assert response.status_code == 302
    assert texts(word) == [("b", "suggested")]
    assert staff.post(f"{FORBIDDEN_WORDS}{forbidden.pk}/delete/", {"post": "yes"}).status_code == 302
    assert not word.forbidden_words.exists()


def test_deleting_a_word_takes_its_forbidden_words(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", forbidden=("a", "b"))
    assert staff.post(f"{WORDS}{word.pk}/delete/", {"post": "yes"}).status_code == 302
    assert not ForbiddenWord.objects.filter(word_id=word.pk).exists()
