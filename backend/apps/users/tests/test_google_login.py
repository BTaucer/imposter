from typing import Any
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

import pytest
from django.test import Client

from apps.core.exceptions import ApplicationError
from apps.users.google import GoogleIdentity
from apps.users.models import User

pytestmark = pytest.mark.django_db

FETCH = "apps.users.services.google_identity_fetch"
ANA = GoogleIdentity(google_id="g1", email="ana@example.com", name="Ana", avatar_url="https://example.com/a.png")


@pytest.fixture(autouse=True)
def google(settings: Any) -> None:
    settings.APP_URL = "http://localhost:3000"
    settings.GOOGLE_CLIENT_ID = "client"
    settings.GOOGLE_CLIENT_SECRET = "secret"


def start(client: Client) -> str:
    query = parse_qs(urlsplit(client.get("/api/auth/google/")["Location"]).query)
    assert query["redirect_uri"] == ["http://localhost:3000/api/auth/google/callback"]
    return query["state"][0]


def callback(client: Client, **params: str) -> str:
    return client.get("/api/auth/google/callback/", params)["Location"]


def test_first_login_creates_the_user_and_second_updates_it(client: Client) -> None:
    with patch(FETCH, return_value=ANA):
        assert callback(client, state=start(client), code="c") == "http://localhost:3000/"
    assert client.get("/api/auth/user/").json()["user"] == {
        "name": "Ana",
        "email": "ana@example.com",
        "avatar_url": "https://example.com/a.png",
        "role": "basic",
    }
    assert not User.objects.get().has_usable_password()

    User.objects.update(role=User.Role.PREMIUM)  # signing in again must keep it
    renamed = GoogleIdentity(google_id="g1", email="new@example.com", name="Ana B", avatar_url="")
    with patch(FETCH, return_value=renamed):
        callback(client, state=start(client), code="c")
    assert (User.objects.get().email, User.objects.get().role) == ("new@example.com", User.Role.PREMIUM)


def test_wrong_or_reused_state_is_refused(client: Client) -> None:
    with patch(FETCH, return_value=ANA) as fetch:
        state = start(client)
        assert callback(client, state="other", code="c").endswith("?login=failed")
        assert callback(client, state=state, code="c").endswith("?login=failed")
        fetch.assert_not_called()


def test_cancelled_failed_and_disabled(client: Client) -> None:
    assert callback(client, state=start(client), error="access_denied").endswith("?login=cancelled")
    with patch(FETCH, side_effect=ApplicationError("x")):
        assert callback(client, state=start(client), code="c").endswith("?login=failed")

    User.objects.create_google_user(google_id="g1", email="a@example.com", name="", avatar_url="")
    User.objects.update(is_active=False)
    with patch(FETCH, return_value=ANA):
        assert callback(client, state=start(client), code="c").endswith("?login=failed")
    assert client.get("/api/auth/user/").json() == {"user": None}


def test_google_refusing_the_code_is_not_a_500(client: Client) -> None:
    with patch("apps.users.google.requests.post", return_value=Mock(ok=False, status_code=400, text="invalid_grant")):
        assert callback(client, state=start(client), code="bad").endswith("?login=failed")


def test_unconfigured(client: Client, settings: Any) -> None:
    settings.GOOGLE_CLIENT_ID = ""
    assert client.get("/api/auth/google/")["Location"].endswith("?login=unavailable")


def test_next_admin_round_trip(client: Client) -> None:
    def start_with(query: str) -> str:
        location = client.get(f"/api/auth/google/{query}")["Location"]
        return parse_qs(urlsplit(location).query)["state"][0]

    with patch(FETCH, return_value=ANA):
        assert callback(client, state=start_with("?next=admin"), code="c") == "http://localhost:3000/api/admin/"
        assert callback(client, state=start_with("?next=https://evil.example"), code="c") == "http://localhost:3000/"
        # A later login without it, and a failed callback, both forget it.
        start_with("?next=admin")
        assert callback(client, state=start_with(""), code="c") == "http://localhost:3000/"
        state = start_with("?next=admin")
        assert callback(client, state="other", code="c").endswith("?login=failed")
        assert "google_oauth_next" not in client.session


def test_logout_needs_csrf() -> None:
    client = Client(enforce_csrf_checks=True)
    user = User.objects.create_google_user(google_id="g1", email="a@example.com", name="", avatar_url="")
    client.force_login(user)
    client.get("/api/auth/user/")
    assert client.post("/api/auth/logout/", content_type="application/json").status_code == 403
    token = client.cookies["imposter_csrf"].value
    assert client.post("/api/auth/logout/", content_type="application/json", headers={"X-CSRFToken": token}).status_code == 204
    assert client.get("/api/auth/user/").json() == {"user": None}
