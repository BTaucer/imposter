from django.conf import settings
from django.db import models

from apps.core.models import BaseModel


class Game(BaseModel):
    """A whole game ("partija"): the same players over several rounds."""

    class Mode(models.TextChoices):
        SINGLE_PHONE = "single_phone", "Single phone"
        ONLINE = "online", "Online"

    # Made by the client, so that sending the same game again is harmless.
    key = models.UUIDField(unique=True)
    # Who entered the players.
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="games")
    mode = models.CharField(max_length=12, choices=Mode.choices)
    hints_on = models.BooleanField()
    # As in the first round stored; each round records its own impostors.
    imposter_count = models.PositiveSmallIntegerField()
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(mode__in=["single_phone", "online"]), name="game_mode_valid"
            ),
            models.CheckConstraint(
                condition=models.Q(imposter_count__gte=1, imposter_count__lte=5),
                name="game_imposter_count_valid",
            ),
        ]

    def __str__(self) -> str:
        return f"Game {self.key}"
