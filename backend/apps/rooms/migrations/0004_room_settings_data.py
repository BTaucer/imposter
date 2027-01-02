from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps

# Uljez's defaults when this migration was written, frozen: later changes of the defaults must not
# change what it does.
IMPOSTER_DEFAULTS = {
    "imposters": 1,
    "hints": True,
    "timer": None,
    "points": {"hit": 1, "first": 1, "allCaught": 1, "civilOut": 2, "hidden": 2, "word": 2},
}


def settings_from_columns(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    rooms = apps.get_model("rooms", "Room").objects.using(schema_editor.connection.alias)
    for room in rooms.only("pk", "hints_on", "imposter_count").iterator():
        room.settings = {**IMPOSTER_DEFAULTS, "imposters": room.imposter_count, "hints": room.hints_on}
        room.save(update_fields=["settings"])


def columns_from_settings(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    rooms = apps.get_model("rooms", "Room").objects.using(schema_editor.connection.alias)
    for room in rooms.only("pk", "settings").iterator():
        room.hints_on = bool(room.settings.get("hints", True))
        room.imposter_count = min(max(int(room.settings.get("imposters", 1)), 1), 5)
        room.save(update_fields=["hints_on", "imposter_count"])


class Migration(migrations.Migration):
    """imposter_count and hints_on into `settings`, the other keys at their defaults.

    Alone in its migration: Postgres will not alter a table whose rows were just changed.
    """

    dependencies = [("rooms", "0003_room_settings")]

    operations = [
        migrations.RunPython(settings_from_columns, columns_from_settings),
    ]
