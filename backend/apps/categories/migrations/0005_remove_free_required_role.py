from django.db import migrations, models
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps


def free_to_basic(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    categories = apps.get_model("categories", "Category").objects.using(schema_editor.connection.alias)
    # A free category had no limit for anyone, and a limit left on it must not start to count.
    categories.filter(required_role="free").update(required_role="basic", daily_limit=None)


class Migration(migrations.Migration):
    """Nobody plays without signing in, so `free` would mean the same as `basic`."""

    dependencies = [("categories", "0004_category_required_role_data")]

    operations = [
        # Going back leaves the categories as they are: basic is valid there too.
        migrations.RunPython(free_to_basic, migrations.RunPython.noop),
        migrations.RemoveConstraint(model_name="category", name="category_required_role_valid"),
        migrations.AlterField(
            model_name="category",
            name="required_role",
            field=models.CharField(
                choices=[("basic", "Basic"), ("premium", "Premium"), ("admin", "Admin")],
                default="basic",
                help_text="The lowest role that may play the category; Basic means any signed-in user.",
                max_length=10,
            ),
        ),
        migrations.AddConstraint(
            model_name="category",
            constraint=models.CheckConstraint(
                condition=models.Q(("required_role__in", ["basic", "premium", "admin"])),
                name="category_required_role_valid",
            ),
        ),
    ]
