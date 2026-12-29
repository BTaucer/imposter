import uuid
from datetime import timedelta
from typing import Any

import pytest
from django.contrib.auth.models import AnonymousUser
from django.db import IntegrityError
from django.utils import timezone
from rest_framework.test import APIClient

from apps.categories.models import Category, Word, WordDraw, WordFeedback
from apps.categories.policies import CategoryPolicy
from apps.categories.selectors import category_list_with_usage, word_draw_list, word_drawn_get
from apps.categories.services import word_draw
from apps.categories.tests.helpers import make_word
from apps.core.exceptions import ApplicationError
from apps.users.models import User

pytestmark = pytest.mark.django_db

LIMIT = 3


@pytest.fixture(autouse=True)
def categories() -> dict[str, Category]:
    Category.objects.all().delete()  # the seeded ones; rolled back after the test
    made = {}
    for position, (name, role, limit) in enumerate(
        [("food", "basic", None), ("sport", "basic", LIMIT), ("magic", "premium", None)]
    ):
        made[name] = Category.objects.create(name=name, required_role=role, position=position, daily_limit=limit)
        for i in range(5):
            make_word(made[name], f"{name}{i}")
    return made


def make_user(google_id: str = "g1") -> User:
    return User.objects.create_google_user(google_id=google_id, email="a@example.com", name="Ana", avatar_url="")


def signed_in(user: User | None = None) -> APIClient:
    client = APIClient()
    client.force_login(user or make_user())
    return client


def access_of(client: APIClient) -> dict[str, tuple[str, int | None]]:
    return {c["name"]: (c["access"], c["words_left"]) for c in client.get("/api/categories/").json()}


def draw(client: APIClient, *ids: int) -> Any:
    return client.post("/api/words/draw/", {"categories": list(ids)}, format="json")


@pytest.mark.parametrize(
    ("method", "url"),
    [("get", "/api/categories/"), ("post", "/api/words/draw/"), ("post", "/api/words/feedback/")],
)
def test_anonymous_is_refused_and_nothing_is_written(
    categories: dict[str, Category], method: str, url: str
) -> None:
    food = categories["food"]
    # Valid for either POST, so only signing in is missing.
    data = {"categories": [food.pk], "word": food.words.first().pk, "round_id": str(uuid.uuid4()), "rating": "up"}
    client = APIClient()
    response = client.get(url) if method == "get" else client.post(url, data, format="json")
    assert response.status_code == 403
    assert not WordDraw.objects.exists()
    assert not WordFeedback.objects.exists()


def test_basic_user_sees_what_is_open() -> None:
    assert access_of(signed_in()) == {"food": ("open", None), "sport": ("open", LIMIT), "magic": ("locked", None)}


def test_list_shape_and_order(categories: dict[str, Category]) -> None:
    Category.objects.filter(name="magic").update(position=0, icon="star")
    body = signed_in().get("/api/categories/").json()
    assert [c["name"] for c in body] == ["food", "magic", "sport"]  # position, then id
    assert body[1] == {
        "id": categories["magic"].pk,
        "name": "magic",
        "icon": "star",
        "required_role": "premium",
        "access": "locked",
        "words_left": None,
    }


def test_user_limit_counts_down_and_resets_next_day(categories: dict[str, Category]) -> None:
    client = APIClient()
    client.force_login(make_user())
    for left in range(LIMIT, 0, -1):
        assert access_of(client)["sport"] == ("open", left)
        assert draw(client, categories["sport"].pk).status_code == 200
    assert access_of(client)["sport"] == ("used_up", 0)

    response = draw(client, categories["sport"].pk)
    assert response.status_code == 400
    assert "potrošene" in response.json()["message"]

    WordDraw.objects.update(created_at=timezone.now() - timedelta(days=1))
    assert access_of(client)["sport"] == ("open", LIMIT)


