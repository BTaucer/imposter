from typing import Any

import pytest
from django.contrib.admin.models import LogEntry
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, connection
from django.db.migrations.executor import MigrationExecutor
from django.test import Client
from rest_framework.test import APIClient

from apps.core.exceptions import ApplicationError
from apps.users.models import User
from apps.users.services import user_delete, user_update

pytestmark = pytest.mark.django_db

USERS = "/api/admin/users/user/"


def make_user(google_id: str, *, role: str = User.Role.BASIC, name: str = "") -> User:
    user = User.objects.create_google_user(
        google_id=google_id, email=f"{google_id}@example.com", name=name, avatar_url=""
    )
    User.objects.filter(pk=user.pk).update(role=role)
    user.refresh_from_db()
    return user


@pytest.fixture
def admin() -> User:
    return make_user("boss", role=User.Role.ADMIN)


@pytest.fixture
def browser(client: Client, admin: User) -> Client:
    client.force_login(admin)
    return client


def messages_of(response: Any) -> list[str]:
    return [str(message) for message in response.context["messages"]]


def test_role_is_constrained() -> None:
    make_user("g1")
    with pytest.raises(IntegrityError):
        User.objects.update(role="owner")


@pytest.mark.parametrize(
    ("role", "staff"),
    [("basic", False), ("premium", False), ("admin", True)],
)
def test_what_a_role_grants(role: str, staff: bool) -> None:
    user = make_user("g1", role=role)
    assert (user.is_staff, user.has_perm("x")) == (staff, staff)
    user.is_active = False
    assert (user.has_perm("x"), user.has_module_perms("users")) == (False, False)


@pytest.mark.parametrize("role", [User.Role.BASIC, User.Role.PREMIUM])
def test_only_admins_can_change_roles(client: Client, role: str) -> None:
    user = make_user("g1", role=role)
    api = APIClient()
    api.force_login(user)
    assert api.post("/api/auth/user/", {"role": "admin"}, format="json").status_code == 405
    assert api.patch("/api/auth/user/", {"role": "admin"}, format="json").status_code == 405
    client.force_login(user)
    assert client.post(f"{USERS}{user.pk}/change/", {"role": "admin"}).status_code == 302  # to the admin's login
    assert client.get("/api/admin/login/").status_code == 403
    with pytest.raises(PermissionDenied):
        user_update(user=user, user_id=user.pk, data={"role": "admin"})
    with pytest.raises(PermissionDenied):
        user_delete(user=user, user_ids=[make_user("g2").pk])
    user.refresh_from_db()
    assert user.role == role
    assert User.objects.count() == 2


def test_services_check_the_admin_as_stored_now(admin: User) -> None:
    other = make_user("g1", role=User.Role.ADMIN)
    stale = User.objects.get(pk=other.pk)
    user_update(user=admin, user_id=other.pk, data={"role": "basic"})
    with pytest.raises(PermissionDenied):
        user_update(user=stale, user_id=admin.pk, data={"role": "basic"})


def test_admin_cannot_lock_themselves_out_through_the_services(admin: User) -> None:
    for data in [{"role": "basic"}, {"is_active": False}]:
        with pytest.raises(ApplicationError):
            user_update(user=admin, user_id=admin.pk, data=data)
    user_update(user=admin, user_id=admin.pk, data={"role": "admin", "is_active": True})  # no change
    other = make_user("g1")
    with pytest.raises(ApplicationError):
        user_delete(user=admin, user_ids=[other.pk, admin.pk])
    assert User.objects.count() == 2


def test_list_filter_search_and_no_adding(browser: Client, django_assert_max_num_queries: Any) -> None:
    make_user("ana", role=User.Role.PREMIUM, name="Ana")
    make_user("ivo", name="Ivo")
    # Session and user, two counts, the rows, saving the session, and two savepoints twice.
    with django_assert_max_num_queries(10):
        response = browser.get(USERS)
    assert response.context["cl"].result_count == 3
    for query, found in [("role__exact=premium", 1), ("is_active__exact=0", 0), ("q=ivo", 1), ("q=Ana", 1)]:
        assert browser.get(f"{USERS}?{query}").context["cl"].result_count == found, query
    assert browser.get(f"{USERS}add/").status_code == 403


def test_admin_changes_only_role_and_active(browser: Client) -> None:
    user = make_user("ana", name="Ana")
    assert browser.get(f"{USERS}{user.pk}/change/").status_code == 200
    data = {"role": "premium", "email": "evil@example.com", "name": "Evil", "google_id": "x"}
    assert browser.post(f"{USERS}{user.pk}/change/", data).status_code == 302
    user.refresh_from_db()
    assert (user.role, user.is_active, user.email, user.name, user.google_id) == (
        "premium", False, "ana@example.com", "Ana", "ana",
    )


@pytest.mark.parametrize("data", [{"role": "basic", "is_active": "on"}, {"role": "admin"}])
def test_changing_yourself_shows_a_message(browser: Client, admin: User, data: dict[str, str]) -> None:
    response = browser.post(f"{USERS}{admin.pk}/change/", data, follow=True)
    assert response.status_code == 200
    assert messages_of(response) == ["You cannot change your own role or deactivate yourself."]
    admin.refresh_from_db()
    assert (admin.role, admin.is_active) == ("admin", True)
    assert not LogEntry.objects.exists()


def test_deleting_yourself_shows_a_message(browser: Client, admin: User) -> None:
    response = browser.post(f"{USERS}{admin.pk}/delete/", {"post": "yes"}, follow=True)
    assert response.status_code == 200
    assert messages_of(response) == ["You cannot delete your own account. Nothing was deleted."]
    assert User.objects.filter(pk=admin.pk).exists()
    assert not LogEntry.objects.exists()


def test_bulk_delete_with_yourself_deletes_nobody(browser: Client, admin: User) -> None:
    other = make_user("g1")
    action = {"action": "delete_selected", "post": "yes", "_selected_action": [other.pk, admin.pk]}
    response = browser.post(USERS, action, follow=True)
    assert response.status_code == 200
    assert messages_of(response) == ["You cannot delete your own account. Nothing was deleted."]
    assert User.objects.count() == 2
    assert not LogEntry.objects.exists()


def test_admin_deletes_others(browser: Client) -> None:
    one, two = make_user("g1"), make_user("g2")
    assert browser.post(f"{USERS}{one.pk}/delete/", {"post": "yes"}).status_code == 302
    action = {"action": "delete_selected", "post": "yes", "_selected_action": [two.pk]}
    assert browser.post(USERS, action).status_code == 302
    assert not User.objects.filter(pk__in=[one.pk, two.pk]).exists()


@pytest.mark.django_db(transaction=True)
def test_migrations_turn_staff_into_admins_and_back() -> None:
    def migrate(target: str | None) -> Any:
        executor = MigrationExecutor(connection)
        targets = [("users", target)] if target else executor.loader.graph.leaf_nodes()
        executor.migrate(targets)
        return MigrationExecutor(connection).loader.project_state(targets).apps.get_model("users", "User")

    try:
        old = migrate("0001_initial")
        old.objects.create(google_id="staff", email="s@example.com", is_staff=True)
        old.objects.create(google_id="player", email="p@example.com")

        new = migrate("0004_remove_user_is_staff")
        assert dict(new.objects.values_list("google_id", "role")) == {"staff": "admin", "player": "basic"}

        old = migrate("0001_initial")
        assert dict(old.objects.values_list("google_id", "is_staff")) == {"staff": True, "player": False}
    finally:
        migrate(None)
