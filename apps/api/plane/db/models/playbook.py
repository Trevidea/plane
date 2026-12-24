from django.conf import settings
from django.db import models

from .project import ProjectBaseModel


class PlaybookDraft(ProjectBaseModel):
    """Form data stays outside Pages until the author explicitly creates a play."""

    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="playbook_drafts")
    content = models.JSONField(default=dict, blank=True)
    revision = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "playbook_drafts"
        ordering = ("-updated_at", "-id")
        indexes = [models.Index(fields=["project", "author", "-updated_at"], name="playbook_draft_author_idx")]


class PlaybookDiagram(models.Model):
    draft = models.ForeignKey(PlaybookDraft, on_delete=models.CASCADE, related_name="diagrams")
    slot = models.CharField(max_length=36, default="main")
    image = models.BinaryField()

    class Meta:
        db_table = "playbook_diagrams"
        constraints = [models.UniqueConstraint(fields=["draft", "slot"], name="playbook_diagram_draft_slot_unique")]


class PlaybookEntry(ProjectBaseModel):
    page = models.OneToOneField("db.Page", on_delete=models.CASCADE, related_name="playbook_entry")
    source_draft = models.OneToOneField(PlaybookDraft, on_delete=models.RESTRICT, related_name="entry")
    unit = models.CharField(max_length=80)
    category = models.CharField(max_length=80, blank=True)
    labels = models.JSONField(default=list, blank=True)
    revision = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "playbook_entries"
        ordering = ("-updated_at", "-id")


class PlaybookPublication(ProjectBaseModel):
    request_id = models.UUIDField()
    request_fingerprint = models.CharField(max_length=64)
    source_page_id = models.UUIDField()
    source_revision = models.PositiveIntegerField()
    name = models.CharField(max_length=255)
    unit = models.CharField(max_length=80)
    category = models.CharField(max_length=80, blank=True)
    labels = models.JSONField(default=list, blank=True)
    rendered_html = models.TextField()

    class Meta:
        db_table = "playbook_publications"
        constraints = [
            models.UniqueConstraint(fields=["project", "request_id"], name="playbook_publish_request_unique")
        ]


class PlaybookAssignmentDraft(ProjectBaseModel):
    play = models.ForeignKey(PlaybookEntry, on_delete=models.CASCADE, related_name="assignment_drafts")
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="play_assignment_drafts"
    )
    revision = models.PositiveIntegerField(default=1)
    content = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = "playbook_assignment_drafts"
        constraints = [
            models.UniqueConstraint(
                fields=["play", "author"],
                condition=models.Q(deleted_at__isnull=True),
                name="playbook_open_assignment_unique",
            )
        ]


class PlaybookPublishedImage(models.Model):
    publication = models.ForeignKey(PlaybookPublication, on_delete=models.CASCADE, related_name="images")
    index = models.PositiveSmallIntegerField()
    image = models.BinaryField()

    class Meta:
        db_table = "playbook_published_images"
        constraints = [models.UniqueConstraint(fields=["publication", "index"], name="playbook_publish_image_unique")]


class PlaybookFilmApproval(ProjectBaseModel):
    package_id = models.CharField(max_length=200)
    artifact_id = models.CharField(max_length=255)
    asset_version = models.CharField(max_length=64)
    title = models.CharField(max_length=255)
    approval_reference = models.CharField(max_length=240)
    revoked_at = models.DateTimeField(null=True)
    revoked_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)

    class Meta:
        db_table = "playbook_film_approvals"
        ordering = ("title", "id")
        constraints = [
            models.UniqueConstraint(
                fields=["project", "package_id", "artifact_id"],
                condition=models.Q(revoked_at__isnull=True, deleted_at__isnull=True),
                name="playbook_active_film_approval_unique",
            )
        ]


class PlaybookPublishedFilm(models.Model):
    publication = models.ForeignKey(PlaybookPublication, on_delete=models.CASCADE, related_name="film")
    approval = models.ForeignKey(PlaybookFilmApproval, on_delete=models.RESTRICT)
    index = models.PositiveSmallIntegerField()

    class Meta:
        db_table = "playbook_published_film"
        ordering = ("index",)
        constraints = [models.UniqueConstraint(fields=["publication", "index"], name="playbook_publish_film_unique")]


class PlaybookPublishedCard(models.Model):
    publication = models.ForeignKey(PlaybookPublication, on_delete=models.CASCADE, related_name="cards")
    issue = models.OneToOneField("db.Issue", on_delete=models.CASCADE, related_name="published_play")
    recipient = models.ForeignKey("db.RosterPlayer", on_delete=models.SET_NULL, null=True)
    recipient_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    verified_at = models.DateTimeField(null=True, db_index=True)
    competition_film = models.JSONField(null=True)
    auto_archived_at = models.DateTimeField(null=True)

    class Meta:
        db_table = "playbook_published_cards"
        constraints = [
            models.UniqueConstraint(fields=["publication", "recipient"], name="playbook_publish_recipient_unique")
        ]
