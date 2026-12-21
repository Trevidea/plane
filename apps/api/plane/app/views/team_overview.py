"""Staff dashboard for one program. Keep media, feedback and private threads out of the snapshot."""

from django.db.models import F, Q
from django.db.models.functions import Coalesce, TruncTime
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.permissions import ROLE, allow_permission
from plane.app.serializers.roster import RosterPlayerSerializer
from plane.app.views.base import BaseAPIView
from plane.db.models import CardStageHistory, Issue, Project, RosterPlayer, State
from plane.utils.coaching_card import COACHING_CARD_CATEGORY
from plane.utils.player_registration import can_manage_registration
from plane.utils.roster_membership import roster_with_account_status


class OverviewPlayerSerializer(RosterPlayerSerializer):
    requested_at = serializers.SerializerMethodField()
    approved_at = serializers.SerializerMethodField()

    class Meta(RosterPlayerSerializer.Meta):
        fields = (
            "id",
            "player_name",
            "jersey_number",
            "class_year",
            "position",
            "status",
            "user",
            "created_at",
            "registration_name",
            "registration_email",
            "requested_at",
            "approved_at",
            "invitation_delivery",
        )

    def get_requested_at(self, player):
        registration = getattr(player, "registration_request", None)
        if registration and player._registration_pending:
            return registration.created_at
        if self.get_registration_status(player) == "pending" or player.status == "pending":
            return player.created_at
        return None

    def get_approved_at(self, player):
        registration = getattr(player, "registration_request", None)
        return registration.approved_at if registration and not registration.deleted_at else None


def overview_cards(issues):
    # Project individual JSON keys in SQL. A single card can contain hundreds of full clip snapshots.
    rows = issues.values(
        "id",
        "name",
        "sequence_id",
        "state_id",
        "created_at",
        "target_date",
        "created_by_id",
        "roster_player_id",
        role=F("state__lifecycle_role"),
        coach=F("created_by__display_name"),
        recipients=F("coaching_card_data__recipient_ids"),
        assigned=F("coaching_card_data__review__assigned_at"),
        viewed=F("coaching_card_data__review__viewed_by"),
        clips=F("coaching_card_data__summary__clip_count"),
        primary_id=F("coaching_card_data__primary_clip__clip_id"),
    ).order_by("-created_at", "id")
    for row in rows:
        recipients = row["recipients"]
        if recipients is None:
            recipients = [str(row["roster_player_id"])] if row["roster_player_id"] else []
        # A coach may select recipients while a card is still in the initial stage.
        assigned = row["assigned"]
        if not assigned and row["role"] != "identified":
            assigned = row["created_at"]
        viewed = row["viewed"] or {}
        yield {
            "id": row["id"],
            "name": row["name"],
            "sequence_id": row["sequence_id"],
            "state_id": row["state_id"],
            "created_at": row["created_at"],
            "target_date": row["target_date"],
            "coach_id": row["created_by_id"],
            "coach": row["coach"] or "Unknown coach",
            "assigned_at": assigned if recipients else None,
            "recipient_ids": recipients,
            "viewed_by": {key: viewed[key] for key in recipients if key in viewed},
            "clip_count": row["clips"] if row["clips"] is not None else int(bool(row["primary_id"])),
        }


def scheduled_events(project):
    events = (
        Issue.issue_objects.including_archived_projects(include_archived_issues=True)
        .filter(project=project, workspace=project.workspace, work_item_type=Issue.WorkItemType.SCHEDULED_EVENT)
        .exclude(type__is_epic=True)
        .annotate(event_date=Coalesce("start_date", "target_date"), local_start=TruncTime("start_time"))
        .filter(event_date__isnull=False)
        .order_by("event_date", F("local_start").asc(nulls_first=True), "id")
        .values(
            "id",
            "name",
            "category",
            "event_date",
            "start_time",
            "local_start",
            "archived_at",
            state_group=F("state__group"),
        )
    )
    now = timezone.localtime()
    today = now.date()
    upcoming, past = [], []
    for event in events.iterator():
        starts_on = event["event_date"]
        starts_at = event.pop("local_start")
        if starts_on < today or (starts_on == today and starts_at is not None and starts_at < now.time()):
            past.append(event)
        else:
            upcoming.append(event)
    past.reverse()
    return upcoming, past


class TeamOverviewEndpoint(BaseAPIView):
    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    def get(self, request, slug, project_id):
        project = get_object_or_404(
            Project.objects.select_related("workspace", "team_season"), pk=project_id, workspace__slug=slug
        )
        if not can_manage_registration(request.user, project):
            raise PermissionDenied("Program and workspace staff access is required.")

        players = roster_with_account_status(
            RosterPlayer.objects.filter(
                project=project, workspace=project.workspace, status__in=["active", "injured", "pending"]
            )
        )
        issues = Issue.issue_objects.filter(project=project, workspace=project.workspace)
        cards = issues.filter(category=COACHING_CARD_CATEGORY)
        stages = State.objects.filter(project=project, is_triage=False).filter(
            ~Q(group="cancelled") | Q(lifecycle_role="closed") | Q(pk__in=cards.values("state_id"))
        )
        changes = (
            CardStageHistory.objects.filter(issue__in=cards)
            .order_by("-changed_at", "-id")
            .values("issue_id", "to_stage_name", "changed_at", actor=F("changed_by__display_name"))[:100]
        )
        season = getattr(project, "team_season", None)
        upcoming, past = scheduled_events(project)
        return Response(
            {
                "name": project.name,
                "identifier": project.identifier,
                "season_start": season.starts_on if season else None,
                "season_end": season.ends_on if season else None,
                "players": OverviewPlayerSerializer(
                    players, many=True, context={"project": project, "can_view_registration_claim": True}
                ).data,
                "stages": list(stages.values("id", "name", "color", "group", "lifecycle_role")),
                "cards": list(overview_cards(cards)),
                "changes": list(changes),
                "upcoming_events": upcoming,
                "past_events": past,
            },
            headers={"Cache-Control": "private, no-store"},
        )
