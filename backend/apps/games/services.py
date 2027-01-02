from collections.abc import Mapping, Sequence
from typing import Any
from uuid import UUID, uuid4

from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.categories.models import Word
from apps.categories.selectors import word_drawn_get
from apps.core.exceptions import ApplicationError
from apps.games.models import Ballot, Game, GamePlayer, Round, RoundPlayer, Vote
from apps.games.policies import GamePolicy
from apps.games.scoring import MAX_PLAYERS, RoundScore, score_round
from apps.games.selectors import (
    game_get,
    game_list_all,
    game_player_list_all,
    round_list_all,
    round_player_list_all,
)
from apps.games.settings_schema import IMPOSTER, settings_complete
from apps.users.models import User
from apps.users.selectors import user_lock

# Also the answers for somebody else's key, so they must reveal nothing.
ROUND_REFUSED = "Ovu rundu nije moguće spremiti."
GAME_REFUSED = "Ovu igru nije moguće spremiti."


@transaction.atomic
def game_round_save(
    *,
    user: User,
    game_key: UUID,
    player_names: list[str],
    settings: dict[str, Any],
    round_key: UUID,
    number: int,
    word_id: int,
    imposters: list[int],
    ballots: Sequence[Mapping[str, Any]],
    guessed: bool | None,
) -> RoundScore:
    """Score a round played on one phone and store it, with its game on the first one.

    `settings` are Uljez's, partial ones allowed; the round is scored with the points of the
    game as stored, whatever later rounds send. A round already stored under `round_key` is
    answered with its result and nothing is written, whatever else is sent with it.
    """
    user = user_lock(user=user)  # the same round sent twice at once is stored once

    stored = round_list_all().select_related("game").filter(key=round_key).first()
    if stored is not None:
        if stored.game.host_id != user.pk or stored.game.key != game_key:
            raise ApplicationError(ROUND_REFUSED)
        points = round_player_list_all().filter(round=stored).order_by("player__seat")
        return RoundScore(winner=stored.winner, points=list(points.values_list("points", flat=True)))

    settings = settings_complete(IMPOSTER, settings)
    # Checked before anything is stored; scored again below if the stored game's points differ.
    score = score_round(
        players=len(player_names), imposters=imposters, ballots=ballots, guessed=guessed, points=settings["points"]
    )
    word = word_drawn_get(user=user, word_id=word_id)
    if word is None:
        raise ApplicationError(ROUND_REFUSED)

    game, players = _game_for_round(user=user, key=game_key, player_names=player_names, settings=settings)
    if game.settings["points"] != settings["points"]:
        score = score_round(
            players=len(player_names),
            imposters=imposters,
            ballots=ballots,
            guessed=guessed,
            points=game.settings["points"],
        )
    if round_list_all().filter(game=game, number=number).exists():
        raise ApplicationError(ROUND_REFUSED)
    round_ = round_store(
        game=game,
        players=players,
        key=round_key,
        number=number,
        word=word,
        word_text=word.text,
        imposters=imposters,
        ballots=ballots,
        guessed=guessed,
        score=score,
    )
    if round_ is None:  # another account stored this key a moment ago
        raise ApplicationError(ROUND_REFUSED)
    return score


@transaction.atomic
def round_store(
    *,
    game: Game,
    players: Sequence[GamePlayer],
    key: UUID,
    number: int,
    word: Word | None,
    word_text: str,
    imposters: Sequence[int],
    ballots: Sequence[Mapping[str, Any]],
    guessed: bool | None,
    score: RoundScore,
) -> Round | None:
    """Store a scored round, however it was played. None if `key` is already taken.

    `players` are the round's, by seat of the round: `imposters`, `ballots` and `score`
    mean positions in this list, which in an online game may be only some of the game's.
    """
    round_, created = Round.objects.get_or_create(
        key=key,
        defaults={
            "game": game,
            "number": number,
            "word": word,
            "word_text": word_text,
            "word_guessed": guessed,
            "winner": score.winner,
        },
    )
    if not created:
        return None

    RoundPlayer.objects.bulk_create(
        RoundPlayer(round=round_, player=player, is_imposter=seat in imposters, points=score.points[seat])
        for seat, player in enumerate(players)
    )
    rows = Ballot.objects.bulk_create(
        Ballot(round=round_, number=i, out=players[ballot["out"]]) for i, ballot in enumerate(ballots, start=1)
    )
    Vote.objects.bulk_create(
        Vote(ballot=row, voter=players[vote["voter"]], target=players[vote["target"]])
        for row, ballot in zip(rows, ballots, strict=True)
        for vote in ballot["votes"]
    )
    return round_


