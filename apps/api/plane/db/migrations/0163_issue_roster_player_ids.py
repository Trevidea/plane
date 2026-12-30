from django.contrib.postgres.fields import ArrayField
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("db", "0162_playbook_competition_film")]

    operations = [
        migrations.AddField(
            model_name="issue",
            name="roster_player_ids",
            field=ArrayField(models.UUIDField(), blank=True, default=list, editable=False),
        ),
        migrations.RunSQL(
            "UPDATE issues SET roster_player_ids = ARRAY[roster_player_id] "
            "WHERE work_item_type = 'task' AND roster_player_id IS NOT NULL",
            reverse_sql=migrations.RunSQL.noop,
        ),
    ]
