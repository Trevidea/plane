# Django imports
from django.db import models
from django.conf import settings
from django.db.models import Q, Case, When, Value, IntegerField
from django.db.models.functions import Cast

# Module imports
from .project import ProjectBaseModel
from .workspace import RosterInvitationDelivery


class RosterPlayerStatus(models.TextChoices):
    ACTIVE = "active", "Active"
    INJURED = "injured", "Injured"
    INACTIVE = "inactive", "Inactive"
    PENDING = "pending", "Pending"
    REMOVED = "removed", "Removed"


class RosterPlayer(ProjectBaseModel):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    email = models.EmailField(max_length=254, blank=True, default="")
    player_name = models.CharField(max_length=255)
    jersey_number = models.CharField(max_length=20, null=True, blank=True)
    position = models.CharField(max_length=50, null=True, blank=True)
    height = models.CharField(max_length=50, null=True, blank=True)
    weight = models.CharField(max_length=50, null=True, blank=True)
    class_year = models.CharField(max_length=50, null=True, blank=True)
    status = models.CharField(max_length=20, choices=RosterPlayerStatus.choices, default=RosterPlayerStatus.ACTIVE)
    notes = models.TextField(null=True, blank=True)
    first_tagged_at = models.DateTimeField(null=True, blank=True)
    account_link_held = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.CheckConstraint(
                check=Q(account_link_held=False) | Q(user__isnull=True, email=""),
                name="roster_held_link_requires_empty_account",
            ),
            models.UniqueConstraint(
                fields=["project", "email"],
                condition=Q(deleted_at__isnull=True) & ~Q(email=""),
                name="roster_player_unique_program_email",
            ),
            models.UniqueConstraint(
                fields=["project", "user"],
                condition=Q(deleted_at__isnull=True) & Q(user__isnull=False),
                name="roster_player_unique_project_user_when_active",
            ),
            models.UniqueConstraint(
                fields=["project", "jersey_number"],
                condition=Q(deleted_at__isnull=True, status__in=["active", "injured", "pending"])
                & Q(jersey_number__isnull=False)
                & ~Q(jersey_number=""),
                name="roster_player_unique_project_jersey_when_active",
            ),
        ]
        verbose_name = "Roster Player"
        verbose_name_plural = "Roster Players"
        db_table = "roster_players"
        ordering = ("player_name",)

    def __str__(self):
        return f"{self.player_name} <{self.project_id}>"

    @classmethod
    def jersey_number_ordering(cls):
        return Case(
            When(jersey_number__regex=r"^\d+$", then=Cast("jersey_number", IntegerField())),
            default=Value(2147483647),
            output_field=IntegerField(),
        )


class RosterGroup(ProjectBaseModel):
    class Kind(models.TextChoices):
        PACKAGE = "package", "Package"
        TRAVEL = "travel", "Travel"
        CUSTOM = "custom", "Custom"

    name = models.CharField(max_length=120)
    description = models.CharField(max_length=1000, blank=True, default="")
    color = models.CharField(max_length=7, default="#3d9ae0")
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.CUSTOM)
    manager = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    players = models.ManyToManyField(RosterPlayer, related_name="roster_groups", blank=True)

    class Meta:
        db_table = "roster_groups"
        ordering = ("created_at", "id")


class ReturningPlayerInvitationDelivery(models.Model):
    roster_player = models.OneToOneField(
        RosterPlayer, on_delete=models.CASCADE, primary_key=True, related_name="returning_invitation_delivery"
    )
    account_id = models.UUIDField()
    email = models.EmailField()
    attempt_id = models.UUIDField()
    state = models.CharField(max_length=16, choices=RosterInvitationDelivery.State.choices)
    changed_at = models.DateTimeField()

    class Meta:
        db_table = "returning_player_invitation_deliveries"


class RosterEvent(ProjectBaseModel):
    roster_player = models.ForeignKey(
        "db.RosterPlayer", on_delete=models.SET_NULL, null=True, related_name="lifecycle_events"
    )
    roster_identity = models.UUIDField(db_index=True)
    player_name = models.CharField(max_length=255)
    jersey_number = models.CharField(max_length=20, null=True, blank=True)
    action = models.CharField(max_length=32)
    previous_account_id = models.UUIDField(null=True)
    replacement_account_id = models.UUIDField(null=True)
    previous_status = models.CharField(max_length=20, blank=True)
    status = models.CharField(max_length=20)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="roster_actions"
    )

    class Meta:
        db_table = "roster_events"
        ordering = ("-created_at", "-id")
