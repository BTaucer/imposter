import django.db.models.deletion
import django.db.models.functions.text
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):
    """The hint table. The old column gets a default, so that removing it can be undone."""

    dependencies = [("categories", "0005_remove_free_required_role")]

    operations = [
        migrations.CreateModel(
            name="Hint",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("text", models.CharField(max_length=60)),
                (
                    "status",
                    models.CharField(
                        choices=[("initial", "Initial"), ("suggested", "Suggested")],
                        default="initial",
                        help_text="Only initial hints are used in the game. A suggested one waits until an "
                        "admin changes its status to initial.",
                        max_length=10,
                    ),
                ),
                (
                    "word",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="hints",
                        to="categories.word",
                    ),
                ),
            ],
            options={
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("status__in", ["initial", "suggested"])), name="hint_status_valid"
                    ),
                    models.UniqueConstraint(
                        models.F("word"),
                        django.db.models.functions.text.Lower("text"),
                        name="hint_unique_in_word",
                        violation_error_message="This word already has this hint.",
                    ),
                ],
            },
        ),
        migrations.AlterField(
            model_name="word",
            name="hint",
            field=models.CharField(default="", help_text="Shown to imposters when hints are on.", max_length=60),
        ),
    ]
