from django.db import models
from django.db.models import F, Q

from apps.core.models import BaseModel


class Vote(BaseModel):
    ballot = models.ForeignKey("games.Ballot", on_delete=models.CASCADE, related_name="votes")
    voter = models.ForeignKey("games.GamePlayer", on_delete=models.CASCADE, related_name="votes_cast")
    target = models.ForeignKey("games.GamePlayer", on_delete=models.CASCADE, related_name="votes_against")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["ballot", "voter"], name="vote_one_per_voter"),
            models.CheckConstraint(condition=~Q(target=F("voter")), name="vote_target_not_voter"),
        ]

    def __str__(self) -> str:
        return f"{self.ballot_id}: {self.voter_id}"
