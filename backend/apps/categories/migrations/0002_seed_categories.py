import json
from pathlib import Path

from django.apps.registry import Apps
from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor

SEED_FILE = Path(__file__).with_name("seed_categories.json")


def seed_categories(apps: Apps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    """The starting content. From here on staff edit it in the admin."""
    Category = apps.get_model("categories", "Category")
    Word = apps.get_model("categories", "Word")
    db = schema_editor.connection.alias

    for position, data in enumerate(json.loads(SEED_FILE.read_text(encoding="utf-8"))):
        category = Category.objects.using(db).create(
            name=data["name"], icon=data["icon"], tier=data["tier"], position=position
        )
        Word.objects.using(db).bulk_create(
            [Word(category=category, text=w["text"], hint=w["hint"]) for w in data["words"]]
        )


class Migration(migrations.Migration):
    dependencies = [("categories", "0001_initial")]

    operations = [migrations.RunPython(seed_categories, migrations.RunPython.noop)]
