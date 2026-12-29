from datetime import datetime

from django.conf import settings
from django.db import models

from apps.core.models import BaseModel


class WordDrawQuerySet(models.QuerySet["WordDraw"]):
    def since(self, moment: datetime) -> "WordDrawQuerySet":
        return self.filter(created_at__gte=moment)


class WordDraw(BaseModel):
    """A word a user got for a round. Counts daily limits and avoids repeats."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="word_draws")
    word = models.ForeignKey("categories.Word", on_delete=models.CASCADE, related_name="draws")

    objects = WordDrawQuerySet.as_manager()

    class Meta:
        indexes = [models.Index(fields=["user", "created_at"], name="word_draw_user_created")]

    def __str__(self) -> str:
        return f"{self.user_id}: {self.word_id}"
