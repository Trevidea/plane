import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("db", "0151_merge_team_join_credentials")]

    operations = [
        migrations.CreateModel(
            name="ReturningPlayerInvitationDelivery",
            fields=[
                (
                    "roster_player",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        primary_key=True,
                        related_name="returning_invitation_delivery",
                        serialize=False,
                        to="db.rosterplayer",
                    ),
                ),
                ("account_id", models.UUIDField()),
                ("email", models.EmailField(max_length=254)),
                ("attempt_id", models.UUIDField()),
                (
                    "state",
                    models.CharField(
                        choices=[
                            ("queued", "Queued"),
                            ("sending", "Sending"),
                            ("accepted", "Accepted"),
                            ("failed", "Failed"),
                            ("unconfirmed", "Unconfirmed"),
                        ],
                        max_length=16,
                    ),
                ),
                ("changed_at", models.DateTimeField()),
            ],
            options={"db_table": "returning_player_invitation_deliveries"},
        ),
    ]
