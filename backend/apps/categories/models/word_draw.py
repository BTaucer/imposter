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

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="word_draws")
    word = models.ForeignKey("categories.Word", on_delete=models.CASCADE, related_name="draws")
    own = models.BooleanField(default=True, help_text="Whether the user drew it, not the host of their online round.")

    objects = WordDrawQuerySet.as_manager()

    class Meta:
        indexes = [models.Index(fields=["user", "created_at"], name="word_draw_user_created")]

    def __str__(self) -> str:
        return f"{self.user_id}: {self.word_id}"
