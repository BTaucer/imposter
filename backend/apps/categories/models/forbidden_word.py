from django.db import models
from django.db.models.functions import Lower

from apps.core.models import BaseModel

# How many forbidden words an Alias card shows when they are on.
FORBIDDEN_PER_CARD = 5


class ForbiddenWordQuerySet(models.QuerySet["ForbiddenWord"]):
    def initial(self) -> "ForbiddenWordQuerySet":
        return self.filter(status=ForbiddenWord.Status.INITIAL)

    def suggested(self) -> "ForbiddenWordQuerySet":
        return self.filter(status=ForbiddenWord.Status.SUGGESTED)


class ForbiddenWord(BaseModel):
    """A word that may not be said while explaining the word in Alias."""

    class Status(models.TextChoices):
        INITIAL = "initial", "Initial"
        SUGGESTED = "suggested", "Suggested"

    word = models.ForeignKey("categories.Word", on_delete=models.CASCADE, related_name="forbidden_words")
    text = models.CharField(max_length=60)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.INITIAL,
        help_text="Only initial forbidden words are used in the game. A suggested one waits until an admin "
        "changes its status to initial.",
    )

    objects = ForbiddenWordQuerySet.as_manager()

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(status__in=["initial", "suggested"]), name="forbidden_word_status_valid"
            ),
            models.UniqueConstraint(
                "word",
                Lower("text"),
                name="forbidden_word_unique_in_word",
                violation_error_message="This word already has this forbidden word.",
            ),
        ]

    def __str__(self) -> str:
        return self.text
