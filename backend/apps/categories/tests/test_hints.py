import uuid
from typing import Any

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.test import Client
from rest_framework.test import APIClient

from apps.categories.models import Category, Hint, Word, WordFeedback
from apps.categories.selectors import category_list_with_usage, word_next_for_players
from apps.categories.services import hint_create, hint_update, hint_use, word_draw
from apps.categories.tests.helpers import make_word
from apps.categories.tests.test_admin import hint_forms, make_user
from apps.core.exceptions import ApplicationError
from apps.users.models import User

pytestmark = pytest.mark.django_db

WORDS = "/api/admin/categories/word/"
HINTS = "/api/admin/categories/hint/"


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
    with pytest.raises(ValidationError, match="already has this hint"):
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


def test_create_a_word_with_its_hints_on_one_page(staff: Client, category: Category) -> None:
    assert staff.get(f"{WORDS}add/").status_code == 200
    rows = hint_forms(
        {"text": "pekara", "status": "initial"},
        {"text": "kvasac", "status": "suggested"},
        {"text": "", "status": "initial"},  # an untouched empty row
    )
    response = staff.post(f"{WORDS}add/", {"category": category.pk, "text": "Kruh", "active": "on"} | rows)
    assert response.status_code == 302
    word = Word.objects.get(text="Kruh")
    assert texts(word) == [("pekara", "initial"), ("kvasac", "suggested")]


def test_edit_add_and_delete_hints_on_the_word_page(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", hints=("a", "b"))
    one, two = word.hints.order_by("pk")
    assert staff.get(f"{WORDS}{word.pk}/change/").status_code == 200
    rows = hint_forms(
        {"id": one.pk, "word": word.pk, "text": "a2", "status": "suggested"},
        {"id": two.pk, "word": word.pk, "text": "b", "status": "initial", "DELETE": "on"},
        {"text": "B", "status": "initial"},  # takes the place of the deleted one
        initial=2,
    )
    data = {"category": category.pk, "text": "Kruh", "active": "on"}
    response = staff.post(f"{WORDS}{word.pk}/change/", data | rows)
    # The database still holds "b" while the forms are checked.
    assert response.status_code == 200
    rows = hint_forms(
        {"id": one.pk, "word": word.pk, "text": "a2", "status": "suggested"},
        {"id": two.pk, "word": word.pk, "text": "b", "status": "initial", "DELETE": "on"},
        {"text": "c", "status": "initial"},
        initial=2,
    )
    assert staff.post(f"{WORDS}{word.pk}/change/", data | rows).status_code == 302
    assert texts(word) == [("a2", "suggested"), ("c", "initial")]


@pytest.mark.parametrize("new_word", [True, False])
def test_the_same_hint_twice_is_a_form_error(staff: Client, category: Category, new_word: bool) -> None:
    url = f"{WORDS}add/" if new_word else f"{WORDS}{make_word(category, 'Kruh').pk}/change/"
    before = Hint.objects.count()
    rows = hint_forms({"text": "Peć", "status": "initial"}, {"text": "peć", "status": "suggested"})
    response = staff.post(url, {"category": category.pk, "text": "Kruh", "active": "on"} | rows)
    assert response.status_code == 200
    assert response.context["inline_admin_formsets"][0].formset.non_form_errors()
    assert Hint.objects.count() == before


def test_an_existing_hint_in_another_case_is_a_form_error(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", hints=("peć",))
    rows = hint_forms({"text": "PEĆ", "status": "initial"})
    response = staff.post(f"{WORDS}{word.pk}/change/", {"category": category.pk, "text": "Kruh"} | rows)
    assert response.status_code == 200
    assert response.context["inline_admin_formsets"][0].formset.errors[0]


def test_word_list_counts_and_filters_hints(
    staff: Client, category: Category, django_assert_num_queries: Any
) -> None:
    for i in range(5):
        word = make_word(category, f"w{i}", hints=("a", "b"))
    Hint.objects.create(word=word, text="c", status=Hint.Status.SUGGESTED)
    # Session and user, the filter's categories, two counts, the rows, saving the session in its savepoint.
    # The number does not depend on the rows.
    with django_assert_num_queries(9):
        response = staff.get(WORDS)
    counts = {w.text: (w.initial_hint_count, w.suggested_hint_count) for w in response.context["cl"].result_list}
    assert counts["w0"] == (2, 0)
    assert counts["w4"] == (2, 1)

    found = staff.get(f"{WORDS}?suggested=yes").context["cl"]
    assert [w.text for w in found.result_list] == ["w4"]
    # Search looks in the hints and does not count a word twice.
    assert staff.get(f"{WORDS}?q=c").context["cl"].result_count == 1
    assert staff.get(f"{WORDS}?q=w&o=4.5").context["cl"].result_count == 5


def test_hint_list_filters_searches_and_approves(
    staff: Client, category: Category, django_assert_num_queries: Any
) -> None:
    for i in range(5):
        word = make_word(category, f"w{i}", hints=(f"a{i}",))
    new = Hint.objects.create(word=word, text="novi", status=Hint.Status.SUGGESTED)
    # Session and user, two counts, the rows, saving the session.
    with django_assert_num_queries(8):
        response = staff.get(HINTS)
    assert response.context["cl"].result_count == 6
    for query, found in [("status__exact=suggested", 1), ("q=novi", 1), ("q=w3", 1)]:
        assert staff.get(f"{HINTS}?{query}").context["cl"].result_count == found, query

    action = {"action": "use_in_the_game", "_selected_action": [new.pk]}
    assert staff.post(HINTS, action).status_code == 302
    new.refresh_from_db()
    assert new.status == Hint.Status.INITIAL


def test_hint_list_edits_and_deletes_but_does_not_add(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", hints=("a",))
    hint = word.hints.get()
    assert staff.get(f"{HINTS}add/").status_code == 403
    response = staff.post(f"{HINTS}{hint.pk}/change/", {"text": "b", "status": "suggested"})
    assert response.status_code == 302
    assert texts(word) == [("b", "suggested")]
    assert staff.post(f"{HINTS}{hint.pk}/delete/", {"post": "yes"}).status_code == 302
    assert not word.hints.exists()


def test_deleting_a_word_takes_its_hints(staff: Client, category: Category) -> None:
    word = make_word(category, "Kruh", hints=("a", "b"))
    assert staff.post(f"{WORDS}{word.pk}/delete/", {"post": "yes"}).status_code == 302
    assert not Hint.objects.filter(word_id=word.pk).exists()


def test_feedback_admin_shows_the_initial_hints(staff: Client, category: Category, admin_user: User) -> None:
    word = make_word(category, "Kruh", hints=("pekara", "tost"))
    Hint.objects.create(word=word, text="skriveno", status=Hint.Status.SUGGESTED)
    WordFeedback.objects.create(word=word, user=admin_user, round_id=uuid.uuid4(), rating="up")
    content = staff.get("/api/admin/categories/wordfeedback/").content.decode()
    assert "pekara, tost" in content
    assert "skriveno" not in content
