from django.conf import settings
from django.db import models

from apps.core.models import BaseModel


class GamePlayer(BaseModel):
    """One seat of a game."""

    game = models.ForeignKey("games.Game", on_delete=models.CASCADE, related_name="players")
    # The player's own account, in an online game. On one phone always empty.
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="game_seats"
    )
    seat = models.PositiveSmallIntegerField()
    name = models.CharField(max_length=40)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["game", "seat"], name="game_player_one_per_seat"),
            models.UniqueConstraint(
                fields=["game", "user"],
                condition=models.Q(user__isnull=False),
                name="game_player_one_seat_per_user",
            ),
            models.CheckConstraint(condition=models.Q(seat__lte=11), name="game_player_seat_valid"),
            models.CheckConstraint(condition=~models.Q(name=""), name="game_player_name_given"),
        ]

    def __str__(self) -> str:
        return self.name
