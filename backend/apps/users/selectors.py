import hashlib
from dataclasses import dataclass
from datetime import datetime, timedelta

from django.conf import settings
from django.contrib.auth import SESSION_KEY
from django.contrib.sessions.models import Session
from django.db.models import QuerySet
from django.utils import timezone

from apps.users.models import User

SESSION_ID_LENGTH = 32


@dataclass(frozen=True)
class SignedInSession:
    """An unexpired session of an existing user. `key` signs in whoever has it: never send it."""

    id: str
    key: str
    user_id: int
    expires_at: datetime
    last_activity: datetime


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


def session_id_of(*, key: str) -> str:
    """What names a session outside the server: a hash of its key, which cannot be turned back into it."""
    return hashlib.sha256(key.encode()).hexdigest()[:SESSION_ID_LENGTH]


def session_list_signed_in() -> list[SignedInSession]:
    """Unexpired sessions of existing users, the most recently active first.

    Every session is decoded to find its user, which is fine for the number of players we have.
    Sessions are saved on every request, so the last activity is the expiry less the cookie age.
    """
    age = timedelta(seconds=settings.SESSION_COOKIE_AGE)
    found: list[tuple[Session, int]] = []
    for row in Session.objects.filter(expire_date__gt=timezone.now()).order_by("-expire_date").iterator():
        user_id = row.get_decoded().get(SESSION_KEY)
        if isinstance(user_id, str) and user_id.isdecimal():
            found.append((row, int(user_id)))
    existing = set(user_list_all().filter(pk__in={user_id for _, user_id in found}).values_list("pk", flat=True))
    return [
        SignedInSession(
            id=session_id_of(key=row.session_key),
            key=row.session_key,
            user_id=user_id,
            expires_at=row.expire_date,
            last_activity=row.expire_date - age,
        )
        for row, user_id in found
        if user_id in existing
    ]
