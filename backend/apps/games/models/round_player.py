from django.db import models

from apps.core.models import BaseModel


class RoundPlayer(BaseModel):
    """A player's role in a round and what it earned."""

    round = models.ForeignKey("games.Round", on_delete=models.CASCADE, related_name="players")
    player = models.ForeignKey("games.GamePlayer", on_delete=models.CASCADE, related_name="round_players")
    is_imposter = models.BooleanField()
    points = models.PositiveSmallIntegerField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["round", "player"], name="round_player_once"),
            models.CheckConstraint(condition=models.Q(points__gte=0), name="round_player_points_not_negative"),
        ]

    def __str__(self) -> str:
        return f"{self.round_id}: {self.player_id}"
