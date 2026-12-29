from collections.abc import Callable
from typing import Any

from django import forms
from django.contrib import admin, messages
from django.contrib.auth.models import Group
from django.db import transaction
from django.db.models import QuerySet
from django.http import HttpRequest, HttpResponse, HttpResponseRedirect

from apps.core.exceptions import ApplicationError
from apps.users.models import User
from apps.users.selectors import user_list_all
from apps.users.services import user_delete, user_update

# Admins may edit all content; there are no groups or per-model permissions.
admin.site.unregister(Group)


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    """Accounts come from Google sign-in; here only their role and whether they are active change."""

    fields = ("email", "name", "role", "is_active", "last_login", "created_at")
    readonly_fields = ("email", "name", "last_login", "created_at")
    list_display = ("email", "name", "role", "is_active", "last_login", "created_at")
    list_filter = ("role", "is_active")
    search_fields = ("email", "name")
    ordering = ("-created_at", "-pk")

    def get_queryset(self, request: HttpRequest) -> QuerySet[User]:
        return user_list_all()

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def save_model(self, request: HttpRequest, obj: User, form: forms.ModelForm, change: bool) -> None:
        data = {field: form.cleaned_data[field] for field in form.changed_data}
        user_update(user=request.user, user_id=obj.pk, data=data)

    def delete_model(self, request: HttpRequest, obj: User) -> None:
        user_delete(user=request.user, user_ids=[obj.pk])

    def delete_queryset(self, request: HttpRequest, queryset: QuerySet[User]) -> None:
        user_delete(user=request.user, user_ids=list(queryset.values_list("pk", flat=True)))

    # A refusal from a service becomes an admin message. The transaction also undoes
    # the history entries the admin wrote before asking the service.
    def _refusal_as_message(self, request: HttpRequest, view: Callable[[], HttpResponse]) -> HttpResponse:
        try:
            with transaction.atomic():
                return view()
        except ApplicationError as exc:
            self.message_user(request, exc.message, messages.ERROR)
            return HttpResponseRedirect(request.get_full_path())

    def changelist_view(self, request: HttpRequest, extra_context: dict[str, Any] | None = None) -> HttpResponse:
        view = super().changelist_view
        return self._refusal_as_message(request, lambda: view(request, extra_context))

    def changeform_view(
        self,
        request: HttpRequest,
        object_id: str | None = None,
        form_url: str = "",
        extra_context: dict[str, Any] | None = None,
    ) -> HttpResponse:
        view = super().changeform_view
        return self._refusal_as_message(request, lambda: view(request, object_id, form_url, extra_context))

    def delete_view(
        self, request: HttpRequest, object_id: str, extra_context: dict[str, Any] | None = None
    ) -> HttpResponse:
        view = super().delete_view
        return self._refusal_as_message(request, lambda: view(request, object_id, extra_context))
