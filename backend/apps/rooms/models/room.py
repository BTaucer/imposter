from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import BaseModel


class RoomQuerySet(models.QuerySet["Room"]):
    def open(self) -> "RoomQuerySet":
        return self.filter(closed_at__isnull=True)


class Room(BaseModel):
    """An online room: who is in it, its settings and the round being played."""

    # Four digits, random. Unique only among open rooms, so codes are used again.
    code = models.CharField(max_length=4)
    host = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="hosted_rooms"
    )
    closed_at = models.DateTimeField(null=True, blank=True)
    # Raised by every change a player can see; clients poll with it.
    version = models.PositiveIntegerField()
    # The last change made by a command. A room without one for 12 hours is closed.
    changed_at = models.DateTimeField(default=timezone.now)
    # The host has not polled for long enough that another member may take over.
    host_away = models.BooleanField(default=False)

    imposter_count = models.PositiveSmallIntegerField(default=1)
    hints_on = models.BooleanField(default=True)
    categories = models.ManyToManyField("categories.Category", blank=True, related_name="rooms")

    game = models.ForeignKey("games.Game", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    last_game = models.ForeignKey("games.Game", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    # The round being played, or the finished one still on screen; see apps/rooms/live.py.
    # Holds the secret word and the roles: never show it as it is.
    live = models.JSONField(null=True, blank=True, editable=False)

    objects = RoomQuerySet.as_manager()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["code"], condition=Q(closed_at__isnull=True), name="room_code_unique_while_open"
            ),
            models.CheckConstraint(condition=Q(code__regex=r"^[0-9]{4}$"), name="room_code_four_digits"),
            models.CheckConstraint(
                condition=Q(imposter_count__gte=1, imposter_count__lte=5), name="room_imposter_count_valid"
            ),
        ]

    def __str__(self) -> str:
        return f"Room {self.code}"