def test_daily_limit_comes_from_the_category(categories: dict[str, Category]) -> None:
    Category.objects.filter(name="sport").update(daily_limit=1)
    user = make_user()
    client = APIClient()
    client.force_login(user)
    assert access_of(client)["sport"] == ("open", 1)
    word_draw(user=user, category_ids=[categories["sport"].pk])
    assert access_of(client)["sport"] == ("used_up", 0)
    with pytest.raises(ApplicationError):
        word_draw(user=user, category_ids=[categories["sport"].pk])


def test_daily_limit_cannot_be_zero() -> None:
    with pytest.raises(IntegrityError):
        Category.objects.filter(name="sport").update(daily_limit=0)


def test_used_up_category_is_skipped_when_another_is_chosen(categories: dict[str, Category]) -> None:
    user = make_user()
    sport, food = categories["sport"].pk, categories["food"].pk
    for _ in range(LIMIT):
        word_draw(user=user, category_ids=[sport])
    assert {word_draw(user=user, category_ids=[sport, food]).category_id for _ in range(6)} == {food}


def test_limits_are_per_user(categories: dict[str, Category]) -> None:
    ana, sport = make_user("g1"), categories["sport"].pk
    for _ in range(LIMIT):
        word_draw(user=ana, category_ids=[sport])
    assert word_draw(user=make_user("g2"), category_ids=[sport]).category_id == sport


def test_user_gets_every_word_once_before_a_repeat(categories: dict[str, Category]) -> None:
    user, food = make_user(), categories["food"].pk
    first = [word_draw(user=user, category_ids=[food]).pk for _ in range(5)]
    second = [word_draw(user=user, category_ids=[food]).pk for _ in range(5)]
    assert len(set(first)) == 5
    assert set(first) == set(second)


def test_players_together_get_every_word_once_before_a_repeat(categories: dict[str, Category]) -> None:
    ana, ivo, food = make_user("g1"), make_user("g2"), categories["food"].pk
    seen = [word_draw(user=ana, category_ids=[food]).pk, word_draw(user=ana, category_ids=[food]).pk]
    while len(seen) < 5:
        seen.append(word_draw(user=ivo, category_ids=[food], others=[ana]).pk)
    assert len(set(seen)) == 5
    # Every word has been seen: first come those that only one of them got.
    repeats = [word_draw(user=ivo, category_ids=[food], others=[ana]).pk for _ in range(2)]
    assert set(repeats) == set(seen[:2])


def test_word_drawn_by_another_player_is_not_ones_own(categories: dict[str, Category]) -> None:
    ana, ivo, sport = make_user("g1"), make_user("g2"), categories["sport"].pk
    word = word_draw(user=ana, category_ids=[sport], others=[ivo])
    assert word_drawn_get(user=ana, word_id=word.pk) == word
    assert word_drawn_get(user=ivo, word_id=word.pk) is None
    assert access_of(signed_in(ana))["sport"] == ("open", LIMIT - 1)
    assert access_of(signed_in(ivo))["sport"] == ("open", LIMIT)


@pytest.mark.parametrize("names", [["magic"], ["nope"], []])
def test_cannot_draw_from_closed_categories(categories: dict[str, Category], names: list[str]) -> None:
    ids = [categories[n].pk if n in categories else 10**9 for n in names]
    with pytest.raises(ApplicationError, match="barem jednu"):
        word_draw(user=make_user(), category_ids=ids)
    assert not WordDraw.objects.exists()


def test_draw_shape_and_record(categories: dict[str, Category]) -> None:
    food, user = categories["food"].pk, make_user()
    client = signed_in(user)
    response = draw(client, food)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"id", "category", "text", "hints", "round_id"}
    assert uuid.UUID(body["round_id"]).version == 4
    assert body["category"] == food
    assert list(word_draw_list(user=user).values_list("word", flat=True)) == [body["id"]]
    assert draw(client, food).json()["round_id"] != body["round_id"]


