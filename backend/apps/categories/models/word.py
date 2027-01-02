from django.db import models
from django.db.models import Count, Exists, OuterRef, Q

from apps.categories.models.forbidden_word import FORBIDDEN_PER_CARD, ForbiddenWord
from apps.categories.models.hint import Hint
from apps.core.models import BaseModel


class WordQuerySet(models.QuerySet["Word"]):
    def active(self) -> "WordQuerySet":
        return self.filter(active=True)

    def playable(self) -> "WordQuerySet":
        """Words a round can be played with: active, with a hint for the impostors."""
        return self.active().filter(Exists(Hint.objects.initial().filter(word=OuterRef("pk"))))

    def for_cards(self, *, forbidden: bool) -> "WordQuerySet":
        """Words an Alias card can be made of: active, and with forbidden words on, enough of them."""
        if not forbidden:
            return self.active()
        initial = Count("forbidden_words", filter=Q(forbidden_words__status=ForbiddenWord.Status.INITIAL))
        enough = Word.objects.annotate(n=initial).filter(n__gte=FORBIDDEN_PER_CARD)
        return self.active().filter(pk__in=enough.values("pk"))

    def with_suggested_hints(self) -> "WordQuerySet":
        return self.filter(Exists(Hint.objects.suggested().filter(word=OuterRef("pk"))))


class Word(BaseModel):
    category = models.ForeignKey("categories.Category", on_delete=models.CASCADE, related_name="words")
    text = models.CharField(max_length=60)
    active = models.BooleanField(default=True)

    objects = WordQuerySet.as_manager()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["category", "text"], name="word_unique_in_category"),
        ]

    def __str__(self) -> str:
        return self.text
