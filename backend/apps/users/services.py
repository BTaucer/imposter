from typing import Any

from django.contrib.sessions.models import Session
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import Http404

from apps.core.exceptions import ApplicationError
from apps.rooms.services import room_forget_users
from apps.users.google import google_identity_fetch
from apps.users.models import User
from apps.users.policies import UserPolicy
from apps.users.selectors import (
    session_list_signed_in,
    user_get_by_google_id,
    user_list_all,
    user_list_by_email,
)


def user_google_login(*, code: str) -> User:
    """The account of whoever approved the Google sign-in, created on the first one."""
    identity = google_identity_fetch(code=code)

    with transaction.atomic():
        user = user_get_by_google_id(google_id=identity.google_id, for_update=True)
        if user is None:
            return User.objects.create_google_user(
                google_id=identity.google_id,
                email=identity.email,
                name=identity.name,
                avatar_url=identity.avatar_url,
            )
        if not user.is_active:
            raise ApplicationError("Ovaj račun je onemogućen.")

        user.email = identity.email
        user.name = identity.name
        user.avatar_url = identity.avatar_url
        user.full_clean()
        user.save(update_fields=["email", "name", "avatar_url", "updated_at"])
        return user


@transaction.atomic
def user_make_admin(*, email: str) -> User:
    """Make the account with this address an admin. Run by an operator, not by a player."""
    users = list(user_list_by_email(email=email).select_for_update())
    if not users:
        raise ApplicationError(f"Nobody with the e-mail {email!r} has signed in yet.")
    if len(users) > 1:
        raise ApplicationError(f"{len(users)} accounts have the e-mail {email!r}; none was changed.")

    user = users[0]
    user.role = User.Role.ADMIN
    user.full_clean()
    user.save(update_fields=["role", "updated_at"])
    return user


def _users_lock_for_managing(*, user: User, user_ids: list[int]) -> dict[int, User]:
    """The acting admin's row and the targets' rows, locked, by id.

    Locked in id order and checked afterwards, so two admins demoting each other
    at once cannot both succeed and leave nobody.
    """
    rows = user_list_all().select_for_update().filter(pk__in=[user.pk, *user_ids]).order_by("pk")
    locked = {row.pk: row for row in rows}
    actor = locked.get(user.pk)
    if actor is None or not UserPolicy.can_manage(user=actor):
        raise PermissionDenied("Only admins can manage users.")
    return locked


@transaction.atomic
def user_update(*, user: User, user_id: int, data: dict[str, Any]) -> User:
    """An admin changes somebody's `role` or `is_active`. Deactivating signs them out everywhere."""
    if not data.keys() <= {"role", "is_active"}:
        raise ValueError(f"Only role and is_active can be changed, not {sorted(data)}.")
    locked = _users_lock_for_managing(user=user, user_ids=[user_id])
    if user_id not in locked:
        raise ApplicationError("Taj korisnik više ne postoji.")

    target = locked[user_id]
    changed = [field for field, value in data.items() if getattr(target, field) != value]
    if not changed:
        return target
    if target.pk == user.pk:
        raise ApplicationError("Ne možeš promijeniti svoju ulogu ni onemogućiti svoj račun.")
    for field in changed:
        setattr(target, field, data[field])
    target.full_clean()
    target.save(update_fields=[*changed, "updated_at"])
    if "is_active" in changed and not target.is_active:
        _sessions_end(user_ids=[target.pk])
    return target


@transaction.atomic
def user_delete(*, user: User, user_ids: list[int]) -> None:
    """Their draws, games they entered and sessions go too; their feedback stays, without a name."""
    _users_lock_for_managing(user=user, user_ids=user_ids)
    if user.pk in user_ids:
        raise ApplicationError("Ne možeš obrisati svoj račun. Ništa nije obrisano.")
    room_forget_users(user_ids=user_ids)
    _sessions_end(user_ids=user_ids)
    user_list_all().filter(pk__in=user_ids).delete()


def _sessions_end(*, user_ids: list[int]) -> int:
    keys = [session.key for session in session_list_signed_in() if session.user_id in user_ids]
    deleted, _ = Session.objects.filter(session_key__in=keys).delete()
    return deleted


@transaction.atomic
def user_sign_out(*, user: User, user_id: int) -> int:
    """An admin ends all sessions of somebody. Returns how many there were."""
    locked = _users_lock_for_managing(user=user, user_ids=[user_id])
    if user_id not in locked:
        raise Http404
    return _sessions_end(user_ids=[user_id])


@transaction.atomic
def session_end(*, user: User, session_id: str) -> None:
    """An admin signs one session out, named by its id from `session_list_signed_in`."""
    _users_lock_for_managing(user=user, user_ids=[])
    key = next((session.key for session in session_list_signed_in() if session.id == session_id), None)
    if key is None:
        raise Http404
    Session.objects.filter(session_key=key).delete()
