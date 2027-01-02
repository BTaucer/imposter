"""What the admin lists and counts. Everything here is for admins only; the APIs check that."""

from collections import Counter
from datetime import date, datetime, time, timedelta
from typing import Any

from django.db.models import (
    BooleanField,
    Count,
    Exists,
    ExpressionWrapper,
    F,
    Func,
    IntegerField,
    OuterRef,
    Prefetch,
    Q,
    QuerySet,
    Subquery,
)
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone

from apps.categories.models import (
    FORBIDDEN_PER_CARD,
    CategoryQuerySet,
    ForbiddenWord,
    ForbiddenWordQuerySet,
    Hint,
    HintQuerySet,
    TrioCardQuerySet,
    TrioCardWord,
    Word,
    WordDraw,
    WordFeedback,
    WordQuerySet,
)
from apps.categories.selectors import (
    category_list_all,
    category_list_all_with_word_count,
    forbidden_word_list_all,
    hint_list_all,
    trio_card_list_all,
    trio_card_words_prefetch,
    word_draw_list_all,
    word_feedback_list_all,
    word_list_all,
    word_list_all_with_counts,
)
from apps.games.models import Game, Round
from apps.games.selectors import game_list_all, game_list_all_with_counts, game_player_list_all, round_list_all
from apps.rooms.models import RoomMember, RoomQuerySet
from apps.rooms.selectors import room_list_all, room_list_all_with_members, room_member_list_all
from apps.users.models import User
from apps.users.selectors import session_list_signed_in, user_list_all

GAMES = WordDraw.Game.values
ROOM_OPEN, ROOM_PLAYING, ROOM_CLOSED = "open", "playing", "closed"


def category_list_for_manage() -> CategoryQuerySet:
    return category_list_all_with_word_count().order_by("position", "pk")


def word_list_for_manage(*, filters: dict[str, Any]) -> WordQuerySet:
    """Words by text, with the counts of `word_list_all_with_counts`."""
    words = word_list_all_with_counts()
    if filters.get("category") is not None:
        words = words.filter(category=filters["category"])
    if filters.get("active") is not None:
        words = words.filter(active=filters["active"])
    if filters.get("q"):
        q = filters["q"]
        words = words.filter(
            Q(text__icontains=q)
            | Exists(hint_list_all().filter(word=OuterRef("pk"), text__icontains=q))
            | Exists(forbidden_word_list_all().filter(word=OuterRef("pk"), text__icontains=q))
        )
    if filters.get("missing") == "hint":
        words = words.filter(initial_hint_count=0)
    elif filters.get("missing") == "forbidden":
        words = words.filter(initial_forbidden_word_count__lt=FORBIDDEN_PER_CARD)
    if filters.get("suggested") == "hint":
        words = words.filter(suggested_hint_count__gt=0)
    elif filters.get("suggested") == "forbidden":
        words = words.filter(suggested_forbidden_word_count__gt=0)
    return words.order_by("text", "pk")


def word_get_for_manage(*, word_id: int) -> Word | None:
    """One word with its counts, its hints and forbidden words in order, and `up` and `down` ratings."""
    feedback = word_feedback_list_all().filter(word=OuterRef("pk")).order_by().values("word")
    up = feedback.filter(rating=WordFeedback.Rating.UP).annotate(n=Count("pk")).values("n")
    down = feedback.filter(rating=WordFeedback.Rating.DOWN).annotate(n=Count("pk")).values("n")
    words = word_list_all_with_counts().annotate(
        up=Coalesce(Subquery(up, output_field=IntegerField()), 0),
        down=Coalesce(Subquery(down, output_field=IntegerField()), 0),
    )
    return (
        words.prefetch_related(
            Prefetch("hints", queryset=hint_list_all().order_by("pk")),
            Prefetch("forbidden_words", queryset=forbidden_word_list_all().order_by("pk")),
        )
        .filter(pk=word_id)
        .first()
    )