@transaction.atomic
def game_online_create(*, host: User, settings: dict[str, Any]) -> Game:
    """A game of an online room, without players yet, with a copy of the room's settings."""
    return Game.objects.create(
        key=uuid4(),
        game=Game.Kind.IMPOSTER,
        host=host,
        mode=Game.Mode.ONLINE,
        settings=settings_complete(IMPOSTER, settings),
    )


@transaction.atomic
def game_start(*, user: User, key: UUID, game: str, settings: Any) -> tuple[Game, bool]:
    """Record the start of a game of Pogađaj or Sveta Trojka; True if it is new.

    The same key again answers the stored game, whatever else is sent with it.
    """
    if game not in (Game.Kind.GUESS, Game.Kind.TRIO):
        raise ApplicationError("Tako se spremaju samo Pogađaj i Sveta Trojka.", extra={"field": "game"})
    settings = settings_complete(game, settings)
    user = user_lock(user=user)  # the same game sent twice at once is stored once
    stored = game_list_all().filter(key=key).first()
    if stored is not None:
        if stored.host_id != user.pk or stored.game != game:
            raise ApplicationError(GAME_REFUSED)
        return stored, False
    try:
        with transaction.atomic():  # another account may take the key a moment before
            created = Game.objects.create(
                key=key, game=game, host=user, mode=Game.Mode.SINGLE_PHONE, settings=settings
            )
    except IntegrityError:
        raise ApplicationError(GAME_REFUSED) from None
    return created, True


@transaction.atomic
def game_players_join(*, game: Game, people: Sequence[tuple[int, str]]) -> list[GamePlayer]:
    """The seats of these (user id, name) pairs in an online game, by seat; new ones are added.

    The caller must not run it twice at once for one game.
    """
    existing = list(game_player_list_all().filter(game=game).order_by("seat"))
    by_user = {player.user_id: player for player in existing if player.user_id is not None}
    newcomers = [(user_id, name) for user_id, name in people if user_id not in by_user]
    first_free = existing[-1].seat + 1 if existing else 0
    if first_free + len(newcomers) > MAX_PLAYERS:
        raise ApplicationError(
            f"U jednoj partiji može biti najviše {MAX_PLAYERS} igrača. Završi igru i počni novu."
        )
    renamed = []
    for user_id, name in people:
        player = by_user.get(user_id)
        if player is not None and player.name != name:
            player.name = name
            renamed.append(player)
    game_player_list_all().bulk_update(renamed, ["name"])
    added = GamePlayer.objects.bulk_create(
        GamePlayer(game=game, user_id=user_id, seat=seat, name=name)
        for seat, (user_id, name) in enumerate(newcomers, start=first_free)
    )
    present = [by_user[user_id] for user_id, _ in people if user_id in by_user]
    return sorted([*present, *added], key=lambda player: player.seat)


@transaction.atomic
def game_close(*, game: Game) -> None:
    """Mark a game as over, once."""
    if game.finished_at is None:
        game.finished_at = timezone.now()
        game.save(update_fields=["finished_at", "updated_at"])


def _game_for_round(
    *, user: User, key: UUID, player_names: list[str], settings: dict[str, Any]
) -> tuple[Game, list[GamePlayer]]:
    """The user's one-phone game of Uljez under `key` and its players by seat, created if new."""
    game, created = Game.objects.get_or_create(
        key=key,
        defaults={"game": Game.Kind.IMPOSTER, "host": user, "mode": Game.Mode.SINGLE_PHONE, "settings": settings},
    )
    if created:
        players = GamePlayer.objects.bulk_create(
            GamePlayer(game=game, seat=seat, name=name) for seat, name in enumerate(player_names)
        )
        return game, players
    if game.host_id != user.pk or game.game != Game.Kind.IMPOSTER or game.mode != Game.Mode.SINGLE_PHONE:
        raise ApplicationError(ROUND_REFUSED)
    players = list(game_player_list_all().filter(game=game).order_by("seat"))
    if [player.name for player in players] != player_names:
        raise ApplicationError("Popis igrača ne odgovara ovoj partiji.")
    return game, players


@transaction.atomic
def game_finish(*, user: User, key: UUID) -> Game:
    """Mark the user's one-phone game, of any kind, as over. Finishing it again changes nothing."""
    game = game_get(user=user, key=key, for_update=True)
    if game.mode != Game.Mode.SINGLE_PHONE:
        raise ApplicationError("Online igru završava domaćin u sobi.")
    game_close(game=game)
    return game


@transaction.atomic
def game_delete(*, user: User, game_ids: list[int]) -> None:
    """Their players, rounds and votes go too."""
    if not GamePolicy.can_manage(user=user):
        raise PermissionDenied("Only admins can delete games.")
    game_list_all().filter(pk__in=game_ids).delete()
