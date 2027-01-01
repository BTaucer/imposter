import json
from pathlib import Path
from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.categories.models import Category, Hint, WordDraw
from apps.categories.tests.helpers import make_word
from apps.users.models import User

pytestmark = pytest.mark.django_db

HINTS = ("a", "b", "c", "d", "e")


@pytest.fixture
def user() -> User:
    return User.objects.create_google_user(google_id="g1", email="a@example.com", name="Ana", avatar_url="")


@pytest.fixture
def client(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


@pytest.fixture(autouse=True)
def food() -> Category:
    Category.objects.all().delete()  # the seeded ones; rolled back after the test
    return make_category("food")


def make_category(name: str, words: int = 6, **fields: Any) -> Category:
    category = Category.objects.create(name=name, **fields)
    for i in range(words):
        make_word(category, f"{name}{i}", hints=HINTS)
    return category


def draw(client: APIClient, count: int, *categories: Category) -> Any:
    data = {"categories": [c.pk for c in categories], "count": count}
    return client.post("/api/words/taboo/", data, format="json")


def texts(response: Any) -> set[str]:
    assert response.status_code == 200, response.json()
    return {card["text"] for card in response.json()}


def test_anonymous_is_refused(food: Category) -> None:
    assert draw(APIClient(), 3, food).status_code == 403
    assert not WordDraw.objects.exists()


def test_cards_have_five_forbidden_words_and_are_recorded(client: APIClient, user: User, food: Category) -> None:
    cards = draw(client, 4, food).json()
    assert len({card["id"] for card in cards}) == 4
    for card in cards:
        assert set(card) == {"id", "text", "taboo"}
        assert sorted(card["taboo"]) == list(HINTS)
    assert set(WordDraw.objects.filter(user=user, own=True).values_list("word", flat=True)) == {c["id"] for c in cards}


def test_only_five_of_many_hints_are_shown(client: APIClient) -> None:
    category = make_category("big", words=0)
    make_word(category, "word", hints=(*HINTS, "f", "g"))
    [card] = draw(client, 5, category).json()
    assert len(set(card["taboo"])) == 5


def test_words_without_five_approved_hints_are_left_out(client: APIClient, food: Category) -> None:
    few = make_word(food, "few", hints=HINTS[:4])
    Hint.objects.create(word=few, text="suggested", status=Hint.Status.SUGGESTED)
    make_word(food, "retired", hints=HINTS, active=False)
    assert texts(draw(client, 30, food)) == {f"food{i}" for i in range(6)}


def test_category_without_taboo_words_is_an_error(client: APIClient) -> None:
    category = make_category("poor", words=0)
    make_word(category, "word")
    response = draw(client, 5, category)
    assert response.status_code == 400
    assert "Taboo" in response.json()["message"]


def test_every_word_comes_once_before_a_repeat_across_categories(client: APIClient, food: Category) -> None:
    sport = make_category("sport")
    first, second = texts(draw(client, 7, food, sport)), texts(draw(client, 5, food, sport))
    assert len(first | second) == 12


def test_daily_limit_holds(client: APIClient, food: Category) -> None:
    limited = make_category("limited", daily_limit=2)
    assert len(texts(draw(client, 10, limited))) == 2
    assert draw(client, 10, limited).status_code == 400
    # Another category goes on without it.
    assert texts(draw(client, 10, limited, food)) == {f"food{i}" for i in range(6)}


def test_locked_category_gives_nothing(client: APIClient, food: Category) -> None:
    premium = make_category("premium", required_role="premium")
    assert draw(client, 5, premium).status_code == 400
    assert all(text.startswith("food") for text in texts(draw(client, 30, premium, food)))


@pytest.mark.parametrize("count", [0, 31, None])
def test_count_is_checked(client: APIClient, food: Category, count: int | None) -> None:
    assert draw(client, count, food).status_code == 400


@pytest.mark.parametrize("categories", [1, 3])
def test_number_of_queries_does_not_grow_with_the_cards(
    client: APIClient, food: Category, django_assert_max_num_queries: Any, categories: int
) -> None:
    chosen = [food, *(make_category(f"c{i}") for i in range(categories - 1))]
    with django_assert_max_num_queries(10 + 2 * categories):
        draw(client, 20, *chosen)


def test_every_seeded_word_makes_a_card() -> None:
    folder = Path(__file__).parents[1] / "migrations"
    more = json.loads((folder / "seed_hints.json").read_text(encoding="utf-8"))
    for category in json.loads((folder / "seed_categories.json").read_text(encoding="utf-8")):
        for word in category["words"]:
            assert len({h.lower() for h in [word["hint"], *more.get(word["text"], [])]}) >= 5, word["text"]
