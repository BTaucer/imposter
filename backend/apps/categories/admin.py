from typing import Any

from django import forms
from django.contrib import admin
from django.db.models import ForeignKey, QuerySet
from django.http import HttpRequest
from django.urls import reverse
from django.utils.html import format_html
from django.utils.safestring import SafeString

from apps.categories.models import Category, ForbiddenWord, Hint, Word, WordFeedback
from apps.categories.selectors import (
    category_list_all,
    category_list_all_with_word_count,
    forbidden_word_list_all,
    hint_list_all,
    word_feedback_list_all_with_hints,
    word_list_all_with_counts,
)
from apps.categories.services import (
    category_create,
    category_delete,
    category_update,
    forbidden_word_create,
    forbidden_word_delete,
    forbidden_word_update,
    forbidden_word_use,
    hint_create,
    hint_delete,
    hint_update,
    hint_use,
    word_create,
    word_delete,
    word_feedback_delete,
    word_update,
)


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    fields = ("name", "icon", "required_role", "daily_limit", "position", "active")
    list_display = ("name", "icon", "required_role", "daily_limit", "position", "active", "word_count")
    list_filter = ("required_role", "active")
    ordering = ("position", "pk")

    @admin.display(description="Words", ordering="word_count")
    def word_count(self, category: Category) -> int:
        return category.word_count

    def get_queryset(self, request: HttpRequest) -> QuerySet[Category]:
        return category_list_all_with_word_count()

    def save_model(self, request: HttpRequest, obj: Category, form: forms.ModelForm, change: bool) -> None:
        if change:
            data = {field: form.cleaned_data[field] for field in form.changed_data}
            category_update(user=request.user, category_id=obj.pk, data=data)
        else:
            # The admin goes on to use `obj`, so it needs the new row's id.
            obj.pk = category_create(user=request.user, **form.cleaned_data).pk

    def delete_model(self, request: HttpRequest, obj: Category) -> None:
        category_delete(user=request.user, category_ids=[obj.pk])

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[Category]) -> None:
        category_delete(user=request.user, category_ids=list(queryset.values_list("pk", flat=True)))


class WordListForm(forms.ModelForm):
    """A row of the word list, which has no category field of its own."""

    def _get_validation_exclusions(self) -> set[str]:
        # Django skips a unique constraint when one of its fields is not on the
        # form, and a duplicate word would then only fail while saving.
        return super()._get_validation_exclusions() - {"category"}


class WordListFormSet(forms.BaseModelFormSet):
    def clean(self) -> None:
        """Two rows of one save must not end up as the same word."""
        super().clean()
        seen: set[tuple[int, str]] = set()
        for form in self.forms:
            key = (form.instance.category_id, form.cleaned_data.get("text", ""))
            if key in seen:
                raise forms.ValidationError(f"The word {key[1]!r} is entered twice in one category.")
            seen.add(key)


class UniqueTextInlineFormSet(forms.BaseInlineFormSet):
    noun = ""  # what a row is, for the error

    def clean(self) -> None:
        """Two rows of one save must not be the same text, whatever their case."""
        super().clean()
        seen: set[str] = set()
        for form in self.forms:
            text = form.cleaned_data.get("text", "")
            if not text or form in self.deleted_forms:
                continue
            if text.lower() in seen:
                raise forms.ValidationError(f"The {self.noun} {text!r} is entered twice.")
            seen.add(text.lower())


class HintInlineFormSet(UniqueTextInlineFormSet):
    noun = "hint"


class ForbiddenWordInlineFormSet(UniqueTextInlineFormSet):
    noun = "forbidden word"


class HintInline(admin.TabularInline):
    model = Hint
    formset = HintInlineFormSet
    fields = ("text", "status")
    extra = 1

    def get_queryset(self, request: HttpRequest) -> QuerySet[Hint]:
        return hint_list_all().order_by("pk")


class ForbiddenWordInline(admin.TabularInline):
    """For Alias, which shows a few of them when forbidden words are on."""

    model = ForbiddenWord
    formset = ForbiddenWordInlineFormSet
    fields = ("text", "status")
    extra = 1

    def get_queryset(self, request: HttpRequest) -> QuerySet[ForbiddenWord]:
        return forbidden_word_list_all().order_by("pk")


class SuggestedHintsFilter(admin.SimpleListFilter):
    title = "suggested hints"
    parameter_name = "suggested"

    def lookups(self, request: HttpRequest, model_admin: admin.ModelAdmin) -> list[tuple[str, str]]:
        return [("yes", "Has suggested hints")]

    def queryset(self, request: HttpRequest, queryset: QuerySet[Word]) -> QuerySet[Word]:
        return queryset.with_suggested_hints() if self.value() == "yes" else queryset


