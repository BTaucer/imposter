from django.db import models
from django.db.models import Count, IntegerField, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce

from apps.core.models import BaseModel

WORDS_PER_TRIO_CARD = 3


class TrioCardQuerySet(models.QuerySet["TrioCard"]):
    def active(self) -> "TrioCardQuerySet":
        return self.filter(active=True)

    def playable(self) -> "TrioCardQuerySet":
        """Cards that can be drawn: active, with all three words active and still of the card's category."""
        good = (
            TrioCardWord.objects.filter(card=OuterRef("pk"), word__active=True, word__category=OuterRef("category"))
            .order_by()
            .values("card")
            .annotate(n=Count("pk"))
            .values("n")
        )
        return (
            self.active()
            .annotate(good_words=Coalesce(Subquery(good, output_field=IntegerField()), 0))
            .filter(good_words=WORDS_PER_TRIO_CARD)
        )


class TrioCard(BaseModel):
    """A Sveta Trojka card: three words of one category, from the easiest to the hardest."""

    category = models.ForeignKey("categories.Category", on_delete=models.CASCADE, related_name="trio_cards")
    active = models.BooleanField(default=True)

    objects = TrioCardQuerySet.as_manager()

    def __str__(self) -> str:
        return f"Trio card {self.pk}"


class TrioCardWord(BaseModel):
    """One word of a Sveta Trojka card, and how it is to be shown. Position 1 is worth 1 coin, 3 is worth 3."""

    class Method(models.TextChoices):
        EXPLAIN = "explain", "Objasni"
        DRAW = "draw", "Nacrtaj"
        ACT = "act", "Pokaži"

    card = models.ForeignKey("categories.TrioCard", on_delete=models.CASCADE, related_name="words")
    position = models.PositiveSmallIntegerField()
    word = models.ForeignKey("categories.Word", on_delete=models.CASCADE, related_name="trio_card_words")
    method = models.CharField(max_length=10, choices=Method.choices)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["card", "position"], name="trio_card_word_position_unique"),
            models.UniqueConstraint(fields=["card", "word"], name="trio_card_word_once"),
            models.CheckConstraint(
                condition=Q(position__gte=1, position__lte=WORDS_PER_TRIO_CARD), name="trio_card_word_position_valid"
            ),
            models.CheckConstraint(
                condition=Q(method__in=["explain", "draw", "act"]), name="trio_card_word_method_valid"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.card_id}: {self.position}"
