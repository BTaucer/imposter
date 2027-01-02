from rest_framework.permissions import BasePermission
from rest_framework.request import Request
from rest_framework.views import APIView

from apps.users.policies import UserPolicy


class IsAdmin(BasePermission):
    """A signed-in, active user with the role admin. Everyone else gets 403."""

    message = "Ovo može samo administrator."

    def has_permission(self, request: Request, view: APIView) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and UserPolicy.can_manage(user=user))
