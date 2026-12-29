from django.urls import path

from apps.games.apis import GameFinishApi, GameRoundSaveApi

urlpatterns = [
    path("rounds/", GameRoundSaveApi.as_view(), name="game-round-save"),
    path("<uuid:key>/finish/", GameFinishApi.as_view(), name="game-finish"),
]
