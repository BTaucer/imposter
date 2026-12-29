import json
from pathlib import Path

from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps

SEED_FILE = Path(__file__).with_name("seed_hints.json")


def seed_hints(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    """More hints for the starting words, once. Staff may have edited, renamed or removed any of them."""
    db = schema_editor.connection.alias
    Hint = apps.get_model("categories", "Hint")
    Word = apps.get_model("categories", "Word")
    seed: dict[str, list[str]] = json.loads(SEED_FILE.read_text(encoding="utf-8"))

    words = Word.objects.using(db).filter(category__name="Općenito", text__in=seed).prefetch_related("hints")
    new = []
    for word in words:
        taken = {hint.text.lower() for hint in word.hints.all()}
        for text in seed[word.text]:
            if text.lower() not in taken:
                taken.add(text.lower())
                new.append(Hint(word=word, text=text))
    Hint.objects.using(db).bulk_create(new, batch_size=500)


class Migration(migrations.Migration):
    dependencies = [("categories", "0008_remove_word_hint")]

    operations = [migrations.RunPython(seed_hints, migrations.RunPython.noop)]