def trio_card_list_for_manage(*, filters: dict[str, Any]) -> TrioCardQuerySet:
    """Sveta Trojka cards, the newest first, with their category, words in order and `draw_count`."""
    # Each draw of a card writes a row for each of its three words.
    draws = word_draw_list_all().own().filter(trio_card=OuterRef("pk")).order_by().values("trio_card")
    cards = (
        trio_card_list_all()
        .select_related("category")
        .prefetch_related(trio_card_words_prefetch())
        .annotate(
            draw_rows=Coalesce(
                Subquery(draws.annotate(n=Count("pk")).values("n"), output_field=IntegerField()), 0
            )
        )
    )
    if filters.get("category") is not None:
        cards = cards.filter(category=filters["category"])
    if filters.get("active") is not None:
        cards = cards.filter(active=filters["active"])
    if filters.get("q"):
        words = TrioCardWord.objects.filter(card=OuterRef("pk"), word__text__icontains=filters["q"])
        cards = cards.filter(Exists(words))
    return cards.order_by("-created_at", "-pk")


def _text_list(rows: QuerySet, *, filters: dict[str, Any]) -> QuerySet:
    rows = rows.select_related("word__category")
    if filters.get("status"):
        rows = rows.filter(status=filters["status"])
    if filters.get("category") is not None:
        rows = rows.filter(word__category=filters["category"])
    if filters.get("q"):
        rows = rows.filter(Q(text__icontains=filters["q"]) | Q(word__text__icontains=filters["q"]))
    return rows.order_by("-created_at", "-pk")


def hint_list_for_manage(*, filters: dict[str, Any]) -> HintQuerySet:
    """Hints with their word and category, the newest first."""
    return _text_list(hint_list_all(), filters=filters)


def forbidden_word_list_for_manage(*, filters: dict[str, Any]) -> ForbiddenWordQuerySet:
    """Forbidden words with their word and category, the newest first."""
    return _text_list(forbidden_word_list_all(), filters=filters)


def word_feedback_list_for_manage(*, filters: dict[str, Any]) -> QuerySet[WordFeedback]:
    rows = word_feedback_list_all().select_related("word__category", "user")
    if filters.get("rating"):
        rows = rows.filter(rating=filters["rating"])
    if filters.get("category") is not None:
        rows = rows.filter(word__category=filters["category"])
    if filters.get("q"):
        rows = rows.filter(Q(word__text__icontains=filters["q"]) | Q(comment__icontains=filters["q"]))
    return rows.order_by("-created_at", "-pk")


def _own_draws_per_user() -> Coalesce:
    draws = word_draw_list_all().own().filter(user=OuterRef("pk")).order_by().values("user")
    return Coalesce(Subquery(draws.annotate(n=Count("pk")).values("n"), output_field=IntegerField()), 0)


def user_list_for_manage(*, filters: dict[str, Any]) -> QuerySet[User]:
    """Users, the newest first, each with `draw_count`: the words they drew themselves."""
    users = user_list_all().annotate(draw_count=_own_draws_per_user())
    if filters.get("role"):
        users = users.filter(role=filters["role"])
    if filters.get("active") is not None:
        users = users.filter(is_active=filters["active"])
    if filters.get("q"):
        users = users.filter(Q(email__icontains=filters["q"]) | Q(name__icontains=filters["q"]))
    return users.order_by("-created_at", "-pk")


def user_get_for_manage(*, user_id: int) -> User | None:
    """One user with `draw_count`, `game_count` (games they started) and `draws_by_game`."""
    games = game_list_all().filter(host=OuterRef("pk")).order_by().values("host").annotate(n=Count("pk"))
    user = (
        user_list_all()
        .annotate(
            draw_count=_own_draws_per_user(),
            game_count=Coalesce(Subquery(games.values("n"), output_field=IntegerField()), 0),
        )
        .filter(pk=user_id)
        .first()
    )
    if user is not None:
        rows = word_draw_list_all().own().filter(user=user).values("game").annotate(n=Count("pk"))
        user.draws_by_game = {game: 0 for game in GAMES} | {row["game"]: row["n"] for row in rows}
    return user


def session_counts() -> Counter[int]:
    """The number of unexpired sessions of each user, by user id."""
    return Counter(session.user_id for session in session_list_signed_in())


