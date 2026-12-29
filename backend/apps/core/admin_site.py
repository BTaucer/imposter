"""The Django admin, signed in to with Google like the rest of the app."""

from typing import Any

from django.contrib import admin
from django.http import Http404, HttpRequest, HttpResponse, HttpResponseForbidden, HttpResponseRedirect
from django.urls import reverse

LOGIN_URL = "/api/auth/google/?next=admin"


class ImposterAdminSite(admin.AdminSite):
    site_header = "Imposter"
    site_title = "Imposter admin"

    def login(self, request: HttpRequest, extra_context: dict[str, Any] | None = None) -> HttpResponse:
        if not request.user.is_authenticated:
            return HttpResponseRedirect(LOGIN_URL)
        if self.has_permission(request):
            return HttpResponseRedirect(reverse("admin:index", current_app=self.name))
        # Sending them to Google again would only loop back here.
        return HttpResponseForbidden("Ovaj račun nema pristup administraciji.")

    # Nobody has a password, so there is none to change.
    def password_change(self, request: HttpRequest, extra_context: dict[str, Any] | None = None) -> HttpResponse:
        raise Http404

    def password_change_done(
        self, request: HttpRequest, extra_context: dict[str, Any] | None = None
    ) -> HttpResponse:
        raise Http404
