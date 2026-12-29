import pytest
from django.core.management import CommandError, call_command

from apps.users.models import User

pytestmark = pytest.mark.django_db


def make_user(google_id: str, email: str) -> User:
    return User.objects.create_google_user(google_id=google_id, email=email, name="", avatar_url="")


def test_makes_the_user_an_admin_ignoring_case() -> None:
    user = make_user("g1", "Ana@Example.com")
    other = make_user("g2", "ivo@example.com")
    call_command("users_make_admin", "ana@example.com", verbosity=0)
    user.refresh_from_db()
    other.refresh_from_db()
    assert (user.role, other.role) == (User.Role.ADMIN, User.Role.BASIC)
    assert user.is_staff and not other.is_staff


def test_fails_for_somebody_who_never_signed_in() -> None:
    with pytest.raises(CommandError, match="signed in"):
        call_command("users_make_admin", "nobody@example.com")


def test_fails_when_several_accounts_match() -> None:
    make_user("g1", "ana@example.com")
    make_user("g2", "ANA@example.com")
    with pytest.raises(CommandError, match="2 accounts"):
        call_command("users_make_admin", "ana@example.com")
    assert not User.objects.filter(role=User.Role.ADMIN).exists()