def session_list_for_manage(*, filters: dict[str, Any]) -> list[Any]:
    """Unexpired sessions of existing users, each with its `user`, the most recently active first."""
    sessions = session_list_signed_in()
    if filters.get("user") is not None:
        sessions = [session for session in sessions if session.user_id == filters["user"]]
    users = user_list_all().in_bulk({session.user_id for session in sessions})
    return [{"session": session, "user": users[session.user_id]} for session in sessions]


def room_list_for_manage(*, filters: dict[str, Any]) -> RoomQuerySet:
    """Rooms, the newest first, with `present_members`, `has_round` and `round_count`.

    The live round is not even loaded: it holds the word and the roles.
    """
    # COUNT without a GROUP BY: one number for the room's current and last game together.
    rounds = (
        round_list_all()
        .filter(Q(game=OuterRef("game")) | Q(game=OuterRef("last_game")))
        .order_by()
        .annotate(n=Func(F("pk"), function="COUNT"))
        .values("n")
    )
    rooms = (
        room_list_all_with_members()
        .defer("live")
        .annotate(
            has_round=ExpressionWrapper(Q(live__isnull=False), output_field=BooleanField()),
            round_count=Coalesce(Subquery(rounds, output_field=IntegerField()), 0),
        )
    )
    status = filters.get("status")
    if status == ROOM_CLOSED:
        rooms = rooms.filter(closed_at__isnull=False)
    elif status == ROOM_PLAYING:
        rooms = rooms.open().filter(live__isnull=False)
    elif status == ROOM_OPEN:
        rooms = rooms.open().filter(live__isnull=True)
    if filters.get("q"):
        rooms = rooms.filter(Q(code__icontains=filters["q"]) | Q(host__email__icontains=filters["q"]))
    return rooms.order_by("-created_at", "-pk")


def game_list_for_manage(*, filters: dict[str, Any]) -> QuerySet[Game]:
    games = game_list_all_with_counts()
    if filters.get("game"):
        games = games.filter(game=filters["game"])
    if filters.get("mode"):
        games = games.filter(mode=filters["mode"])
    if filters.get("q"):
        q = filters["q"]
        named = game_player_list_all().filter(game=OuterRef("pk"), name__icontains=q)
        games = games.filter(Q(host__email__icontains=q) | Exists(named))
    return games.order_by("-created_at", "-pk")


def _per_day(rows: QuerySet, *fields: str, count: Any = None) -> dict[Any, int]:
    """Counts of `rows` by local day, and by `fields` after it."""
    counted = (
        rows.annotate(day=TruncDate("created_at"))
        .order_by()
        .values("day", *fields)
        .annotate(n=count if count is not None else Count("pk"))
    )
    return {tuple(row[key] for key in ("day", *fields)) if fields else row["day"]: row["n"] for row in counted}


