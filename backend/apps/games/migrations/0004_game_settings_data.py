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
    games = apps.get_model("games", "Game").objects.using(schema_editor.connection.alias)
    for game in games.only("pk", "hints_on", "imposter_count").iterator():
        game.settings = {**IMPOSTER_DEFAULTS, "imposters": game.imposter_count, "hints": game.hints_on}
        game.save(update_fields=["settings"])


def columns_from_settings(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    games = apps.get_model("games", "Game").objects.using(schema_editor.connection.alias)
    games.exclude(game="imposter").delete()  # the old table had only Uljez
    for game in games.only("pk", "settings").iterator():
        game.hints_on = bool(game.settings.get("hints", True))
        game.imposter_count = min(max(int(game.settings.get("imposters", 1)), 1), 5)
        game.save(update_fields=["hints_on", "imposter_count"])


class Migration(migrations.Migration):
    """hints_on and imposter_count into `settings`, the other keys at their defaults.

    Alone in its migration: Postgres will not alter a table whose rows were just changed.
    """

    dependencies = [("games", "0003_game_settings")]

    operations = [
        migrations.RunPython(settings_from_columns, columns_from_settings),
    ]
