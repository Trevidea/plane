from django.db import migrations, models


def convert_unit_groups(apps, schema_editor):
    roster_group = apps.get_model("db", "RosterGroup")
    roster_group._base_manager.using(schema_editor.connection.alias).filter(kind="unit").update(kind="custom")


class Migration(migrations.Migration):
    dependencies = [("db", "0153_roster_group")]

    operations = [
        migrations.RunPython(convert_unit_groups, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="rostergroup",
            name="kind",
            field=models.CharField(
                max_length=10,
                choices=[("package", "Package"), ("travel", "Travel"), ("custom", "Custom")],
                default="custom",
            ),
        ),
    ]