@admin.register(Word)
class WordAdmin(admin.ModelAdmin):
    fields = ("category", "text", "active")
    inlines = (HintInline, ForbiddenWordInline)
    list_display = ("text", "category", "active", "initial_hints", "suggested_hints", "forbidden_words")
    list_display_links = ("category",)
    list_editable = ("text", "active")
    list_filter = ("category", "active", SuggestedHintsFilter)
    list_select_related = ("category",)
    search_fields = ("text", "hints__text", "forbidden_words__text")
    ordering = ("category__position", "category_id", "pk")

    @admin.display(description="Initial hints", ordering="initial_hint_count")
    def initial_hints(self, word: Word) -> int:
        return word.initial_hint_count

    @admin.display(description="Suggested hints", ordering="suggested_hint_count")
    def suggested_hints(self, word: Word) -> int:
        return word.suggested_hint_count

    @admin.display(description="Forbidden words", ordering="initial_forbidden_word_count")
    def forbidden_words(self, word: Word) -> int:
        return word.initial_forbidden_word_count

    def get_queryset(self, request: HttpRequest) -> QuerySet[Word]:
        return word_list_all_with_counts()

    def formfield_for_foreignkey(
        self, db_field: ForeignKey, request: HttpRequest, **kwargs: Any
    ) -> forms.ModelChoiceField:
        if db_field.name == "category":
            kwargs["queryset"] = category_list_all().order_by("position", "pk")
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def get_changelist_form(self, request: HttpRequest, **kwargs: Any) -> type[forms.ModelForm]:
        return super().get_changelist_form(request, form=WordListForm, **kwargs)

    def get_changelist_formset(self, request: HttpRequest, **kwargs: Any) -> type[forms.BaseModelFormSet]:
        return super().get_changelist_formset(request, formset=WordListFormSet, **kwargs)

    def save_model(self, request: HttpRequest, obj: Word, form: forms.ModelForm, change: bool) -> None:
        if change:
            data = {field: form.cleaned_data[field] for field in form.changed_data}
            word_update(user=request.user, word_id=obj.pk, data=data)
        else:
            obj.pk = word_create(user=request.user, **form.cleaned_data).pk

    def save_formset(
        self, request: HttpRequest, form: forms.ModelForm, formset: forms.BaseInlineFormSet, change: bool
    ) -> None:
        """The word's hints or forbidden words. `commit=False` writes nothing, it only sorts the rows out."""
        formset.save(commit=False)
        if formset.model is ForbiddenWord:
            self._save_forbidden_words(request, form.instance, formset)
        else:
            self._save_hints(request, form.instance, formset)

    def _save_hints(self, request: HttpRequest, word: Word, formset: forms.BaseInlineFormSet) -> None:
        if formset.deleted_objects:
            hint_delete(user=request.user, hint_ids=[hint.pk for hint in formset.deleted_objects])
        for hint, fields in formset.changed_objects:
            data = {field: getattr(hint, field) for field in fields}
            hint_update(user=request.user, hint_id=hint.pk, data=data)
        for hint in formset.new_objects:
            hint.pk = hint_create(user=request.user, word=word, text=hint.text, status=hint.status).pk

    def _save_forbidden_words(self, request: HttpRequest, word: Word, formset: forms.BaseInlineFormSet) -> None:
        if formset.deleted_objects:
            ids = [forbidden.pk for forbidden in formset.deleted_objects]
            forbidden_word_delete(user=request.user, forbidden_word_ids=ids)
        for forbidden, fields in formset.changed_objects:
            data = {field: getattr(forbidden, field) for field in fields}
            forbidden_word_update(user=request.user, forbidden_word_id=forbidden.pk, data=data)
        for forbidden in formset.new_objects:
            made = forbidden_word_create(user=request.user, word=word, text=forbidden.text, status=forbidden.status)
            forbidden.pk = made.pk

    def delete_model(self, request: HttpRequest, obj: Word) -> None:
        word_delete(user=request.user, word_ids=[obj.pk])

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[Word]) -> None:
        word_delete(user=request.user, word_ids=list(queryset.values_list("pk", flat=True)))


