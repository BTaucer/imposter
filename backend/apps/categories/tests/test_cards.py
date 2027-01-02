import json
from pathlib import Path
from typing import Any

import pytest
from django.db.models import Count
from rest_framework.test import APIClient

from apps.categories.models import Category, ForbiddenWord, WordDraw
from apps.categories.tests.helpers import add_forbidden, make_word
from apps.users.models import User

pytestmark = pytest.mark.django_db

FORBIDDEN = ("a", "b", "c", "d", "e")
SEED_GENERAL = Path(__file__).parents[1] / "migrations" / "seed_general.json"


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
        make_word(category, f"{name}{i}", forbidden=FORBIDDEN)
    return category


def draw(client: APIClient, count: int | None, *categories: Category, forbidden: Any = True) -> Any:
    data = {"categories": [c.pk for c in categories], "count": count, "forbidden": forbidden}
    return client.post("/api/words/cards/", data, format="json")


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
        assert set(card) == {"id", "text", "forbidden"}
        assert sorted(card["forbidden"]) == list(FORBIDDEN)
    assert set(WordDraw.objects.filter(user=user, own=True).values_list("word", flat=True)) == {c["id"] for c in cards}


def test_a_draw_is_recorded_as_guess(client: APIClient, food: Category) -> None:
    assert draw(client, 2, food).status_code == 200
    assert client.post("/api/words/draw/", {"categories": [food.pk]}, format="json").status_code == 200
    counts = dict(WordDraw.objects.values("game").annotate(n=Count("pk")).values_list("game", "n"))
    assert counts == {"guess": 2, "imposter": 1}


def test_without_forbidden_words_cards_have_none(client: APIClient, food: Category) -> None:
    make_word(food, "plain")
    cards = draw(client, 30, food, forbidden=False).json()
    assert {card["text"] for card in cards} == {*(f"food{i}" for i in range(6)), "plain"}
    assert all(card["forbidden"] == [] for card in cards)


def test_only_five_of_many_forbidden_words_are_shown_in_a_random_order(client: APIClient) -> None:
    category = make_category("big", words=0)
    make_word(category, "word", forbidden=(*FORBIDDEN, "f", "g"))
    shown = [draw(client, 1, category).json()[0]["forbidden"] for _ in range(40)]
    assert all(len(set(card)) == 5 for card in shown)
    assert len({card[0] for card in shown}) > 1
    assert len({frozenset(card) for card in shown}) > 1


def test_words_without_five_initial_forbidden_words_are_left_out(client: APIClient, food: Category) -> None:
    few = make_word(food, "few", forbidden=FORBIDDEN[:4])
    add_forbidden(few, "suggested", status=ForbiddenWord.Status.SUGGESTED)
    make_word(food, "retired", forbidden=FORBIDDEN, active=False)
    assert texts(draw(client, 30, food)) == {f"food{i}" for i in range(6)}
    # Without forbidden words it is playable; a retired word never is.
    assert "few" in texts(draw(client, 30, food, forbidden=False))
    assert "retired" not in texts(draw(client, 30, food, forbidden=False))


def test_suggested_forbidden_words_are_not_shown(client: APIClient) -> None:
    category = make_category("mixed", words=0)
    word = make_word(category, "word", forbidden=FORBIDDEN)
    add_forbidden(word, "x", "y", status=ForbiddenWord.Status.SUGGESTED)
    for _ in range(10):
        assert sorted(draw(client, 1, category).json()[0]["forbidden"]) == list(FORBIDDEN)


def test_hints_do_not_matter(client: APIClient) -> None:
    category = make_category("hints", words=0)
    make_word(category, "many hints", hints=("1", "2", "3", "4", "5", "6"))
    make_word(category, "no hints", hints=(), forbidden=FORBIDDEN)
    [card] = draw(client, 5, category).json()
    assert (card["text"], sorted(card["forbidden"])) == ("no hints", list(FORBIDDEN))


def test_category_without_card_words_is_an_error(client: APIClient) -> None:
    category = make_category("poor", words=0)
    make_word(category, "word", forbidden=FORBIDDEN[:4])
    response = draw(client, 5, category)
    assert response.status_code == 400
    assert response.json()["message"] == "Odabrane kategorije nemaju riječi za Alias. Odaberi drugu."


def test_every_word_comes_once_before_a_repeat_across_categories(client: APIClient, food: Category) -> None:
    sport = make_category("sport")
    first, second = texts(draw(client, 7, food, sport)), texts(draw(client, 5, food, sport, forbidden=False))
    assert len(first | second) == 12


def test_imposter_draws_count_too(client: APIClient, food: Category) -> None:
    for _ in range(5):
        assert client.post("/api/words/draw/", {"categories": [food.pk]}, format="json").status_code == 200
    drawn = set(WordDraw.objects.values_list("word__text", flat=True))
    assert texts(draw(client, 1, food)) == {f"food{i}" for i in range(6)} - drawn


def test_daily_limit_holds(client: APIClient, food: Category) -> None:
    limited = make_category("limited", daily_limit=2)
    assert len(texts(draw(client, 10, limited))) == 2
    assert draw(client, 10, limited, forbidden=False).status_code == 400
    # Another category goes on without it.
    assert texts(draw(client, 10, limited, food)) == {f"food{i}" for i in range(6)}


def test_locked_category_gives_nothing(client: APIClient, food: Category) -> None:
    premium = make_category("premium", required_role="premium")
    assert draw(client, 5, premium).status_code == 400
    assert all(text.startswith("food") for text in texts(draw(client, 30, premium, food)))


@pytest.mark.parametrize(("count", "forbidden"), [(0, True), (31, True), (None, True), (5, None), (5, "maybe")])
def test_input_is_checked(client: APIClient, food: Category, count: int | None, forbidden: Any) -> None:
    assert draw(client, count, food, forbidden=forbidden).status_code == 400


def test_forbidden_is_required(client: APIClient, food: Category) -> None:
    response = client.post("/api/words/cards/", {"categories": [food.pk], "count": 5}, format="json")
    assert response.status_code == 400


def test_the_old_taboo_address_is_gone(client: APIClient, food: Category) -> None:
    data = {"categories": [food.pk], "count": 5}
    assert client.post("/api/words/taboo/", data, format="json").status_code == 404


@pytest.mark.parametrize("categories", [1, 3])
@pytest.mark.parametrize("forbidden", [True, False])
def test_number_of_queries_does_not_grow_with_the_cards(
    client: APIClient, food: Category, django_assert_max_num_queries: Any, categories: int, forbidden: bool
) -> None:
    chosen = [food, *(make_category(f"c{i}") for i in range(categories - 1))]
    with django_assert_max_num_queries(10 + (2 if forbidden else 1) * categories):
        assert draw(client, 20, *chosen, forbidden=forbidden).status_code == 200


def test_every_seeded_general_word_makes_a_card() -> None:
    seed = json.loads(SEED_GENERAL.read_text(encoding="utf-8"))
    words = [entry["text"].lower() for entry in seed]
    assert len(words) == len(set(words)), "a word is in the file twice"
    for entry in seed:
        word = entry["text"].lower()
        for field in ["hints", "forbidden"]:
            given = {text.lower() for text in entry[field]}
            assert len(given) >= 5, (entry["text"], field)
            assert word not in given, (entry["text"], field)
