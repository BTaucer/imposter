from django.contrib import admin
from django.urls import include, path

from apps.core.apis import HealthApi

urlpatterns = [
    path("api/health/", HealthApi.as_view(), name="health"),
    path("api/", include("apps.categories.urls")),
    path("api/games/", include("apps.games.urls")),
    path("api/rooms/", include("apps.rooms.urls")),
    path("api/admin/", admin.site.urls),
    path("api/auth/", include("apps.users.urls")),
]
