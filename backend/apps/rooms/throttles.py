"""Request limits per user, counted in the database so that every process sees the same count."""

from django.core.cache import caches
from django.db import connection, transaction
from rest_framework.request import Request
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView


class SharedUserThrottle(SimpleRateThrottle):
    cache = caches["shared"]

    def get_cache_key(self, request: Request, view: APIView) -> str:
        return f"throttle_{self.scope}_{request.user.pk}"

    def allow_request(self, request: Request, view: APIView) -> bool:
        # Requests sent at once must not all read the same count.
        with transaction.atomic():
            with connection.cursor() as cursor:
                cursor.execute(
                    "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", [self.get_cache_key(request, view)]
                )
            return super().allow_request(request, view)


class JoinPerMinuteThrottle(SharedUserThrottle):
    scope = "room_join_minute"


class JoinPerHourThrottle(SharedUserThrottle):
    scope = "room_join_hour"


class CreateThrottle(SharedUserThrottle):
    scope = "room_create"


class CommandThrottle(SharedUserThrottle):
    scope = "room_command"
