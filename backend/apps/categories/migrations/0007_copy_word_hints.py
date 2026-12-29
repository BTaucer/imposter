from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps
from django.db.models import OuterRef, Subquery, Value
from django.db.models.functions import Coalesce


def word_hints_to_table(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    db = schema_editor.connection.alias
    Hint = apps.get_model("categories", "Hint")
    words = apps.get_model("categories", "Word").objects.using(db).exclude(hint="")
    Hint.objects.using(db).bulk_create(
        [Hint(word_id=pk, text=hint.strip()) for pk, hint in words.values_list("pk", "hint") if hint.strip()],
        batch_size=500,
    )


def table_to_word_hints(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    """Each word gets back its oldest initial hint. The column holds only one."""
    db = schema_editor.connection.alias
    hints = apps.get_model("categories", "Hint").objects.using(db)
    oldest = hints.filter(word=OuterRef("pk"), status="initial").order_by("created_at", "pk").values("text")[:1]
    apps.get_model("categories", "Word").objects.using(db).update(hint=Coalesce(Subquery(oldest), Value("")))


class Migration(migrations.Migration):
    """On its own: Postgres will not alter a table with checks pending from the same transaction."""

    dependencies = [("categories", "0006_hint")]

    operations = [migrations.RunPython(word_hints_to_table, table_to_word_hints)]
