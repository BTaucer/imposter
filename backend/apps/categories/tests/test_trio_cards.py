import importlib
import json
from collections import Counter
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from django.apps import apps
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, connection, transaction
from rest_framework.test import APIClient

from apps.categories.models import Category, TrioCard, TrioCardWord, Word, WordDraw
from apps.categories.services import trio_card_create, trio_card_update
from apps.categories.tests.helpers import make_word
from apps.core.exceptions import ApplicationError
from apps.games.tests.helpers import make_user
from apps.users.models import User

pytestmark = pytest.mark.django_db

URL = "/api/trio/cards/"
MIGRATIONS = Path(__file__).parents[1] / "migrations"
NONE_LEFT = "Odabrane kategorije nemaju kartica za Svetu Trojku. Odaberi drugu."


@pytest.fixture
def user() -> User:
    return make_user("player")


@pytest.fixture
def client(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


@pytest.fixture(autouse=True)
def food() -> Category:
    Category.objects.all().delete()  # the seeded ones; rolled back after the test
    return make_category("food", cards=3)


def make_category(name: str, *, cards: int, **fields: Any) -> Category:
    category = Category.objects.create(name=name, **fields)
    for i in range(cards):
        make_card(category, *(f"{name}{i}{letter}" for letter in "abc"))
    return category


def make_card(category: Category, *texts: str, methods: tuple[str, ...] = ("explain", "draw", "act")) -> TrioCard:
    words = [
        Word.objects.filter(category=category, text=text).first() or make_word(category, text)
        for text in texts
    ]
    card = TrioCard.objects.create(category=category)
    TrioCardWord.objects.bulk_create(
        TrioCardWord(card=card, position=i, word=word, method=method)
        for i, (word, method) in enumerate(zip(words, methods, strict=True), start=1)
    )
    return card


def draw(client: APIClient, count: Any, *categories: Category) -> Any:
    return client.post(URL, {"categories": [c.pk for c in categories], "count": count}, format="json")


def ids(response: Any) -> list[int]:
    assert response.status_code == 200, response.json()
    return [card["id"] for card in response.json()]


def test_anonymous_is_refused(food: Category) -> None:
    assert draw(APIClient(), 1, food).status_code == 403


def test_a_card_has_its_words_in_order_and_is_recorded(client: APIClient, user: User, food: Category) -> None:
    card = make_card(make_category("one", cards=0), "x", "y", "z", methods=("act", "explain", "draw"))
    [body] = draw(client, 5, card.category).json()
    words = list(card.words.order_by("position").select_related("word"))
    assert body == {
        "id": card.pk,
        "category": card.category_id,
        "words": [
            {"id": words[0].word_id, "text": "x", "method": "act"},
            {"id": words[1].word_id, "text": "y", "method": "explain"},
            {"id": words[2].word_id, "text": "z", "method": "draw"},
        ],
    }
    rows = WordDraw.objects.filter(user=user)
    assert sorted(rows.values_list("word__text", "game", "own", "trio_card")) == [
        (text, "trio", True, card.pk) for text in "xyz"
    ]


def test_least_drawn_first_across_categories(client: APIClient, food: Category) -> None:
    sport = make_category("sport", cards=2)
    first = ids(draw(client, 3, food, sport))
    second = ids(draw(client, 10, food, sport))
    assert len(set(first)) == 3
    assert set(second[:2]) == set(TrioCard.objects.values_list("pk", flat=True)) - set(first)
    assert len(second) == 5


def test_words_drawn_elsewhere_count(client: APIClient, food: Category, user: User) -> None:
    cards = list(TrioCard.objects.filter(category=food).order_by("pk"))
    for card in cards[:2]:
        WordDraw.objects.create(user=user, word=card.words.first().word, game="guess")
    for _ in range(5):
        assert ids(draw(client, 1, food)) == [cards[2].pk]
        WordDraw.objects.filter(trio_card=cards[2]).delete()


def test_inactive_cards_and_words_are_left_out(client: APIClient, food: Category) -> None:
    one, two, three = TrioCard.objects.filter(category=food).order_by("pk")
    one.active = False
    one.save()
    Word.objects.filter(pk=two.words.get(position=2).word_id).update(active=False)
    moved = three.words.get(position=1).word
    moved.category = make_category("other", cards=0)
    moved.save()
    response = draw(client, 10, food)
    assert (response.status_code, response.json()["message"]) == (400, NONE_LEFT)
    Word.objects.filter(pk=two.words.get(position=2).word_id).update(active=True)
    assert ids(draw(client, 10, food)) == [two.pk]


def test_a_card_with_a_deleted_word_is_left_out(client: APIClient, food: Category) -> None:
    one, two, three = TrioCard.objects.filter(category=food).order_by("pk")
    one.words.first().word.delete()
    assert sorted(ids(draw(client, 10, food))) == [two.pk, three.pk]


def test_daily_limit_needs_three_words_left(client: APIClient) -> None:
    limited = make_category("limited", cards=3, daily_limit=7)
    assert len(ids(draw(client, 10, limited))) == 2  # six words; a seventh cannot make a card
    response = draw(client, 1, limited)
    assert (response.status_code, response.json()["message"]) == (400, NONE_LEFT)
    make_word(limited, "single")
    client.post("/api/words/cards/", {"categories": [limited.pk], "count": 1, "forbidden": False}, format="json")
    response = draw(client, 1, limited)
    assert response.status_code == 400
    assert response.json()["message"] == "Današnje besplatne riječi su potrošene. Odaberi drugu kategoriju."


def test_locked_category_gives_nothing(client: APIClient, food: Category) -> None:
    premium = make_category("premium", cards=2, required_role="premium")
    assert draw(client, 5, premium).status_code == 400
    assert set(ids(draw(client, 10, premium, food))) == set(food.trio_cards.values_list("pk", flat=True))


@pytest.mark.parametrize("count", [0, 11, None, "x"])
def test_input_is_checked(client: APIClient, food: Category, count: Any) -> None:
    assert draw(client, count, food).status_code == 400
    assert not WordDraw.objects.exists()


@pytest.mark.parametrize("categories", [1, 3])
def test_queries_do_not_grow_with_the_cards(
    client: APIClient, food: Category, django_assert_max_num_queries: Any, categories: int
) -> None:
    chosen = [food, *(make_category(f"c{i}", cards=8) for i in range(categories - 1))]
    with django_assert_max_num_queries(10 + 2 * categories):
        assert len(ids(draw(client, 10, *chosen))) == min(10, 3 + 8 * (categories - 1))


def test_services_check_the_card(food: Category) -> None:
    boss = make_user("boss", staff=True)
    a, b, c = Word.objects.filter(category=food).order_by("pk")[:3]
    other = make_word(make_category("other", cards=0), "elsewhere")

    def words(*chosen: Word) -> list[dict[str, Any]]:
        return [{"word": word, "method": "draw"} for word in chosen]

    for chosen, message in [
        ((a, b), "točno tri"),
        ((a, b, c, c), "točno tri"),
        ((a, a, b), "različite"),
        ((a, b, other), "kategorije"),
    ]:
        with pytest.raises(ApplicationError, match=message):
            trio_card_create(user=boss, category=food, words=words(*chosen))
    card = trio_card_create(user=boss, category=food, words=words(c, b, a))
    assert list(card.words.order_by("position").values_list("word", flat=True)) == [c.pk, b.pk, a.pk]
    with pytest.raises(ApplicationError, match="kategorije"):
        trio_card_update(user=boss, card_id=card.pk, data={"category": other.category})
    with pytest.raises(PermissionDenied):
        trio_card_create(user=make_user("basic"), category=food, words=words(a, b, c))


def test_constraints(food: Category) -> None:
    card = TrioCard.objects.filter(category=food).first()
    word = card.words.get(position=1)
    for changes in [{"position": 4}, {"position": 0}, {"method": "sing"}, {"position": 2}]:
        with pytest.raises(IntegrityError):
            with transaction.atomic():
                TrioCardWord.objects.filter(pk=word.pk).update(**changes)
    with pytest.raises(IntegrityError):
        TrioCardWord.objects.create(card=card, position=3, word=word.word, method="act")


def test_the_seed_file_is_valid() -> None:
    general = {entry["text"] for entry in json.loads((MIGRATIONS / "seed_general.json").read_text(encoding="utf-8"))}
    seed = json.loads((MIGRATIONS / "seed_trio.json").read_text(encoding="utf-8"))
    assert seed
    for entry in seed:
        texts = [item["text"] for item in entry["words"]]
        assert len(texts) == 3, entry
        assert len(set(texts)) == 3, entry
        assert set(texts) <= general, entry
        assert {item["method"] for item in entry["words"]} <= set(TrioCardWord.Method.values), entry
    cards = [tuple((item["text"], item["method"]) for item in entry["words"]) for entry in seed]
    assert not [card for card, n in Counter(cards).items() if n > 1], "a card is in the file twice"


def test_the_seed_adds_only_what_is_missing() -> None:
    seed_trio = importlib.import_module("apps.categories.migrations.0015_seed_trio").seed_trio
    editor = SimpleNamespace(connection=connection)
    seed = json.loads((MIGRATIONS / "seed_trio.json").read_text(encoding="utf-8"))
    general = make_category("Općenito", cards=0)
    for entry in seed:
        for item in entry["words"]:
            Word.objects.get_or_create(category=general, text=item["text"])
    Word.objects.filter(category=general, text=seed[1]["words"][0]["text"]).delete()  # staff removed it

    seed_trio(apps, editor)
    seed_trio(apps, editor)
    stored = {
        tuple((row.word.text, row.method) for row in card.words.order_by("position").select_related("word"))
        for card in TrioCard.objects.filter(category=general)
    }
    expected = {tuple((item["text"], item["method"]) for item in entry["words"]) for entry in seed}
    expected.remove(tuple((item["text"], item["method"]) for item in seed[1]["words"]))
    assert stored == expected
    assert TrioCard.objects.filter(category=general).count() == len(seed) - 1
