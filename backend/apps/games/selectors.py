from uuid import UUID

from django.db.models import Count, IntegerField, OuterRef, Prefetch, QuerySet, Subquery, Sum
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404

from apps.games.models import Ballot, Game, GamePlayer, Round, RoundPlayer, Vote
from apps.users.models import User


def game_list_all() -> QuerySet[Game]:
    """Every game. For the admin and for recognising somebody else's key."""
    return Game.objects.all()


def game_list(*, user: User | None) -> QuerySet[Game]:
    """The games the user owns."""
    if user is None or not user.is_active:
        return Game.objects.none()
    return game_list_all().filter(owner=user)


def game_get(*, user: User, key: UUID, for_update: bool = False) -> Game:
    games = game_list(user=user)
    if for_update:
        games = games.select_for_update()
    return get_object_or_404(games, key=key)


def game_player_list_all() -> QuerySet[GamePlayer]:
    return GamePlayer.objects.all()


def game_player_list_all_with_points(*, game_id: int) -> QuerySet[GamePlayer]:
    """A game's players by seat, each with `total_points` over its rounds."""
    return (
        game_player_list_all()
        .filter(game=game_id)
        .annotate(total_points=Sum("round_players__points", default=0))
        .order_by("seat")
    )


def round_list_all() -> QuerySet[Round]:
    return Round.objects.all()


def round_player_list_all() -> QuerySet[RoundPlayer]:
    return RoundPlayer.objects.all()


def ballot_list_all() -> QuerySet[Ballot]:
    return Ballot.objects.all()


def vote_list_all() -> QuerySet[Vote]:
    return Vote.objects.all()


def game_list_all_with_counts() -> QuerySet[Game]:
    """Every game with its owner, its players by seat and `round_count`. For the admin."""
    rounds = round_list_all().filter(game=OuterRef("pk")).order_by().values("game").annotate(n=Count("pk"))
    return (
        game_list_all()
        .select_related("owner")
        .prefetch_related(Prefetch("players", queryset=game_player_list_all().order_by("seat")))
        .annotate(round_count=Coalesce(Subquery(rounds.values("n"), output_field=IntegerField()), 0))
    )


def game_list_all_with_history() -> QuerySet[Game]:
    """Every game with all that happened in it. For the admin.

    Players come by seat, each with `total_points`; rounds, their players and
    ballots come in order.
    """
    players = game_player_list_all().annotate(total_points=Sum("round_players__points", default=0))
    votes = vote_list_all().select_related("voter", "target").order_by("voter__seat")
    ballots = (
        ballot_list_all()
        .select_related("out")
        .prefetch_related(Prefetch("votes", queryset=votes))
        .order_by("number")
    )
    rounds = (
        round_list_all()
        .prefetch_related(
            Prefetch("players", queryset=round_player_list_all().select_related("player").order_by("player__seat")),
            Prefetch("ballots", queryset=ballots),
        )
        .order_by("number")
    )
    return (
        game_list_all()
        .select_related("owner")
        .prefetch_related(
            Prefetch("players", queryset=players.order_by("seat")),
            Prefetch("rounds", queryset=rounds),
        )
    )
