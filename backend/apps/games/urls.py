from django.urls import path

from apps.games.apis import GameFinishApi, GameRoundSaveApi, GameSettingsApi, GameStartApi

urlpatterns = [
    path("", GameStartApi.as_view(), name="game-start"),
    path("settings/", GameSettingsApi.as_view(), name="game-settings"),
    path("rounds/", GameRoundSaveApi.as_view(), name="game-round-save"),
    path("<uuid:key>/finish/", GameFinishApi.as_view(), name="game-finish"),
]
