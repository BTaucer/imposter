"""Telling the open sockets of a room that it changed. See apps/rooms/consumers.py.

Only the new version travels: every phone then asks for its own view over HTTP, where
`room_state_get` decides what it may see. So nothing secret can leak through here.
"""

import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

logger = logging.getLogger(__name__)


def room_group(*, room_id: int) -> str:
    return f"room-{room_id}"


def room_changed_send(*, room_id: int, version: int) -> None:
    """After the change is committed. A failure only delays the news until the next ping or poll."""
    layer = get_channel_layer()
    if layer is None:
        return
    try:
        async_to_sync(layer.group_send)(room_group(room_id=room_id), {"type": "room.changed", "version": version})
    except Exception:
        logger.exception("Could not tell room %s about version %s", room_id, version)
