from django.db import migrations, models
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps


def required_role_from_tier(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    categories = apps.get_model("categories", "Category").objects.using(schema_editor.connection.alias)
    for tier, role in [("free", "free"), ("limited", "basic"), ("premium", "premium")]:
        categories.filter(tier=tier).update(required_role=role)
    categories.exclude(tier="limited").update(daily_limit=None)


def tier_from_required_role(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    categories = apps.get_model("categories", "Category").objects.using(schema_editor.connection.alias)
    # The old levels had nothing for admins only: locked is the closest.
    for role, tier in [("free", "free"), ("basic", "limited"), ("premium", "premium"), ("admin", "premium")]:
        categories.filter(required_role=role).update(tier=tier)
    categories.filter(daily_limit=None).update(daily_limit=3)


class Migration(migrations.Migration):
    """Moves each category's tier into `required_role`, then drops the tier."""

    dependencies = [("categories", "0003_category_required_role")]

    operations = [
        migrations.RunPython(required_role_from_tier, tier_from_required_role),
        migrations.RemoveConstraint(model_name="category", name="category_tier_valid"),
        migrations.RemoveField(model_name="category", name="tier"),
    ]
