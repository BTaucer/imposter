from django.db import migrations, models


class Migration(migrations.Migration):
    """The room's `settings`, filled by 0004; imposter_count and hints_on go in 0005."""

    dependencies = [
        ("rooms", "0002_shared_cache_table"),
        ("games", "0005_remove_game_hints_on_imposter_count"),
    ]

    operations = [
        migrations.AddField(
            model_name="room", name="settings", field=models.JSONField(default=dict), preserve_default=False
        ),
    ]
