from django.db import migrations, models


class Migration(migrations.Migration):
    """hints_on and imposter_count are in `settings` now (0004)."""

    dependencies = [("games", "0004_game_settings_data")]

    operations = [
        migrations.RemoveConstraint(model_name="game", name="game_imposter_count_valid"),
        # Defaults only so that going back can add the columns again to a full table.
        migrations.AlterField(model_name="game", name="hints_on", field=models.BooleanField(default=True)),
        migrations.AlterField(
            model_name="game", name="imposter_count", field=models.PositiveSmallIntegerField(default=1)
        ),
        migrations.RemoveField(model_name="game", name="hints_on"),
        migrations.RemoveField(model_name="game", name="imposter_count"),
        migrations.AddConstraint(
            model_name="game",
            constraint=models.CheckConstraint(
                condition=models.Q(("game__in", ["imposter", "guess", "trio"])), name="game_game_valid"
            ),
        ),
        migrations.AddConstraint(
            model_name="game",
            constraint=models.CheckConstraint(
                condition=models.Q(("game", "imposter"), ("mode", "single_phone"), _connector="OR"),
                name="game_only_imposter_online",
            ),
        ),
    ]
