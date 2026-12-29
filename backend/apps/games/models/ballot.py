from django.db import models

from apps.core.models import BaseModel


class Ballot(BaseModel):
    """One secret vote of a round, and who it put out."""

    round = models.ForeignKey("games.Round", on_delete=models.CASCADE, related_name="ballots")
    number = models.PositiveSmallIntegerField()
    out = models.ForeignKey("games.GamePlayer", on_delete=models.CASCADE, related_name="ballots_out")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["round", "number"], name="ballot_number_unique_in_round"),
            models.CheckConstraint(condition=models.Q(number__gte=1), name="ballot_number_positive"),
        ]

    def __str__(self) -> str:
        return f"{self.round_id}: ballot {self.number}"
