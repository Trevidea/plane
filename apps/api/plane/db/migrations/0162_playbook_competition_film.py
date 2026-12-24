from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("db", "0161_merge_playbook_work_item_type")]

    operations = [
        migrations.AddField(
            model_name="playbookpublishedcard",
            name="competition_film",
            field=models.JSONField(null=True),
        ),
    ]
