from django.db import models

from apps.core.models import BaseModel


class Round(BaseModel):
    """A finished round of a game, scored by the server."""

    class Winner(models.TextChoices):
        CIVILIANS = "civilians", "Civilians"
        IMPOSTERS = "imposters", "Impostors"

    game = models.ForeignKey("games.Game", on_delete=models.CASCADE, related_name="rounds")
    # The draw's round_id.
    key = models.UUIDField(unique=True)
    number = models.PositiveSmallIntegerField()
    # Staff may delete words; the text stays in word_text.
    word = models.ForeignKey(
        "categories.Word", on_delete=models.SET_NULL, null=True, blank=True, related_name="rounds"
    )
    word_text = models.CharField(max_length=60)
    # Empty unless a lone impostor was caught and had to guess the word.
    word_guessed = models.BooleanField(null=True, blank=True)
    winner = models.CharField(max_length=10, choices=Winner.choices)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["game", "number"], name="round_number_unique_in_game"),
            models.CheckConstraint(condition=models.Q(number__gte=1), name="round_number_positive"),
            models.CheckConstraint(
                condition=models.Q(winner__in=["civilians", "imposters"]), name="round_winner_valid"
            ),
        ]

    def __str__(self) -> str:
        return f"Round {self.number}"
