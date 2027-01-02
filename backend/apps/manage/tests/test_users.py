"""Users and their sessions."""

import hashlib
from datetime import datetime, timedelta
from typing import Any

import pytest
from django.conf import settings
from django.contrib.sessions.models import Session
from django.utils import timezone
from rest_framework.test import APIClient

from apps.categories.models import Category, WordDraw
from apps.categories.tests.helpers import make_word
from apps.games.models import Game
from apps.games.tests.helpers import make_user
from apps.manage.tests.helpers import play
from apps.users.models import User

pytestmark = pytest.mark.django_db

USERS = "/api/manage/users/"
SESSIONS = "/api/manage/sessions/"


def signed_in(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


def session_ids(api: APIClient, query: str = "") -> list[str]:
    return [row["id"] for row in api.get(f"{SESSIONS}?{query}").json()["results"]]


def test_list_filters_and_counts(api: APIClient, boss: User, django_assert_max_num_queries: Any) -> None:
    ana = make_user("ana")
    User.objects.filter(pk=ana.pk).update(role=User.Role.PREMIUM, name="Ana Anić")
    ivo = make_user("ivo")
    User.objects.filter(pk=ivo.pk).update(is_active=False, name="Ivo")
    signed_in(ana), signed_in(ana)
    word = make_word(Category.objects.create(name="Test"), "Kruh")
    WordDraw.objects.create(user=ana, word=word)
    WordDraw.objects.create(user=ana, word=word, own=False)

    with django_assert_max_num_queries(9):  # also every session and their users
        body = api.get(USERS).json()
    assert [row["email"] for row in body["results"]] == ["ivo@example.com", "ana@example.com", "boss@example.com"]
    row = body["results"][1]
    assert set(row) == {
        "id", "email", "name", "avatar_url", "role", "is_active", "last_login", "created_at", "sessions", "draws",
    }
    assert (row["role"], row["sessions"], row["draws"], row["last_login"] is not None) == ("premium", 2, 1, True)
    for query, found in [("role=premium", 1), ("active=false", 1), ("active=true", 2), ("q=ANIĆ", 1), ("q=ivo@", 1)]:
        assert api.get(f"{USERS}?{query}").json()["count"] == found, query


def test_detail_counts_games_and_draws_by_game(api: APIClient) -> None:
    ana = make_user("ana")
    client = signed_in(ana)
    category = Category.objects.create(name="Cards")
    for i in range(3):
        make_word(category, f"w{i}")
    assert client.post("/api/words/draw/", {"categories": [category.pk]}, format="json").status_code == 200
    body = {"categories": [category.pk], "count": 2, "forbidden": False}
    assert client.post("/api/words/cards/", body, format="json").status_code == 200
    play(client, WordDraw.objects.filter(user=ana, game="imposter").get().word)

    detail = api.get(f"{USERS}{ana.pk}/").json()
    assert (detail["games"], detail["draws"], detail["sessions"]) == (1, 3, 1)
    assert detail["draws_by_game"] == {"imposter": 1, "guess": 2, "trio": 0}
    assert api.get(f"{USERS}{10**9}/").status_code == 404


def test_change_role_and_deactivate_which_signs_out(api: APIClient, boss: User) -> None:
    ana = make_user("ana")
    client = signed_in(ana)
    other = signed_in(make_user("ivo"))
    response = api.patch(f"{USERS}{ana.pk}/", {"role": "premium"}, format="json")
    assert (response.status_code, response.json()["role"], response.json()["sessions"]) == (200, "premium", 1)

    response = api.patch(f"{USERS}{ana.pk}/", {"is_active": False}, format="json")
    assert (response.json()["is_active"], response.json()["sessions"]) == (False, 0)
    assert client.get("/api/auth/user/").json() == {"user": None}
    assert other.get("/api/auth/user/").json()["user"]  # somebody else stays in
    assert api.patch(f"{USERS}{ana.pk}/", {"role": "nope"}, format="json").status_code == 400
    assert api.patch(f"{USERS}{10**9}/", {"role": "basic"}, format="json").status_code == 404


@pytest.mark.parametrize("data", [{"role": "basic"}, {"is_active": False}])
def test_an_admin_cannot_demote_or_deactivate_themself(api: APIClient, boss: User, data: dict[str, Any]) -> None:
    response = api.patch(f"{USERS}{boss.pk}/", data, format="json")
    assert response.status_code == 400
    assert response.json() == {"message": "Ne možeš promijeniti svoju ulogu ni onemogućiti svoj račun.", "extra": {}}
    boss.refresh_from_db()
    assert (boss.role, boss.is_active) == ("admin", True)
    # Saying what is already so is no change.
    assert api.patch(f"{USERS}{boss.pk}/", {"role": "admin", "is_active": True}, format="json").status_code == 200


def test_an_admin_whose_role_was_just_taken_is_refused(api: APIClient, boss: User) -> None:
    other = make_user("other", staff=True)
    assert signed_in(other).patch(f"{USERS}{boss.pk}/", {"role": "basic"}, format="json").status_code == 200
    assert api.patch(f"{USERS}{other.pk}/", {"role": "basic"}, format="json").status_code == 403
    other.refresh_from_db()
    assert other.role == "admin"


def test_delete_a_user_with_their_games_and_sessions(api: APIClient, boss: User) -> None:
    ana = make_user("ana")
    client = signed_in(ana)
    word = make_word(Category.objects.create(name="Test"), "Kruh")
    WordDraw.objects.create(user=ana, word=word)
    play(client, word)
    assert Game.objects.filter(owner=ana).exists()

    response = api.delete(f"{USERS}{boss.pk}/")
    assert response.status_code == 400
    assert response.json()["message"] == "Ne možeš obrisati svoj račun. Ništa nije obrisano."
    assert api.delete(f"{USERS}{ana.pk}/").status_code == 204
    assert not User.objects.filter(pk=ana.pk).exists()
    assert not Game.objects.exists()
    assert Session.objects.count() == 1  # the admin's own


def test_sign_out_ends_all_sessions_of_a_user(api: APIClient, boss: User) -> None:
    ana = make_user("ana")
    one, two = signed_in(ana), signed_in(ana)
    assert api.post(f"{USERS}{ana.pk}/sign-out/").json() == {"ended": 2}
    assert one.get("/api/auth/user/").json() == {"user": None}
    assert two.get("/api/auth/user/").json() == {"user": None}
    assert api.post(f"{USERS}{ana.pk}/sign-out/").json() == {"ended": 0}
    assert api.post(f"{USERS}{10**9}/sign-out/").status_code == 404
    User.objects.filter(pk=ana.pk).update(is_active=False)
    ana.refresh_from_db()
    assert api.get(f"{USERS}{ana.pk}/").json()["sessions"] == 0


def test_signing_yourself_out(api: APIClient, boss: User) -> None:
    assert api.post(f"{USERS}{boss.pk}/sign-out/").json() == {"ended": 1}
    assert api.get("/api/auth/user/").json() == {"user": None}


def test_session_list_never_shows_a_key(api: APIClient, boss: User) -> None:
    ana = make_user("ana")
    signed_in(ana)
    anonymous = APIClient()
    anonymous.get("/api/auth/google/")  # a session without a user
    gone = make_user("gone")
    signed_in(gone)
    User.objects.filter(pk=gone.pk).delete()  # as if deleted before sessions were ended
    expired = signed_in(make_user("old"))
    Session.objects.filter(session_key=expired.cookies[settings.SESSION_COOKIE_NAME].value).update(
        expire_date=timezone.now() - timedelta(seconds=1)
    )

    response = api.get(SESSIONS)
    body = response.json()
    assert body["count"] == 2
    keys = set(Session.objects.values_list("session_key", flat=True))
    assert not any(key in response.content.decode() for key in keys)
    mine = api.cookies[settings.SESSION_COOKIE_NAME].value
    rows = {row["user"]["email"]: row for row in body["results"]}
    assert set(rows) == {"ana@example.com", "boss@example.com"}
    assert rows["boss@example.com"]["current"] and not rows["ana@example.com"]["current"]
    assert rows["boss@example.com"]["id"] == hashlib.sha256(mine.encode()).hexdigest()[:32]
    assert rows["ana@example.com"]["user"] == {"id": ana.pk, "email": "ana@example.com", "name": "Ana"}
    # As saved when the admin signed in.
    last = datetime.fromisoformat(rows["boss@example.com"]["last_activity"])
    assert timezone.now() - timedelta(seconds=5) < last < timezone.now()
    expires = datetime.fromisoformat(rows["boss@example.com"]["expires_at"])
    assert expires - last == timedelta(seconds=settings.SESSION_COOKIE_AGE)
    # Ana signed in after the admin's last request.
    assert [row["user"]["email"] for row in body["results"]] == ["ana@example.com", "boss@example.com"]
    assert [row["user"]["email"] for row in api.get(SESSIONS).json()["results"]][0] == "boss@example.com"
    assert session_ids(api, f"user={ana.pk}") == [rows["ana@example.com"]["id"]]


def test_end_one_session(api: APIClient) -> None:
    ana = make_user("ana")
    one, two = signed_in(ana), signed_in(ana)
    key = one.cookies[settings.SESSION_COOKIE_NAME].value
    session_id = hashlib.sha256(key.encode()).hexdigest()[:32]
    assert api.delete(f"{SESSIONS}{session_id}/").status_code == 204
    assert one.get("/api/auth/user/").json() == {"user": None}
    assert two.get("/api/auth/user/").json()["user"]
    assert api.delete(f"{SESSIONS}{session_id}/").status_code == 404
    assert api.delete(f"{SESSIONS}{key}/").status_code == 404  # the key itself names nothing


def test_end_your_own_session(api: APIClient) -> None:
    [row] = [row for row in api.get(SESSIONS).json()["results"] if row["current"]]
    assert api.delete(f"{SESSIONS}{row['id']}/").status_code == 204
    assert api.get("/api/auth/user/").json() == {"user": None}
