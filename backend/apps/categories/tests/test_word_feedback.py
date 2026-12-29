import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any

import pytest
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, connection
from django.test import Client
from rest_framework.test import APIClient

from apps.categories.models import Category, Word, WordFeedback
from apps.categories.services import word_feedback_delete, word_feedback_save
from apps.categories.tests.helpers import make_word
from apps.users.models import User
from apps.users.services import user_delete

pytestmark = pytest.mark.django_db

URL = "/api/words/feedback/"
ADMIN = "/api/admin/categories/wordfeedback/"


@pytest.fixture
def word() -> Word:
    category = Category.objects.create(name="Test")
    return make_word(category, "Kruh", hints=("pekara",))


def make_user(google_id: str = "g1", *, staff: bool = False) -> User:
    user = User.objects.create_google_user(google_id=google_id, email="a@example.com", name="Ana", avatar_url="")
    User.objects.filter(pk=user.pk).update(role=User.Role.ADMIN if staff else User.Role.BASIC)
    user.refresh_from_db()
    return user


def client_of(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


@pytest.fixture
def player() -> APIClient:
    return client_of(make_user("player"))


def send(client: APIClient, word: Word, round_id: uuid.UUID, rating: str = "up", **extra: Any) -> Any:
    data = {"word": word.pk, "round_id": str(round_id), "rating": rating, **extra}
    return client.post(URL, data, format="json")


def test_one_row_per_round_that_can_be_changed(word: Word) -> None:
    user, round_id = make_user(), uuid.uuid4()
    client = client_of(user)

    assert send(client, word, round_id, "down").status_code == 204
    assert send(client, word, round_id, "down", comment="Preteško").status_code == 204
    row = WordFeedback.objects.get()
    assert (row.word, row.user, row.rating, row.comment) == (word, user, "down", "Preteško")

    assert send(client, word, round_id, "up", comment="ignored").status_code == 204
    row = WordFeedback.objects.get()
    assert (row.rating, row.comment) == ("up", "")


def test_up_is_stored_without_a_comment(word: Word, player: APIClient) -> None:
    assert send(player, word, uuid.uuid4(), "up", comment="x").status_code == 204
    assert WordFeedback.objects.get().comment == ""


def test_round_of_another_word_is_refused(word: Word, player: APIClient) -> None:
    other = make_word(word.category, "Mlijeko", hints=("krava",))
    round_id = uuid.uuid4()
    send(player, word, round_id)
    response = send(player, other, round_id, "down")
    assert response.status_code == 400
    assert response.json()["message"]
    assert (WordFeedback.objects.get().word, WordFeedback.objects.get().rating) == (word, "up")


def test_round_of_another_user_is_refused(word: Word) -> None:
    ana, round_id = make_user("g1"), uuid.uuid4()
    send(client_of(ana), word, round_id)
    assert send(client_of(make_user("g2")), word, round_id, "down").status_code == 400
    row = WordFeedback.objects.get()
    assert (row.user, row.rating) == (ana, "up")


def test_a_row_without_a_user_cannot_be_taken_over(word: Word, player: APIClient) -> None:
    ana, round_id = make_user("g1"), uuid.uuid4()
    send(client_of(ana), word, round_id)
    user_delete(user=make_user("boss", staff=True), user_ids=[ana.pk])
    assert send(player, word, round_id, "down").status_code == 400
    row = WordFeedback.objects.get()
    assert (row.user, row.rating) == (None, "up")


def test_unknown_word_is_404(player: APIClient) -> None:
    data = {"word": 10**9, "round_id": str(uuid.uuid4()), "rating": "up"}
    assert player.post(URL, data, format="json").status_code == 404
    assert not WordFeedback.objects.exists()


@pytest.mark.parametrize(
    "changes", [{"rating": "meh"}, {"round_id": "nope"}, {"word": 0}, {"comment": "x" * 1001}]
)
def test_bad_input_is_refused(word: Word, player: APIClient, changes: dict[str, Any]) -> None:
    data = {"word": word.pk, "round_id": str(uuid.uuid4()), "rating": "down", **changes}
    assert player.post(URL, data, format="json").status_code == 400
    assert not WordFeedback.objects.exists()


def test_rating_is_constrained(word: Word) -> None:
    with pytest.raises(IntegrityError):
        WordFeedback.objects.create(word=word, round_id=uuid.uuid4(), rating="meh")


def test_throttled_after_120_an_hour(word: Word, player: APIClient) -> None:
    client, round_id = player, uuid.uuid4()
    for _ in range(120):
        assert send(client, word, round_id).status_code == 204
    response = send(client, word, round_id)
    assert response.status_code == 429
    assert response.json() == {"message": "Previše ocjena u kratkom vremenu. Pokušaj ponovno kasnije.", "extra": {}}
    assert response["Retry-After"]
    # Another user has their own count, and other endpoints have none.
    assert send(client_of(make_user()), word, uuid.uuid4()).status_code == 204
    assert client.get("/api/categories/").status_code == 200


def test_admin_lists_newest_first_without_n_plus_one(
    client: Client, word: Word, django_assert_num_queries: Any
) -> None:
    client.force_login(make_user("staff", staff=True))
    for i in range(5):
        other = make_word(word.category, f"w{i}", hints=("a", "b"))
        WordFeedback.objects.create(
            word=other, user=make_user(f"u{i}"), round_id=uuid.uuid4(), rating="down", comment=f"c{i}"
        )
    # Session and user, the filter's categories, two counts, the rows, their hints, saving the session.
    # Loading words, users or hints per row would add at least five more.
    with django_assert_num_queries(10):
        response = client.get(ADMIN)
    assert [f.comment for f in response.context["cl"].result_list] == ["c4", "c3", "c2", "c1", "c0"]
    assert f"/api/admin/categories/word/{other.pk}/change/".encode() in response.content

    in_category = f"word__category__id__exact={word.category_id}"
    for query, found in [("q=w3", 1), ("q=c2", 1), ("rating__exact=up", 0), (in_category, 5)]:
        assert client.get(f"{ADMIN}?{query}").context["cl"].result_count == found, query


def test_admin_is_read_only_but_can_delete(client: Client, word: Word) -> None:
    client.force_login(make_user("staff", staff=True))
    one, two = (WordFeedback.objects.create(word=word, round_id=uuid.uuid4(), rating="up") for _ in range(2))
    assert client.get(f"{ADMIN}add/").status_code == 403
    assert client.get(f"{ADMIN}{one.pk}/change/").status_code == 200
    assert client.post(f"{ADMIN}{one.pk}/change/", {"rating": "down"}).status_code == 403
    assert client.post(f"{ADMIN}{one.pk}/delete/", {"post": "yes"}).status_code == 302
    action = {"action": "delete_selected", "post": "yes", "_selected_action": [two.pk]}
    assert client.post(ADMIN, action).status_code == 302
    assert not WordFeedback.objects.exists()


def test_deleting_needs_staff_and_a_word_takes_its_feedback(word: Word) -> None:
    user = make_user()
    row = word_feedback_save(user=user, word_id=word.pk, round_id=uuid.uuid4(), rating="up", comment="")
    with pytest.raises(PermissionDenied):
        word_feedback_delete(user=user, feedback_ids=[row.pk])
    word.delete()
    assert not WordFeedback.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_two_quick_taps_make_one_row(word: Word) -> None:
    user = make_user()
    for _ in range(10):
        round_id, start = uuid.uuid4(), Barrier(2)

        def tap(rating: str) -> None:
            try:
                start.wait()
                word_feedback_save(user=user, word_id=word.pk, round_id=round_id, rating=rating, comment="")
            finally:
                connection.close()

        with ThreadPoolExecutor(2) as pool:
            list(pool.map(tap, ["up", "down"]))
        assert WordFeedback.objects.filter(round_id=round_id).count() == 1
