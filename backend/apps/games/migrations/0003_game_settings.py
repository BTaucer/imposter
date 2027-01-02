from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    """One table for every game: `game` and `settings`; owner is host. Filled by 0004, old columns go in 0005."""

    dependencies = [
        ("games", "0002_remove_vote_suspect"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RenameField(model_name="game", old_name="owner", new_name="host"),
        migrations.AddField(
            model_name="game",
            name="game",
            field=models.CharField(
                choices=[("imposter", "Uljez"), ("guess", "Pogađaj"), ("trio", "Sveta Trojka")],
                default="imposter",
                max_length=10,
            ),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="game", name="settings", field=models.JSONField(default=dict), preserve_default=False
        ),
    ]