def test_inactive_category_is_not_listed_or_drawn(categories: dict[str, Category]) -> None:
    Category.objects.filter(name="food").update(active=False)
    user = make_user()
    assert "food" not in access_of(signed_in(user))
    with pytest.raises(ApplicationError):
        word_draw(user=user, category_ids=[categories["food"].pk])


def test_inactive_word_is_never_given(categories: dict[str, Category]) -> None:
    food = categories["food"]
    food.words.exclude(text="food0").update(active=False)
    user = make_user()
    for _ in range(5):
        assert word_draw(user=user, category_ids=[food.pk]).text == "food0"

    food.words.update(active=False)
    with pytest.raises(ApplicationError, match="barem jednu"):
        word_draw(user=user, category_ids=[food.pk])


def test_premium_stays_locked_for_users(categories: dict[str, Category]) -> None:
    with pytest.raises(ApplicationError):
        word_draw(user=make_user(), category_ids=[categories["magic"].pk])


def test_draw_list_is_scoped(categories: dict[str, Category]) -> None:
    ana, ivo = make_user("g1"), make_user("g2")
    word_draw(user=ana, category_ids=[categories["food"].pk])
    assert word_draw_list(user=ana).count() == 1
    assert word_draw_list(user=ivo).count() == 0
    assert word_draw_list(user=None).count() == 0
    assert word_draw_list(user=AnonymousUser()).count() == 0


def test_category_list_is_one_query(django_assert_num_queries: Any) -> None:
    user = make_user()
    with django_assert_num_queries(1):
        list(category_list_with_usage(user=user))
    client = APIClient()
    client.force_authenticate(user)  # without the queries of a session
    with django_assert_num_queries(1):
        assert client.get("/api/categories/").status_code == 200


@pytest.mark.parametrize("user", [None, AnonymousUser()])
def test_nothing_is_listed_for_nobody(user: AnonymousUser | None) -> None:
    assert not category_list_with_usage(user=user).exists()


def test_category_without_active_words_is_hidden_until_it_has_one() -> None:
    category = Category.objects.create(name="Prazna", position=99)
    word = make_word(category, "Riječ", hints=("trag",), active=False)
    user = make_user()
    client = signed_in(user)
    names = lambda: [c["name"] for c in client.get("/api/categories/").json()]  # noqa: E731
    assert "Prazna" not in names()
    with pytest.raises(ApplicationError):
        word_draw(user=user, category_ids=[category.pk])
    word.active = True
    word.save()
    assert "Prazna" in names()


def set_role(user: User, role: str) -> None:
    User.objects.filter(pk=user.pk).update(role=role)
    user.refresh_from_db()


@pytest.mark.parametrize("role", [User.Role.PREMIUM, User.Role.ADMIN])
def test_premium_role_opens_everything_without_limits(categories: dict[str, Category], role: str) -> None:
    user = make_user()
    set_role(user, role)
    client = APIClient()
    client.force_login(user)
    sport, magic = categories["sport"].pk, categories["magic"].pk
    for _ in range(LIMIT + 2):
        assert draw(client, sport).status_code == 200
    assert draw(client, magic).status_code == 200
    assert access_of(client) == {"food": ("open", None), "sport": ("open", None), "magic": ("open", None)}
    assert [c["required_role"] for c in client.get("/api/categories/").json()] == ["basic", "basic", "premium"]
    # Recorded as for a basic user, so words do not repeat.
    assert word_draw_list(user=user).count() == LIMIT + 3


def test_downgrade_to_basic_closes_again_and_counts_todays_draws(categories: dict[str, Category]) -> None:
    user = make_user()
    set_role(user, User.Role.PREMIUM)
    sport, magic = categories["sport"].pk, categories["magic"].pk
    word_draw(user=user, category_ids=[sport])
    word_draw(user=user, category_ids=[sport])
    word_draw(user=user, category_ids=[magic])

    set_role(user, User.Role.BASIC)
    client = APIClient()
    client.force_login(user)
    assert access_of(client)["sport"] == ("open", LIMIT - 2)
    assert access_of(client)["magic"] == ("locked", None)
    with pytest.raises(ApplicationError):
        word_draw(user=user, category_ids=[magic])
    word_draw(user=user, category_ids=[sport])
    with pytest.raises(ApplicationError, match="potrošene"):
        word_draw(user=user, category_ids=[sport])


