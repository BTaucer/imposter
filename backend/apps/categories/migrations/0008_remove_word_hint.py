from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("categories", "0007_copy_word_hints")]

    operations = [migrations.RemoveField(model_name="word", name="hint")]
