from django.db import migrations, models


def classify_items(apps, schema_editor):
    issues = apps.get_model("db", "Issue")._base_manager.using(schema_editor.connection.alias)
    issues.filter(models.Q(category="Coaching Card") | models.Q(coaching_card_data__isnull=False)).update(
        work_item_type="coaching_card"
    )
    dates = models.Q(start_date__isnull=False) | models.Q(target_date__isnull=False)
    issues.filter(is_task=False, work_item_type="task").filter(
        models.Q(sg_event_id__isnull=False) | (dates & models.Q(start_time__isnull=False))
    ).update(work_item_type="scheduled_event")


def restore_tasks(apps, schema_editor):
    issues = apps.get_model("db", "Issue")._base_manager.using(schema_editor.connection.alias)
    issues.filter(work_item_type="task").update(is_task=True)


class Migration(migrations.Migration):
    dependencies = [("db", "0155_issue_is_task")]
    operations = [
        migrations.AddField(
            model_name="issue",
            name="work_item_type",
            field=models.CharField(
                max_length=30,
                choices=[("task", "Task"), ("scheduled_event", "Scheduled event"), ("coaching_card", "Coaching card")],
                default="task",
                editable=False,
            ),
        ),
        migrations.RunPython(classify_items, restore_tasks),
        migrations.RemoveField(model_name="issue", name="is_task"),
    ]
