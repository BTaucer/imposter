from django.db.models import QuerySet

from apps.users.models import User


def user_list_all() -> QuerySet[User]:
    """Every user, unscoped. For signing in, locking the acting user's row and the admin."""
    return User.objects.all()


def user_get_by_google_id(*, google_id: str, for_update: bool = False) -> User | None:
    qs = user_list_all()
    if for_update:
        qs = qs.select_for_update()
    return qs.filter(google_id=google_id).first()


def user_list_by_email(*, email: str) -> QuerySet[User]:
    """Accounts with this address in any letter case. There can be more than one."""
    return user_list_all().filter(email__iexact=email)


def user_lock(*, user: User) -> User:
    """The acting user's row, locked until the transaction ends.

    Serializes operations that count the user's rows before adding one.
    """
    # no_key: rows that only point at the user, such as a game's players, can still be added.
    return user_list_all().select_for_update(no_key=True).get(pk=user.pk)
