from typing import Any

import pytest
from rest_framework.test import APIClient

from apps.games.tests.helpers import make_user
from apps.users.models import User

pytestmark = pytest.mark.django_db

ENDPOINTS = [
    ("get", "meta/"),
    ("get", "stats/"),
    ("get", "categories/"),
    ("post", "categories/"),
    ("patch", "categories/1/"),
    ("delete", "categories/1/"),
    ("post", "categories/order/"),
    ("get", "words/"),
    ("post", "words/"),
    ("post", "words/bulk/"),
    ("get", "words/1/"),
    ("patch", "words/1/"),
    ("delete", "words/1/"),
    ("post", "words/1/hints/"),
    ("get", "hints/"),
    ("patch", "hints/1/"),
    ("delete", "hints/1/"),
    ("post", "hints/use/"),
    ("post", "words/1/forbidden/"),
    ("get", "forbidden/"),
    ("patch", "forbidden/1/"),
    ("delete", "forbidden/1/"),
    ("post", "forbidden/use/"),
    ("get", "trio-cards/"),
    ("post", "trio-cards/"),
    ("get", "trio-cards/1/"),
    ("patch", "trio-cards/1/"),
    ("delete", "trio-cards/1/"),
    ("get", "feedback/"),
    ("delete", "feedback/1/"),
    ("get", "users/"),
    ("get", "users/1/"),
    ("patch", "users/1/"),
    ("delete", "users/1/"),
    ("post", "users/1/sign-out/"),
    ("get", "sessions/"),
    ("delete", "sessions/abc/"),
    ("get", "rooms/"),
    ("post", "rooms/1/close/"),
    ("get", "games/"),
    ("get", "games/1/"),
    ("delete", "games/1/"),
]


def as_user(role: str, *, active: bool = True) -> APIClient:
    user = make_user("someone")
    User.objects.filter(pk=user.pk).update(role=role, is_active=active)
    client = APIClient()
    client.force_login(user)
    return client


@pytest.mark.parametrize(
    "client",
    [
        pytest.param(lambda: APIClient(), id="anonymous"),
        pytest.param(lambda: as_user(User.Role.BASIC), id="basic"),
        pytest.param(lambda: as_user(User.Role.PREMIUM), id="premium"),
        pytest.param(lambda: as_user(User.Role.ADMIN, active=False), id="inactive admin"),
    ],
)
def test_only_active_admins_get_in(client: Any) -> None:
    api = client()
    for method, path in ENDPOINTS:
        response = getattr(api, method)(f"/api/manage/{path}", {}, format="json")
        assert response.status_code == 403, (method, path)
        assert response.json()["message"], (method, path)


def test_meta(api: APIClient) -> None:
    body = api.get("/api/manage/meta/").json()
    assert {"value": "star", "label": "Star"} in body["icons"]
    assert [role["value"] for role in body["roles"]] == ["basic", "premium", "admin"]
    assert body["games"] == [
        {"id": "imposter", "name": "Uljez"},
        {"id": "guess", "name": "Pogađaj"},
        {"id": "trio", "name": "Sveta Trojka"},
    ]
    assert body["methods"] == [
        {"value": "explain", "label": "Objasni"},
        {"value": "draw", "label": "Nacrtaj"},
        {"value": "act", "label": "Pokaži"},
    ]


def test_the_django_admin_is_gone(api: APIClient) -> None:
    assert api.get("/api/admin/").status_code == 404
    assert api.get("/api/admin/login/").status_code == 404
