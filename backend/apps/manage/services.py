"""What only the admin does and no other app owns. The rest of the admin uses the owning apps' services."""

from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.shortcuts import get_object_or_404

from apps.core.exceptions import ApplicationError
from apps.rooms.selectors import room_list_all
from apps.rooms.services.common import room_close, room_lock
from apps.users.models import User
from apps.users.policies import UserPolicy


@transaction.atomic
def room_close_by_admin(*, user: User, room_id: int) -> None:
    """Close an open room the way an idle one is closed: everybody is out and its game is over."""
    if not UserPolicy.can_manage(user=user):
        raise PermissionDenied("Only admins can close rooms.")
    get_object_or_404(room_list_all(), pk=room_id)
    room = room_lock(room_id=room_id)
    if room.closed_at is not None:
        raise ApplicationError("Soba je već zatvorena.")
    room_close(room=room)
