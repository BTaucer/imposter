from django.db import migrations


class Migration(migrations.Migration):
    """imposter_count and hints_on are in `settings` now (0004)."""

    dependencies = [("rooms", "0004_room_settings_data")]

    operations = [
        migrations.RemoveConstraint(model_name="room", name="room_imposter_count_valid"),
        migrations.RemoveField(model_name="room", name="hints_on"),
        migrations.RemoveField(model_name="room", name="imposter_count"),
    ]
