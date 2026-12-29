from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("users", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="user",
            name="role",
            field=models.CharField(
                choices=[("basic", "Basic"), ("premium", "Premium"), ("admin", "Admin")],
                default="basic",
                max_length=10,
            ),
        ),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.CheckConstraint(
                condition=models.Q(("role__in", ["basic", "premium", "admin"])), name="user_role_valid"
            ),
        ),
    ]
