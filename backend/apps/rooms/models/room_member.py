from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import BaseModel


class RoomMember(BaseModel):
    """A user's place in a room, or their request for one. One row per room and user."""

    class Status(models.TextChoices):
        PENDING = "pending", "Waiting"
        ACCEPTED = "accepted", "In the room"
        DECLINED = "declined", "Declined"
        LEFT = "left", "Left"
        REMOVED = "removed", "Removed"

    room = models.ForeignKey("rooms.Room", on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="room_memberships")
    name = models.CharField(max_length=14)
    color = models.PositiveSmallIntegerField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices)
    # When they asked, then when they were accepted: the host passes to whoever is in longest.
    joined_at = models.DateTimeField(default=timezone.now)
    last_seen_at = models.DateTimeField(default=timezone.now)
    # As last told to the others; flipping it raises the room's version.
    away = models.BooleanField(default=False)
    # How many times the host has declined or removed them.
    refusals = models.PositiveSmallIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["room", "user"], name="room_member_once"),
            # A closed room has nobody pending or accepted, so this means "one open room".
            models.UniqueConstraint(
                fields=["user"],
                condition=Q(status__in=["pending", "accepted"]),
                name="room_member_one_open_room_per_user",
            ),
            models.UniqueConstraint(
                fields=["room", "color"], condition=Q(status="accepted"), name="room_member_color_unique"
            ),
            models.CheckConstraint(
                condition=Q(status__in=["pending", "accepted", "declined", "left", "removed"]),
                name="room_member_status_valid",
            ),
            models.CheckConstraint(condition=Q(color__isnull=True) | Q(color__lte=11), name="room_member_color_valid"),
            models.CheckConstraint(
                condition=~Q(status="accepted") | Q(color__isnull=False), name="room_member_accepted_has_color"
            ),
            models.CheckConstraint(condition=~Q(name=""), name="room_member_name_given"),
        ]

    def __str__(self) -> str:
        return self.name


ACTIVE_STATUSES = (RoomMember.Status.PENDING, RoomMember.Status.ACCEPTED)
