from typing import Any

import pytest
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, connection
from django.db.migrations.executor import MigrationExecutor
from rest_framework.test import APIClient

from apps.core.exceptions import ApplicationError
from apps.users.models import User
from apps.users.services import user_delete, user_update

pytestmark = pytest.mark.django_db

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


def test_role_is_constrained() -> None:
    make_user("g1")
    with pytest.raises(IntegrityError):
        User.objects.update(role="owner")


@pytest.mark.parametrize("role", [User.Role.BASIC, User.Role.PREMIUM])
def test_only_admins_can_change_roles(role: str) -> None:
    user = make_user("g1", role=role)
    api = APIClient()
    api.force_login(user)
    assert api.post("/api/auth/user/", {"role": "admin"}, format="json").status_code == 405
    assert api.patch("/api/auth/user/", {"role": "admin"}, format="json").status_code == 405
    assert api.patch(f"/api/manage/users/{user.pk}/", {"role": "admin"}, format="json").status_code == 403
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
