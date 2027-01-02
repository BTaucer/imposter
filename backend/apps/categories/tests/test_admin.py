from typing import Any

import pytest
from django.core.exceptions import PermissionDenied
from django.test import Client

from apps.categories.models import Category, Word
from apps.categories.services import (
    category_create,
    category_delete,
    category_update,
    forbidden_word_create,
    forbidden_word_delete,
    forbidden_word_update,
    forbidden_word_use,
    hint_create,
    hint_delete,
    hint_update,
    hint_use,
    word_create,
    word_delete,
    word_update,
)
from apps.categories.tests.helpers import add_forbidden, make_word
from apps.users.models import User

pytestmark = pytest.mark.django_db

CATEGORIES = "/api/admin/categories/category/"
WORDS = "/api/admin/categories/word/"
FORBIDDEN_WORDS = "/api/admin/categories/forbiddenword/"
GOOGLE = "/api/auth/google/?next=admin"


def make_user(*, staff: bool) -> User:
    user = User.objects.create_google_user(google_id="g1", email="a@example.com", name="Ana", avatar_url="")
    User.objects.filter(pk=user.pk).update(role=User.Role.ADMIN if staff else User.Role.BASIC)
    user.refresh_from_db()
    return user


@pytest.fixture
def staff(client: Client) -> Client:
    client.force_login(make_user(staff=True))
    return client


@pytest.fixture
def category() -> Category:
    category = Category.objects.create(name="Test")
    make_word(category, "one")
    make_word(category, "two")
    return category


def category_form(**changes: Any) -> dict[str, Any]:
    return {
        "name": "New",
        "icon": "star",
        "required_role": "basic",
        "daily_limit": 5,
        "position": 20,
        "active": "on",
        **changes,
    }


def inline_forms(prefix: str, *rows: dict[str, Any], initial: int = 0) -> dict[str, Any]:
    """Rows of one of the word page's inlines; the first `initial` of them exist already."""
    data: dict[str, Any] = {f"{prefix}-TOTAL_FORMS": len(rows), f"{prefix}-INITIAL_FORMS": initial}
    for i, row in enumerate(rows):
        data |= {f"{prefix}-{i}-{field}": value for field, value in row.items()}
    return data


def hint_forms(*rows: dict[str, Any], initial: int = 0) -> dict[str, Any]:
    """The word page's hint rows, and no forbidden word rows."""
    return inline_forms("hints", *rows, initial=initial) | inline_forms("forbidden_words")


def forbidden_forms(*rows: dict[str, Any], initial: int = 0) -> dict[str, Any]:
    """The word page's forbidden word rows, and no hint rows."""
    return inline_forms("forbidden_words", *rows, initial=initial) | inline_forms("hints")


def list_form(*words: tuple[Word, str]) -> dict[str, Any]:
    data: dict[str, Any] = {"form-TOTAL_FORMS": len(words), "form-INITIAL_FORMS": len(words), "_save": "Save"}
    for i, (word, text) in enumerate(words):
        data |= {f"form-{i}-id": word.pk, f"form-{i}-text": text, f"form-{i}-active": "on"}
    return data


@pytest.mark.parametrize("url", ["/api/admin/", CATEGORIES, WORDS, FORBIDDEN_WORDS])
def test_signed_out_is_sent_to_google(client: Client, url: str) -> None:
    response = client.get(url, follow=False)
    assert response.status_code == 302
    assert response["Location"].startswith("/api/admin/login/")
    assert client.get(response["Location"])["Location"] == GOOGLE


def test_non_staff_gets_403_without_a_loop(client: Client) -> None:
    client.force_login(make_user(staff=False))
    response = client.get(CATEGORIES, follow=True)
    assert response.status_code == 403
    assert len(response.redirect_chain) == 1
    assert client.get("/api/admin/login/").status_code == 403


def test_staff_pages_load(staff: Client, category: Category) -> None:
    assert staff.get("/api/admin/login/")["Location"] == "/api/admin/"
    for url in ["/api/admin/", CATEGORIES, WORDS, FORBIDDEN_WORDS, f"{CATEGORIES}add/", f"{WORDS}add/"]:
        assert staff.get(url).status_code == 200, url
    assert staff.get(f"{CATEGORIES}{category.pk}/change/").status_code == 200
    assert staff.get(f"{WORDS}?q=one&category__id__exact={category.pk}&active__exact=1").status_code == 200
    assert staff.get("/api/admin/auth/group/").status_code == 404


def test_category_list_counts_words_without_n_plus_one(
    staff: Client, category: Category, django_assert_max_num_queries: Any
) -> None:
    with django_assert_max_num_queries(8):
        response = staff.get(CATEGORIES)
    counts = {c.name: c.word_count for c in response.context["cl"].result_list}
    assert len(counts) == 2  # the seeded one too
    assert counts["Test"] == 2


def test_add_and_edit_a_category(staff: Client) -> None:
    assert staff.post(f"{CATEGORIES}add/", category_form()).status_code == 302
    made = Category.objects.get(name="New")
    assert (made.icon, made.required_role, made.daily_limit) == ("star", "basic", 5)

    assert staff.post(f"{CATEGORIES}{made.pk}/change/", category_form(icon="leaf")).status_code == 302
    made.refresh_from_db()
    assert made.icon == "leaf"

    changes = category_form(required_role="premium", daily_limit="")
    assert staff.post(f"{CATEGORIES}{made.pk}/change/", changes).status_code == 302
    made.refresh_from_db()
    assert (made.required_role, made.daily_limit) == ("premium", None)
    assert staff.get(f"{CATEGORIES}?required_role__exact=premium").context["cl"].result_count == 1


