from django.conf import settings
from django.db import models

from apps.core.models import BaseModel


class Game(BaseModel):
    """A whole game ("partija") of any kind, with what it was played with.

    Uljez also keeps its players and rounds in their own tables; Pogađaj and Sveta Trojka store nothing
    but this row.
    """

    class Kind(models.TextChoices):
        """The labels are the games' names in the app."""

        IMPOSTER = "imposter", "Uljez"
        GUESS = "guess", "Pogađaj"
        TRIO = "trio", "Sveta Trojka"

    class Mode(models.TextChoices):
        SINGLE_PHONE = "single_phone", "Single phone"
        ONLINE = "online", "Online"

    # Made by the client, so that sending the same game again is harmless.
    key = models.UUIDField(unique=True)
    game = models.CharField(max_length=10, choices=Kind.choices)
    # Who started it; online, the room's host.
    host = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="games")
    mode = models.CharField(max_length=12, choices=Mode.choices)
    # The game's complete settings (apps/games/settings_schema.py), as when it started. Each
    # round of Uljez records its own impostors.
    settings = models.JSONField()
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(game__in=["imposter", "guess", "trio"]), name="game_game_valid"
            ),
            models.CheckConstraint(
                condition=models.Q(mode__in=["single_phone", "online"]), name="game_mode_valid"
            ),
            models.CheckConstraint(
                condition=models.Q(game="imposter") | models.Q(mode="single_phone"),
                name="game_only_imposter_online",
            ),
        ]

    def __str__(self) -> str:
        return f"Game {self.key}"
