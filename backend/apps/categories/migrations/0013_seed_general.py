import json
from pathlib import Path

from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps

SEED_FILE = Path(__file__).with_name("seed_general.json")
CATEGORY = "Općenito"


def seed_general(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    """The general words with their hints and forbidden words.

    Only adds what is missing: staff may have edited, retired or removed any of it.
    """
    db = schema_editor.connection.alias
    Category = apps.get_model("categories", "Category")
    Word = apps.get_model("categories", "Word")
    Hint = apps.get_model("categories", "Hint")
    ForbiddenWord = apps.get_model("categories", "ForbiddenWord")
    seed: list[dict] = json.loads(SEED_FILE.read_text(encoding="utf-8"))

    categories = Category.objects.using(db)
    category = categories.filter(name=CATEGORY).first()
    if category is None:
        last = categories.order_by("-position").values_list("position", flat=True).first()
        category = categories.create(name=CATEGORY, icon="shapes", position=0 if last is None else last + 1)

    words = {word.text: word for word in Word.objects.using(db).filter(category=category)}
    missing = [Word(category=category, text=entry["text"]) for entry in seed if entry["text"] not in words]
    Word.objects.using(db).bulk_create(missing, batch_size=500)
    words = Word.objects.using(db).filter(category=category).prefetch_related("hints", "forbidden_words")
    words = {word.text: word for word in words}

    hints, forbidden = [], []
    for entry in seed:
        word = words[entry["text"]]
        for model, texts, taken, new in [
            (Hint, entry["hints"], word.hints.all(), hints),
            (ForbiddenWord, entry["forbidden"], word.forbidden_words.all(), forbidden),
        ]:
            seen = {row.text.lower() for row in taken}
            for text in texts:
                if text.lower() not in seen:
                    seen.add(text.lower())
                    new.append(model(word=word, text=text, status="initial"))
    Hint.objects.using(db).bulk_create(hints, batch_size=500)
    ForbiddenWord.objects.using(db).bulk_create(forbidden, batch_size=500)


class Migration(migrations.Migration):
    dependencies = [("categories", "0012_forbiddenword")]

    operations = [migrations.RunPython(seed_general, migrations.RunPython.noop)]
