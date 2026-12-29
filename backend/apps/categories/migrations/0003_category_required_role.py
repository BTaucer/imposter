from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("categories", "0002_seed_categories")]

    operations = [
        migrations.AddField(
            model_name="category",
            name="required_role",
            field=models.CharField(
                choices=[("free", "Free"), ("basic", "Basic"), ("premium", "Premium"), ("admin", "Admin")],
                default="basic",
                help_text="The lowest role that may play the category; Free means everyone, guests included.",
                max_length=10,
            ),
        ),
        migrations.AlterField(
            model_name="category",
            name="daily_limit",
            field=models.PositiveSmallIntegerField(
                blank=True,
                default=None,
                help_text="Words a day for each basic user when the required role is Basic; empty means no limit.",
                null=True,
            ),
        ),
        migrations.AddConstraint(
            model_name="category",
            constraint=models.CheckConstraint(
                condition=models.Q(("required_role__in", ["free", "basic", "premium", "admin"])),
                name="category_required_role_valid",
            ),
        ),
    ]
