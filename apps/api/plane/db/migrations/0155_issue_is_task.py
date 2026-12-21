from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("db", "0154_remove_roster_group_unit_kind")]

    operations = [
        migrations.AddField(
            model_name="issue",
            name="is_task",
            field=models.BooleanField(default=False, editable=False),
        ),
    ]