@admin.register(Hint)
class HintAdmin(admin.ModelAdmin):
    """Every hint in one place, to approve suggested ones. New ones are added on the word's page."""

    fields = ("word", "text", "status", "created_at")
    readonly_fields = ("word", "created_at")
    list_display = ("text", "word_link", "category", "status", "created_at")
    list_filter = ("status",)
    list_select_related = ("word__category",)
    search_fields = ("text", "word__text")
    ordering = ("-created_at", "-pk")
    actions = ("use_in_the_game",)

    @admin.display(description="Word", ordering="word__text")
    def word_link(self, hint: Hint) -> SafeString:
        url = reverse("admin:categories_word_change", args=[hint.word_id])
        return format_html('<a href="{}">{}</a>', url, hint.word.text)

    @admin.display(description="Category", ordering="word__category__name")
    def category(self, hint: Hint) -> str:
        return hint.word.category.name

    @admin.action(description="Use in the game", permissions=["change"])
    def use_in_the_game(self, request: HttpRequest, queryset: QuerySet[Hint]) -> None:
        changed = hint_use(user=request.user, hint_ids=list(queryset.values_list("pk", flat=True)))
        self.message_user(request, f"Hints put into the game: {changed}.")

    def get_queryset(self, request: HttpRequest) -> QuerySet[Hint]:
        return hint_list_all()

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def save_model(self, request: HttpRequest, obj: Hint, form: forms.ModelForm, change: bool) -> None:
        data = {field: form.cleaned_data[field] for field in form.changed_data}
        hint_update(user=request.user, hint_id=obj.pk, data=data)

    def delete_model(self, request: HttpRequest, obj: Hint) -> None:
        hint_delete(user=request.user, hint_ids=[obj.pk])

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[Hint]) -> None:
        hint_delete(user=request.user, hint_ids=list(queryset.values_list("pk", flat=True)))


@admin.register(ForbiddenWord)
class ForbiddenWordAdmin(admin.ModelAdmin):
    """Every forbidden word in one place, to approve suggested ones. New ones are added on the word's page."""

    fields = ("word", "text", "status", "created_at")
    readonly_fields = ("word", "created_at")
    list_display = ("text", "word_link", "category", "status", "created_at")
    list_filter = ("status",)
    list_select_related = ("word__category",)
    search_fields = ("text", "word__text")
    ordering = ("-created_at", "-pk")
    actions = ("use_in_the_game",)

    @admin.display(description="Word", ordering="word__text")
    def word_link(self, forbidden: ForbiddenWord) -> SafeString:
        url = reverse("admin:categories_word_change", args=[forbidden.word_id])
        return format_html('<a href="{}">{}</a>', url, forbidden.word.text)

    @admin.display(description="Category", ordering="word__category__name")
    def category(self, forbidden: ForbiddenWord) -> str:
        return forbidden.word.category.name

    @admin.action(description="Use in the game", permissions=["change"])
    def use_in_the_game(self, request: HttpRequest, queryset: QuerySet[ForbiddenWord]) -> None:
        ids = list(queryset.values_list("pk", flat=True))
        changed = forbidden_word_use(user=request.user, forbidden_word_ids=ids)
        self.message_user(request, f"Forbidden words put into the game: {changed}.")

    def get_queryset(self, request: HttpRequest) -> QuerySet[ForbiddenWord]:
        return forbidden_word_list_all()

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def save_model(self, request: HttpRequest, obj: ForbiddenWord, form: forms.ModelForm, change: bool) -> None:
        data = {field: form.cleaned_data[field] for field in form.changed_data}
        forbidden_word_update(user=request.user, forbidden_word_id=obj.pk, data=data)

    def delete_model(self, request: HttpRequest, obj: ForbiddenWord) -> None:
        forbidden_word_delete(user=request.user, forbidden_word_ids=[obj.pk])

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[ForbiddenWord]) -> None:
        ids = list(queryset.values_list("pk", flat=True))
        forbidden_word_delete(user=request.user, forbidden_word_ids=ids)


@admin.register(WordFeedback)
class WordFeedbackAdmin(admin.ModelAdmin):
    """What players said. Read-only; the word links to where it can be fixed."""

    fields = ("created_at", "word", "rating", "comment", "user", "round_id")
    list_display = ("created_at", "word_link", "hints", "category", "rating", "comment", "user")
    list_filter = ("rating", ("word__category", admin.RelatedOnlyFieldListFilter))
    list_select_related = ("word__category", "user")
    search_fields = ("word__text", "comment")
    ordering = ("-created_at", "-pk")

    @admin.display(description="Word", ordering="word__text")
    def word_link(self, feedback: WordFeedback) -> SafeString:
        url = reverse("admin:categories_word_change", args=[feedback.word_id])
        return format_html('<a href="{}">{}</a>', url, feedback.word.text)

    @admin.display(description="Hints")
    def hints(self, feedback: WordFeedback) -> str:
        return ", ".join(hint.text for hint in feedback.word.initial_hints)

    @admin.display(description="Category", ordering="word__category__name")
    def category(self, feedback: WordFeedback) -> str:
        return feedback.word.category.name

    def get_queryset(self, request: HttpRequest) -> QuerySet[WordFeedback]:
        return word_feedback_list_all_with_hints()

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: WordFeedback | None = None) -> bool:
        return False

    def delete_model(self, request: HttpRequest, obj: WordFeedback) -> None:
        word_feedback_delete(user=request.user, feedback_ids=[obj.pk])

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[WordFeedback]) -> None:
        word_feedback_delete(user=request.user, feedback_ids=list(queryset.values_list("pk", flat=True)))
