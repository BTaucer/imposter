from django.urls import re_path

from apps.rooms.consumers import RoomConsumer

# Under /api like everything else, so the frontend's /api rewrite passes the socket on too.
# The slash is optional: the rewrite adds one, a direct connection may not.
websocket_urlpatterns = [
    re_path(r"^api/rooms/current/socket/?$", RoomConsumer.as_asgi(), name="room-socket"),
]
