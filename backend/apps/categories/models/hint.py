from django.db import models
from django.db.models.functions import Lower

from apps.core.models import BaseModel


class HintQuerySet(models.QuerySet["Hint"]):
    def initial(self) -> "HintQuerySet":
        return self.filter(status=Hint.Status.INITIAL)

    def suggested(self) -> "HintQuerySet":
        return self.filter(status=Hint.Status.SUGGESTED)


class Hint(BaseModel):
    """What an impostor is told instead of the word."""

    class Status(models.TextChoices):
        INITIAL = "initial", "Initial"
        SUGGESTED = "suggested", "Suggested"

    word = models.ForeignKey("categories.Word", on_delete=models.CASCADE, related_name="hints")
    text = models.CharField(max_length=60)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.INITIAL,
        help_text="Only initial hints are used in the game. A suggested one waits until an admin "
        "changes its status to initial.",
    )

    objects = HintQuerySet.as_manager()

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(status__in=["initial", "suggested"]), name="hint_status_valid"
            ),
            models.UniqueConstraint(
                "word",
                Lower("text"),
                name="hint_unique_in_word",
                violation_error_message="This word already has this hint.",
            ),
        ]

    def __str__(self) -> str:
        return self.text
