from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations.state import StateApps


def role_from_is_staff(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    users = apps.get_model("users", "User").objects.using(schema_editor.connection.alias)
    users.filter(is_staff=True).update(role="admin")


def is_staff_from_role(apps: StateApps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    users = apps.get_model("users", "User").objects.using(schema_editor.connection.alias)
    users.filter(role="admin").update(is_staff=True)


class Migration(migrations.Migration):
    dependencies = [("users", "0002_user_role")]

    operations = [migrations.RunPython(role_from_is_staff, is_staff_from_role)]
