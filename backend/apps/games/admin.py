from django.contrib import admin
from django.db.models import QuerySet
from django.http import HttpRequest
from django.utils.html import format_html, format_html_join
from django.utils.safestring import SafeString

from apps.games.models import Ballot, Game, GamePlayer, Round
from apps.games.selectors import game_list_all_with_counts, game_list_all_with_history
from apps.games.services import game_delete


def _label(player: GamePlayer) -> str:
    """Seat and name: two players may have the same name."""
    return f"{player.seat + 1}. {player.name}"


def _table(headers: tuple[str, ...], rows: list[tuple[object, ...]]) -> SafeString:
    head = format_html_join("", "<th>{}</th>", ((header,) for header in headers))
    body = format_html_join(
        "", "<tr>{}</tr>", ((format_html_join("", "<td>{}</td>", ((cell,) for cell in row)),) for row in rows)
    )
    return format_html("<table><thead><tr>{}</tr></thead><tbody>{}</tbody></table>", head, body)


def _ballot_html(ballot: Ballot) -> SafeString:
    votes = [(_label(vote.voter), _label(vote.target)) for vote in ballot.votes.all()]
    return format_html(
        "<p><strong>Ballot {}</strong>, out: {}</p>{}",
        ballot.number,
        _label(ballot.out),
        _table(("Voter", "Voted for"), votes),
    )


def _round_html(round_: Round) -> SafeString:
    players = round_.players.all()
    impostors = ", ".join(_label(row.player) for row in players if row.is_imposter)
    guessed = {True: ", word guessed", False: ", word not guessed", None: ""}[round_.word_guessed]
    return format_html(
        "<h3>Round {}: {}</h3><p>Impostors: {}. Winner: {}{}.</p>{}{}",
        round_.number,
        round_.word_text,
        impostors,
        round_.get_winner_display(),
        guessed,
        _table(
            ("Player", "Role", "Points"),
            [(_label(r.player), "Impostor" if r.is_imposter else "Civilian", r.points) for r in players],
        ),
        format_html_join("", "{}", ((_ballot_html(ballot),) for ballot in round_.ballots.all())),
    )


@admin.register(Game)
class GameAdmin(admin.ModelAdmin):
    """Stored games. Read-only, but they can be deleted."""

    fields = ("created_at", "owner", "mode", "hints_on", "imposter_count", "finished_at", "key", "totals", "history")
    readonly_fields = ("totals", "history")
    list_display = ("created_at", "owner", "mode", "players", "rounds", "finished_at")
    list_filter = ("mode",)
    search_fields = ("owner__email", "players__name")
    ordering = ("-created_at", "-pk")

    @admin.display(description="Players", ordering="player_count")
    def players(self, game: Game) -> int:
        return game.player_count

    @admin.display(description="Rounds", ordering="round_count")
    def rounds(self, game: Game) -> int:
        return game.round_count

    @admin.display(description="Players and total points")
    def totals(self, game: Game) -> SafeString:
        return _table(("Player", "Points"), [(_label(p), p.total_points) for p in game.players.all()])

    @admin.display(description="Rounds")
    def history(self, game: Game) -> SafeString:
        return format_html_join("", "{}", ((_round_html(round_),) for round_ in game.rounds.all()))

    def get_queryset(self, request: HttpRequest) -> QuerySet[Game]:
        return game_list_all_with_counts()

    def get_object(self, request: HttpRequest, object_id: str, from_field: str | None = None) -> Game | None:
        if not object_id.isdecimal():
            return None
        return game_list_all_with_history().filter(pk=object_id).first()

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: Game | None = None) -> bool:
        return False

    def delete_model(self, request: HttpRequest, obj: Game) -> None:
        game_delete(user=request.user, game_ids=[obj.pk])

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[Game]) -> None:
        game_delete(user=request.user, game_ids=list(queryset.values_list("pk", flat=True)))