def stats_get(*, days: int) -> dict[str, Any]:
    """The admin's numbers: totals now, and counts over the last `days` days, today included.

    Days are those of the server's time zone. A draw is one word drawn: an online round
    counts once, for its host. Active users are those who got a word, online players too.
    """
    today = timezone.localdate()
    first: date = today - timedelta(days=days - 1)
    start = timezone.make_aware(datetime.combine(first, time.min))

    users = user_list_all()
    by_role = dict(users.order_by().values("role").annotate(n=Count("pk")).values_list("role", "n"))
    draws = word_draw_list_all().since(start)
    own = word_draw_list_all().own()
    own_in_period = own.since(start)
    by_game = dict(own_in_period.order_by().values("game").annotate(n=Count("pk")).values_list("game", "n"))

    words = word_list_all().aggregate(words=Count("pk"), active=Count("pk", filter=Q(active=True)))
    active_words = word_list_all().active()

    games = game_list_all().filter(created_at__gte=start)
    rounds = round_list_all().filter(created_at__gte=start)
    round_totals = rounds.aggregate(
        rounds=Count("pk"),
        online_rounds=Count("pk", filter=Q(game__mode=Game.Mode.ONLINE)),
        civilian_wins=Count("pk", filter=Q(winner=Round.Winner.CIVILIANS)),
        imposter_wins=Count("pk", filter=Q(winner=Round.Winner.IMPOSTERS)),
    )
    rooms = room_list_all().open().aggregate(
        open=Count("pk", filter=Q(live__isnull=True)), playing=Count("pk", filter=Q(live__isnull=False))
    )
    present = room_member_list_all().filter(room__closed_at__isnull=True, status=RoomMember.Status.ACCEPTED)
    feedback = word_feedback_list_all().filter(created_at__gte=start)

    draws_per_day = _per_day(own_in_period, "game")
    games_per_day = _per_day(games, "game")
    by_kind: Counter[str] = Counter()
    for (_, game), n in games_per_day.items():
        by_kind[game] += n
    rounds_per_day = _per_day(rounds)
    new_per_day = _per_day(users.filter(created_at__gte=start))
    active_per_day = _per_day(draws, count=Count("user", distinct=True))
    per_day = []
    for offset in range(days):
        day = first + timedelta(days=offset)
        per_day.append(
            {
                "date": day.isoformat(),
                "draws": {game: draws_per_day.get((day, game), 0) for game in GAMES},
                "games": {game: games_per_day.get((day, game), 0) for game in GAMES},
                "rounds": rounds_per_day.get(day, 0),
                "new_users": new_per_day.get(day, 0),
                "active_users": active_per_day.get(day, 0),
            }
        )

    top = (
        own_in_period.order_by()
        .values("word_id", "word__text", "word__category__name")
        .annotate(draws=Count("pk"))
        .order_by("-draws", "word__text", "word_id")[:10]
    )
    worst = (
        feedback.order_by()
        .values("word_id", "word__text", "word__category__name")
        .annotate(
            up=Count("pk", filter=Q(rating=WordFeedback.Rating.UP)),
            down=Count("pk", filter=Q(rating=WordFeedback.Rating.DOWN)),
        )
        .filter(down__gt=0)
        .order_by("-down", "up", "word__text", "word_id")[:10]
    )

    return {
        "users": {
            "total": sum(by_role.values()),
            "active": draws.values("user").distinct().count(),
            "new": users.filter(created_at__gte=start).count(),
            "by_role": {role: by_role.get(role, 0) for role in User.Role.values},
            "signed_in": len(session_counts()),
        },
        "words": {
            "categories": category_list_all().count(),
            "words": words["words"],
            "active": words["active"],
            "hints": _by_status(hint_list_all(), Hint.Status),
            "forbidden": _by_status(forbidden_word_list_all(), ForbiddenWord.Status),
            "without_hint": active_words.exclude(pk__in=word_list_all().playable().values("pk")).count(),
            "without_forbidden": active_words.exclude(
                pk__in=word_list_all().for_cards(forbidden=True).values("pk")
            ).count(),
            "trio_cards": trio_card_list_all().aggregate(total=Count("pk"), active=Count("pk", filter=Q(active=True))),
        },
        "draws": {
            "total": own.count(),
            "period": sum(by_game.values()),
            "by_game": {game: by_game.get(game, 0) for game in GAMES},
        },
        "games": {game: by_kind[game] for game in GAMES},
        "imposter": {"games": by_kind[Game.Kind.IMPOSTER], **round_totals},
        "rooms": {**rooms, "members": present.count()},
        "feedback": feedback.aggregate(
            up=Count("pk", filter=Q(rating=WordFeedback.Rating.UP)),
            down=Count("pk", filter=Q(rating=WordFeedback.Rating.DOWN)),
        ),
        "per_day": per_day,
        "top_words": [_word_row(row) | {"draws": row["draws"]} for row in top],
        "worst_words": [_word_row(row) | {"up": row["up"], "down": row["down"]} for row in worst],
    }


def _word_row(row: dict[str, Any]) -> dict[str, Any]:
    return {"id": row["word_id"], "text": row["word__text"], "category": row["word__category__name"]}


def _by_status(rows: QuerySet, status: Any) -> dict[str, int]:
    return rows.aggregate(
        initial=Count("pk", filter=Q(status=status.INITIAL)), suggested=Count("pk", filter=Q(status=status.SUGGESTED))
    )
