from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.categories.models import Category, TrioCard, Word
from apps.categories.tests.helpers import make_word
from apps.categories.tests.test_trio_cards import make_card
from apps.users.models import User

pytestmark = pytest.mark.django_db

CARDS = "/api/manage/trio-cards/"


@pytest.fixture
def category() -> Category:
    Category.objects.all().delete()  # the seeded ones; rolled back after the test
    category = Category.objects.create(name="Test")
    for text in ["a", "b", "c", "d"]:
        make_word(category, text)
    return category


def words(category: Category, *texts: str, method: str = "draw") -> list[dict[str, Any]]:
    return [{"word": category.words.get(text=text).pk, "method": method} for text in texts]


def test_create_read_edit_and_delete(api: APIClient, category: Category) -> None:
    response = api.post(CARDS, {"category": category.pk, "words": words(category, "c", "a", "b")}, format="json")
    assert response.status_code == 201, response.json()
    card = response.json()
    ids = {w.text: w.pk for w in category.words.all()}
    assert card == {
        "id": card["id"],
        "active": True,
        "category": {"id": category.pk, "name": "Test"},
        "words": [
            {"id": ids["c"], "text": "c", "method": "draw"},
            {"id": ids["a"], "text": "a", "method": "draw"},
            {"id": ids["b"], "text": "b", "method": "draw"},
        ],
        "draws": 0,
    }
    url = f"{CARDS}{card['id']}/"
    assert api.get(url).json() == card

    response = api.patch(url, {"active": False, "words": words(category, "d", "a", "b", method="act")}, format="json")
    assert response.status_code == 200
    assert (response.json()["active"], [w["text"] for w in response.json()["words"]]) == (False, ["d", "a", "b"])
    assert {w["method"] for w in response.json()["words"]} == {"act"}
    assert api.patch(url, {"active": True}, format="json").json()["active"] is True

    other = Category.objects.create(name="Other")
    response = api.patch(url, {"category": other.pk}, format="json")
    assert response.status_code == 400
    assert response.json()["message"] == "Riječi na kartici moraju biti iz njezine kategorije."

    assert api.delete(url).status_code == 204
    assert not TrioCard.objects.exists()
    assert Word.objects.filter(category=category).count() == 4  # the words stay
    assert api.get(url).status_code == 404


@pytest.mark.parametrize(
    ("texts", "message"),
    [
        (("a", "b"), "Kartica mora imati točno tri riječi."),
        (("a", "a", "b"), "Riječi na kartici moraju biti različite."),
    ],
)
def test_invalid_card_is_a_400(api: APIClient, category: Category, texts: tuple[str, ...], message: str) -> None:
    response = api.post(CARDS, {"category": category.pk, "words": words(category, *texts)}, format="json")
    assert (response.status_code, response.json()["message"]) == (400, message)
    bad = words(category, "a", "b", "c")
    bad[0]["method"] = "sing"
    assert api.post(CARDS, {"category": category.pk, "words": bad}, format="json").status_code == 400
    assert not TrioCard.objects.exists()


def test_list_filters_and_counts_draws(
    api: APIClient, category: Category, boss: User, django_assert_max_num_queries: Any
) -> None:
    first = make_card(category, "a", "b", "c")
    other = Category.objects.create(name="Other")
    second = make_card(other, "x", "y", "z")
    second.active = False
    second.save()
    for i in range(5):
        make_card(other, f"p{i}", f"q{i}", f"r{i}")
    client = APIClient()
    client.force_login(boss)
    assert client.post("/api/trio/cards/", {"categories": [category.pk], "count": 1}, format="json").status_code == 200

    with django_assert_max_num_queries(8):  # session, user, count, rows, words, saving the session
        body = api.get(CARDS).json()
    assert body["count"] == 7
    assert [row["id"] for row in body["results"]][-2:] == [second.pk, first.pk]
    assert body["results"][-1]["draws"] == 1
    for query, found in [(f"category={other.pk}", 6), ("active=false", 1), ("q=Y", 1), ("q=p", 5)]:
        assert api.get(f"{CARDS}?{query}").json()["count"] == found, query
