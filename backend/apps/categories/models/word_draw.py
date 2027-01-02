from datetime import datetime

from django.conf import settings
from django.db import models

from apps.core.models import BaseModel


class WordDrawQuerySet(models.QuerySet["WordDraw"]):
    def since(self, moment: datetime) -> "WordDrawQuerySet":
        return self.filter(created_at__gte=moment)

    def own(self) -> "WordDrawQuerySet":
        """Without the words that somebody else drew for a round the user played in."""
        return self.filter(own=True)


class WordDraw(BaseModel):
    """A word a user got for a round. Avoids repeats, and the user's own draws count for daily limits.

    An online round has one row for each of its players, and only the host's is `own`.
    """

    class Game(models.TextChoices):
        """Which game the word was drawn for. The labels are the games' names in the app."""

        IMPOSTER = "imposter", "Uljez"
        GUESS = "guess", "Pogađaj"
        TRIO = "trio", "Sveta Trojka"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="word_draws")
    word = models.ForeignKey("categories.Word", on_delete=models.CASCADE, related_name="draws")
    own = models.BooleanField(default=True, help_text="Whether the user drew it, not the host of their online round.")
    game = models.CharField(max_length=10, choices=Game.choices, default=Game.IMPOSTER)
    # The Sveta Trojka card the word came on: each draw of a card writes three rows.
    trio_card = models.ForeignKey(
        "categories.TrioCard", on_delete=models.SET_NULL, null=True, blank=True, related_name="draws"
    )

    objects = WordDrawQuerySet.as_manager()

    class Meta:
        indexes = [
            models.Index(fields=["user", "created_at"], name="word_draw_user_created"),
            # For the statistics, which count everybody's draws over a period.
            models.Index(fields=["created_at"], name="word_draw_created"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(game__in=["imposter", "guess", "trio"]), name="word_draw_game_valid"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}: {self.word_id}"
