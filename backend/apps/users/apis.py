import secrets

from django.conf import settings
from django.contrib.auth import login, logout
from django.core.exceptions import ValidationError
from django.http import HttpRequest, HttpResponseRedirect
from django.utils.decorators import method_decorator
from django.views import View
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.exceptions import ApplicationError
from apps.users.google import google_authorize_url, google_is_configured
from apps.users.services import user_google_login

STATE_KEY = "google_oauth_state"
NEXT_KEY = "google_oauth_next"


def _back_to_app(*, login_result: str = "") -> HttpResponseRedirect:
    query = f"?login={login_result}" if login_result else ""
    return HttpResponseRedirect(f"{settings.APP_URL}/{query}")


class GoogleLoginStartView(View):
    """Sends the browser to Google. A plain view, because it is a page navigation."""

    def get(self, request: HttpRequest) -> HttpResponseRedirect:
        # Only this one destination can be asked for, never a URL.
        if request.GET.get("next") == "admin":
            request.session[NEXT_KEY] = "admin"
        else:
            request.session.pop(NEXT_KEY, None)
        if not google_is_configured():
            return _back_to_app(login_result="unavailable")
        # Ties the callback to this browser, so nobody can sign a victim into
        # someone else's account with a prepared link.
        state = secrets.token_urlsafe(32)
        request.session[STATE_KEY] = state
        return HttpResponseRedirect(google_authorize_url(state=state))


class GoogleLoginCallbackView(View):
    def get(self, request: HttpRequest) -> HttpResponseRedirect:
        to_admin = request.session.pop(NEXT_KEY, "") == "admin"
        expected = request.session.pop(STATE_KEY, "")
        given = request.GET.get("state", "")
        if not expected or not secrets.compare_digest(expected.encode(), given.encode()):
            return _back_to_app(login_result="failed")
        if request.GET.get("error"):
            return _back_to_app(login_result="cancelled")

        try:
            user = user_google_login(code=request.GET.get("code", ""))
        except (ApplicationError, ValidationError):
            return _back_to_app(login_result="failed")

        login(request, user)
        if to_admin:
            return HttpResponseRedirect(f"{settings.APP_URL}/api/admin/")
        return _back_to_app()


@method_decorator(ensure_csrf_cookie, name="dispatch")
class UserCurrentApi(APIView):
    """Who is signed in; `user` is null when nobody is."""

    permission_classes = (AllowAny,)

    class OutputSerializer(serializers.Serializer):
        name = serializers.CharField()
        email = serializers.EmailField()
        avatar_url = serializers.CharField()
        role = serializers.CharField()

    def get(self, request: Request) -> Response:
        user = request.user
        return Response({"user": self.OutputSerializer(user).data if user.is_authenticated else None})


class LogoutApi(APIView):
    def post(self, request: Request) -> Response:
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)
