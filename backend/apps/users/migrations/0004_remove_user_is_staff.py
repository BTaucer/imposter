from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("users", "0003_user_role_from_is_staff")]

    operations = [migrations.RemoveField(model_name="user", name="is_staff")]