def test_inactive_premium_user_gets_nothing_extra(categories: dict[str, Category]) -> None:
    user = make_user()
    User.objects.filter(pk=user.pk).update(role=User.Role.PREMIUM, is_active=False)
    with pytest.raises(ApplicationError):
        word_draw(user=user, category_ids=[categories["magic"].pk])


ROLES = ["basic", "premium", "admin"]
# Per user, the access to a category needing each of `ROLES`; None is not listed at all.
MATRIX = {
    "basic": ["open", "locked", None],
    "premium": ["open", "open", None],
    "admin": ["open", "open", "open"],
    "inactive": [None, None, None],
}


def make_viewer(kind: str) -> User:
    user = make_user()
    # The inactive one is an admin, so that nothing of the role may get through.
    User.objects.filter(pk=user.pk).update(
        role="admin" if kind == "inactive" else kind, is_active=kind != "inactive"
    )
    user.refresh_from_db()
    return user


@pytest.mark.parametrize(("required_role", "column"), [(role, i) for i, role in enumerate(ROLES)])
@pytest.mark.parametrize("kind", MATRIX)
def test_who_sees_and_draws_what(
    categories: dict[str, Category], kind: str, required_role: str, column: int
) -> None:
    category = categories["food"]
    Category.objects.filter(pk=category.pk).update(required_role=required_role)
    user, expected = make_viewer(kind), MATRIX[kind][column]

    listed = {c.pk: CategoryPolicy.access(user=user, category=c) for c in category_list_with_usage(user=user)}
    assert listed.get(category.pk) == expected

    if expected == "open":
        assert word_draw(user=user, category_ids=[category.pk]).category_id == category.pk
    else:
        # A category one may not know about answers like one that does not exist.
        with pytest.raises(ApplicationError, match="barem jednu"):
            word_draw(user=user, category_ids=[category.pk])


def test_admin_category_is_listed_only_for_admins(categories: dict[str, Category]) -> None:
    Category.objects.filter(name="magic").update(required_role="admin")
    user = make_user()
    client = signed_in(user)
    assert "magic" not in access_of(client)
    set_role(user, User.Role.ADMIN)
    client.force_login(user)
    assert access_of(client)["magic"] == ("open", None)


@pytest.mark.parametrize("kind", ["basic", "premium", "admin"])
def test_basic_category_without_a_daily_limit_never_runs_out(categories: dict[str, Category], kind: str) -> None:
    Category.objects.filter(name="sport").update(daily_limit=None)
    user, sport = make_viewer(kind), categories["sport"].pk
    client = APIClient()
    client.force_login(user)
    for _ in range(LIMIT + 2):
        assert draw(client, sport).status_code == 200
    assert access_of(client)["sport"] == ("open", None)


@pytest.mark.parametrize("role", ["premium", "admin"])
def test_daily_limit_applies_only_to_basic_categories(categories: dict[str, Category], role: str) -> None:
    Category.objects.filter(name="sport").update(required_role=role, daily_limit=1)
    user, sport = make_viewer(role), categories["sport"].pk
    for _ in range(3):
        word_draw(user=user, category_ids=[sport])
    client = APIClient()
    client.force_login(user)
    assert access_of(client)["sport"] == ("open", None)


def test_a_new_category_is_basic_and_has_no_limit() -> None:
    category = Category.objects.create(name="Nova")
    assert (category.required_role, category.daily_limit) == ("basic", None)
    category.full_clean()


def test_required_role_is_constrained() -> None:
    with pytest.raises(IntegrityError):
        Category.objects.filter(name="sport").update(required_role="owner")
