"""The socket a phone keeps open while it is in a room: news of changes, and being seen.

    server -> phone  {"type": "changed", "version": N}   on connecting and after every change
                     {"type": "pong", "version": N}      the answer to a ping
    phone -> server  {"type": "ping"}                     every few seconds; counts as being seen

No state travels here, only the version: the phone asks for its own view over HTTP
(`GET /api/rooms/current/`), so each player still gets only what `room_state_get` allows.
Only a signed-in member of an open room, or someone waiting to be let in, may connect.
"""

import time
from typing import Any

from asgiref.sync import async_to_sync
from channels.generic.websocket import JsonWebsocketConsumer

from apps.rooms.events import room_group
from apps.rooms.services import room_poll

# No longer in this room, or no longer in any: the phone stops and asks over HTTP.
CLOSE_NOT_IN_ROOM = 4403
# Pings closer together than this are not answered, so that one phone cannot keep the database busy.
PING_EVERY_AT_MOST = 2.0


class RoomConsumer(JsonWebsocketConsumer):
    room_id: int | None = None
    member_id: int | None = None
    last_ping: float = 0.0

    def connect(self) -> None:
        user = self.scope.get("user")
        if user is None or not user.is_authenticated:
            self.close()
            return
        member = room_poll(user=user)  # also notes that they are here
        if member is None:
            self.close()
            return
        self.room_id, self.member_id = member.room_id, member.pk
        async_to_sync(self.channel_layer.group_add)(room_group(room_id=member.room_id), self.channel_name)
        self.accept()
        # A change may have happened while the socket was down.
        self.send_json({"type": "changed", "version": member.room.version})

    def disconnect(self, code: int) -> None:
        if self.room_id is not None:
            async_to_sync(self.channel_layer.group_discard)(room_group(room_id=self.room_id), self.channel_name)

    @classmethod
    def decode_json(cls, text_data: str) -> Any:
        try:
            return super().decode_json(text_data)
        except ValueError:
            return None  # ignored, like any other message that is not a ping

    def receive_json(self, content: Any, **kwargs: Any) -> None:
        if not isinstance(content, dict) or content.get("type") != "ping":
            return
        now = time.monotonic()
        if now - self.last_ping < PING_EVERY_AT_MOST:
            return
        self.last_ping = now
        member = room_poll(user=self.scope["user"])
        if member is None or member.pk != self.member_id:
            self.close(code=CLOSE_NOT_IN_ROOM)
            return
        self.send_json({"type": "pong", "version": member.room.version})

    def room_changed(self, event: dict[str, Any]) -> None:
        self.send_json({"type": "changed", "version": event["version"]})
