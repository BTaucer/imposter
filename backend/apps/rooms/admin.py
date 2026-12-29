from datetime import datetime

from django.contrib import admin
from django.db.models import QuerySet
from django.http import HttpRequest

from apps.rooms.models import Room, RoomMember
from apps.rooms.selectors import room_list_all_with_members


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    """Online rooms, read-only. Words and roles are not shown: an admin may be playing."""

    fields = ("code", "host", "member_names", "status", "created_at", "changed_at")
    readonly_fields = ("member_names", "status")
    list_display = ("code", "host", "member_names", "status", "created_at", "last_change")
    search_fields = ("code", "host__email")
    ordering = ("-created_at", "-pk")

    @admin.display(description="Members")
    def member_names(self, room: Room) -> str:
        return ", ".join(
            f"{m.name} (waiting)" if m.status == RoomMember.Status.PENDING else m.name for m in room.present_members
        )

    @admin.display(description="Status")
    def status(self, room: Room) -> str:
        if room.closed_at is not None:
            return "Closed"
        return "Playing" if room.game_id is not None else "Waiting room"

    @admin.display(description="Last change", ordering="changed_at")
    def last_change(self, room: Room) -> datetime:
        return room.changed_at

    def get_queryset(self, request: HttpRequest) -> QuerySet[Room]:
        return room_list_all_with_members()

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: Room | None = None) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Room | None = None) -> bool:
        return False
