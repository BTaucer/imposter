from django.db import models
from django.db.models import Count, Exists, OuterRef, Q

from apps.categories.models.hint import Hint
from apps.core.models import BaseModel


# How many forbidden words a Taboo card shows. They are the word's hints.
TABOO_WORDS = 5


class WordQuerySet(models.QuerySet["Word"]):
    def active(self) -> "WordQuerySet":
        return self.filter(active=True)

    def playable(self) -> "WordQuerySet":
        """Words a round can be played with: active, with a hint for the impostors."""
        return self.active().filter(Exists(Hint.objects.initial().filter(word=OuterRef("pk"))))

    def taboo(self) -> "WordQuerySet":
        """Words a Taboo card can be made of: active, with enough hints to forbid."""
        initial = Count("hints", filter=Q(hints__status=Hint.Status.INITIAL))
        enough = Word.objects.annotate(n=initial).filter(n__gte=TABOO_WORDS)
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
