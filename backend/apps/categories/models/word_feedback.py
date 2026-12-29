from django.conf import settings
from django.db import models

from apps.core.models import BaseModel


class WordFeedback(BaseModel):
    """What the players of one round thought of its word and hint."""

    class Rating(models.TextChoices):
        UP = "up", "Good"
        DOWN = "down", "Bad"

    word = models.ForeignKey("categories.Word", on_delete=models.CASCADE, related_name="feedback")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="word_feedback"
    )
    # Made by the server for each round. Each user rates a round once, however often it is changed.
    round_id = models.UUIDField()
    rating = models.CharField(max_length=4, choices=Rating.choices)
    comment = models.TextField(max_length=1000, blank=True)

    class Meta:
        verbose_name_plural = "word feedback"
        constraints = [
            models.UniqueConstraint(fields=["round_id", "user"], name="word_feedback_once_per_round_and_user"),
            models.CheckConstraint(condition=models.Q(rating__in=["up", "down"]), name="word_feedback_rating_valid"),
        ]

    def __str__(self) -> str:
        return f"{self.word_id}: {self.rating}"