@pytest.mark.parametrize("changes", [{"daily_limit": 0}, {"name": "Test"}, {"icon": "nope"}, {"required_role": "nope"}])
def test_invalid_category_shows_a_form_error(staff: Client, category: Category, changes: dict[str, Any]) -> None:
    response = staff.post(f"{CATEGORIES}add/", category_form(**changes))
    assert response.status_code == 200
    assert response.context["adminform"].form.errors


def test_add_and_edit_a_word(staff: Client, category: Category) -> None:
    data = {"category": category.pk, "text": "three", "active": "on"}
    assert staff.post(f"{WORDS}add/", data | hint_forms()).status_code == 302
    word = Word.objects.get(text="three")
    assert staff.post(f"{WORDS}{word.pk}/change/", data | {"text": "tri"} | hint_forms()).status_code == 302
    word.refresh_from_db()
    assert word.text == "tri"


def test_duplicate_word_shows_a_form_error(staff: Client, category: Category) -> None:
    response = staff.post(f"{WORDS}add/", {"category": category.pk, "text": "one"} | hint_forms())
    assert response.status_code == 200
    assert response.context["adminform"].form.errors


def test_list_edit(staff: Client, category: Category) -> None:
    one = category.words.get(text="one")
    response = staff.post(f"{WORDS}?category__id__exact={category.pk}", list_form((one, "uno")))
    assert response.status_code == 302
    one.refresh_from_db()
    assert (one.text, one.category_id) == ("uno", category.pk)


@pytest.mark.parametrize("texts", [("two", "two"), ("same", "same")])
def test_list_edit_duplicate_shows_a_form_error(staff: Client, category: Category, texts: tuple[str, str]) -> None:
    one, two = category.words.order_by("pk")
    response = staff.post(f"{WORDS}?category__id__exact={category.pk}", list_form((one, texts[0]), (two, texts[1])))
    assert response.status_code == 200
    formset = response.context["cl"].formset
    assert formset.total_error_count()
    assert list(category.words.order_by("pk").values_list("text", flat=True)) == ["one", "two"]


def test_delete_one_and_many(staff: Client, category: Category) -> None:
    one, two = category.words.order_by("pk")
    assert staff.post(f"{WORDS}{one.pk}/delete/", {"post": "yes"}).status_code == 302
    action = {"action": "delete_selected", "post": "yes"}
    assert staff.post(WORDS, action | {"_selected_action": [two.pk]}).status_code == 302
    assert not category.words.exists()
    assert staff.post(CATEGORIES, action | {"_selected_action": [category.pk]}).status_code == 302
    assert not Category.objects.filter(pk=category.pk).exists()


def test_delete_a_category(staff: Client, category: Category) -> None:
    assert staff.post(f"{CATEGORIES}{category.pk}/delete/", {"post": "yes"}).status_code == 302
    assert not Category.objects.filter(pk=category.pk).exists()


@pytest.mark.parametrize(("is_staff", "is_active"), [(False, True), (True, False)])
def test_services_need_active_staff(category: Category, is_staff: bool, is_active: bool) -> None:
    user = make_user(staff=is_staff)
    user.is_active = is_active
    word = category.words.first()
    hint = word.hints.first()
    forbidden = add_forbidden(word, "x")[0]
    calls = [
        lambda: category_create(
            user=user, name="x", icon="star", required_role="basic", daily_limit=None, position=0, active=True
        ),
        lambda: category_update(user=user, category_id=category.pk, data={}),
        lambda: category_delete(user=user, category_ids=[category.pk]),
        lambda: word_create(user=user, category=category, text="x", active=True),
        lambda: hint_create(user=user, word=word, text="x", status="initial"),
        lambda: hint_update(user=user, hint_id=hint.pk, data={}),
        lambda: hint_delete(user=user, hint_ids=[hint.pk]),
        lambda: hint_use(user=user, hint_ids=[hint.pk]),
        lambda: forbidden_word_create(user=user, word=word, text="y", status="initial"),
        lambda: forbidden_word_update(user=user, forbidden_word_id=forbidden.pk, data={}),
        lambda: forbidden_word_delete(user=user, forbidden_word_ids=[forbidden.pk]),
        lambda: forbidden_word_use(user=user, forbidden_word_ids=[forbidden.pk]),
        lambda: word_update(user=user, word_id=word.pk, data={}),
        lambda: word_delete(user=user, word_ids=[word.pk]),
    ]
    for call in calls:
        with pytest.raises(PermissionDenied):
            call()


def test_logout_ends_at_the_app(staff: Client, settings: Any) -> None:
    response = staff.post("/api/admin/logout/")
    assert response["Location"] == settings.LOGOUT_REDIRECT_URL == f"{settings.APP_URL}/"
    assert staff.get("/api/auth/user/").json() == {"user": None}


@pytest.mark.parametrize("url", ["/api/admin/password_change/", "/api/admin/password_change/done/"])
def test_there_is_no_password_change(staff: Client, url: str) -> None:
    assert staff.get(url).status_code == 404
    assert b"password_change" not in staff.get("/api/admin/").content
