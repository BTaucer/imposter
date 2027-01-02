import json
from pathlib import Path

from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps

SEED_FILE = Path(__file__).with_name("seed_trio.json")
CATEGORY = "Općenito"


def seed_trio(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    """The Sveta Trojka cards of the general words.

    Only adds what is missing: a card whose words staff removed is skipped, and so is one
    that already exists with the same three words and methods in the same order.
    """
    db = schema_editor.connection.alias
    Category = apps.get_model("categories", "Category")
    Word = apps.get_model("categories", "Word")
    TrioCard = apps.get_model("categories", "TrioCard")
    TrioCardWord = apps.get_model("categories", "TrioCardWord")
    seed: list[dict] = json.loads(SEED_FILE.read_text(encoding="utf-8"))

    category = Category.objects.using(db).filter(name=CATEGORY).first()
    if category is None:
        return
    words = {word.text: word for word in Word.objects.using(db).filter(category=category)}
    existing = set()
    for card in TrioCard.objects.using(db).filter(category=category).prefetch_related("words"):
        rows = sorted(card.words.all(), key=lambda row: row.position)
        existing.add(tuple((row.word_id, row.method) for row in rows))

    new_words = []
    for entry in seed:
        texts = [item["text"] for item in entry["words"]]
        if len(set(texts)) != len(texts) or not all(text in words for text in texts):
            continue
        key = tuple((words[item["text"]].pk, item["method"]) for item in entry["words"])
        if key in existing:
            continue
        existing.add(key)
        card = TrioCard.objects.using(db).create(category=category)
        new_words += [
            TrioCardWord(card=card, position=position, word_id=word_id, method=method)
            for position, (word_id, method) in enumerate(key, start=1)
        ]
    TrioCardWord.objects.using(db).bulk_create(new_words, batch_size=500)


class Migration(migrations.Migration):
    dependencies = [("categories", "0014_worddraw_game_trio_card")]

    operations = [migrations.RunPython(seed_trio, migrations.RunPython.noop)]
