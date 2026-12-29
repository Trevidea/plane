import json
from hashlib import sha256

from django.core.serializers.json import DjangoJSONEncoder
from django.db import connection, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.views.issue.coaching_card import (
    CoachingCardGroupAssignmentSerializer,
    _player_snapshot,
    _resolve_card_groups,
)
from plane.app.views.playbook import DraftSerializer, PlaybookAPIView, Revision, revision_conflict
from plane.app.views.playbook_pages import plays
from plane.db.models import (
    PlaybookAssignmentDraft,
    PlaybookFilmApproval,
    PlaybookPublication,
    Project,
    ProjectMember,
    RosterGroup,
    RosterPlayer,
    State,
    WorkspaceMember,
)
from plane.utils.coaching_card_lifecycle import ensure_project_card_states, get_project_card_stage_config
from plane.utils.coaching_card_stages import assigned_stage_id
from plane.utils.playbook import can_author_playbook_drafts
from plane.utils.playbook_film import resolve_approved_films
from plane.utils.playbook_publication import write_play_publication
from plane.utils.roster_membership import eligible_roster_group_players
from plane.utils.uuid import convert_uuid_to_integer


class PlayRecipientSelection(Revision):
    player_ids = serializers.ListField(child=serializers.UUIDField(), max_length=50, default=list)
    recipient_groups = CoachingCardGroupAssignmentSerializer(many=True, max_length=50, default=list)

    def validate(self, attrs):
        ids, groups = attrs["player_ids"], attrs["recipient_groups"]
        if bool(ids) == bool(groups):
            raise serializers.ValidationError("Select players or groups.")
        if len(set(ids)) != len(ids):
            raise serializers.ValidationError({"player_ids": "Select each recipient only once."})
        return attrs


class PlayPublishRequest(PlayRecipientSelection):
    request_id = serializers.UUIDField()
    preview_player_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=False, max_length=50)
    recipient_version = serializers.RegexField(r"^[0-9a-f]{64}\Z")
    title = serializers.CharField(max_length=255)
    note = serializers.CharField(max_length=5000, allow_blank=True, default="")
    due_date = serializers.DateField(required=False, allow_null=True)
    assignment_draft_revision = serializers.IntegerField(min_value=0, max_value=2**31 - 1, required=False)
    assignment_draft_id = serializers.UUIDField(required=False, allow_null=True)
    film_approval_ids = serializers.ListField(child=serializers.UUIDField(), max_length=8, required=False)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if bool(attrs.get("assignment_draft_revision")) != bool(attrs.get("assignment_draft_id")):
            raise serializers.ValidationError("A saved assignment draft requires its ID and revision.")
        film = attrs.get("film_approval_ids", [])
        if len(set(film)) != len(film):
            raise serializers.ValidationError("Select each film clip only once.")
        return attrs

    def validate_preview_player_ids(self, ids):
        if len(set(ids)) != len(ids):
            raise serializers.ValidationError("Each preview recipient must appear once.")
        return sorted(ids)


class AssignmentDraftRevision(DraftSerializer):
    expected_revision = serializers.IntegerField(min_value=0, max_value=2**31 - 1)
    expected_draft_id = serializers.UUIDField(allow_null=True, default=None)

    def validate(self, attrs):
        if bool(attrs["expected_revision"]) != bool(attrs["expected_draft_id"]):
            raise serializers.ValidationError("A saved assignment draft requires its ID and revision.")
        return attrs


class AssignmentDraftContent(DraftSerializer):
    player_ids = serializers.ListField(child=serializers.UUIDField(), max_length=50, default=list)
    recipient_groups = CoachingCardGroupAssignmentSerializer(many=True, max_length=50, default=list)
    title = serializers.CharField(max_length=255, allow_blank=True)
    note = serializers.CharField(max_length=5000, allow_blank=True, default="")
    due_date = serializers.DateField(allow_null=True, default=None)
    film_approval_ids = serializers.ListField(child=serializers.UUIDField(), max_length=8, default=list)

    def validate(self, attrs):
        if attrs["player_ids"] and attrs["recipient_groups"]:
            raise serializers.ValidationError("Choose players or groups.")
        if len(set(attrs["player_ids"])) != len(attrs["player_ids"]):
            raise serializers.ValidationError("Select each recipient only once.")
        if len(set(attrs["film_approval_ids"])) != len(attrs["film_approval_ids"]):
            raise serializers.ValidationError("Select each film clip only once.")
        return attrs


class SaveAssignmentDraft(AssignmentDraftRevision):
    content = AssignmentDraftContent()


def assignment_draft(entry, user):
    return PlaybookAssignmentDraft.objects.filter(project_id=entry.project_id, play=entry, author=user).first()


def draft_response(draft):
    return Response(
        {
            "id": draft.pk if draft else None,
            "revision": draft.revision if draft else 0,
            "content": draft.content if draft else None,
        }
    )


def matches_assignment_draft(draft, expected_id, expected_revision):
    return (draft.pk, draft.revision) == (expected_id, expected_revision) if draft else expected_revision == 0


def validate_play_due_date(due_date):
    if due_date is not None and due_date < timezone.localdate():
        raise serializers.ValidationError({"due_date": "Due date must be today or later."})


class PlaybookAssignmentDraftEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id, page_id):
        entry = get_object_or_404(plays(self.project), page_id=page_id)
        return draft_response(assignment_draft(entry, request.user))

    def lock_entry(self, page_id):
        project = Project.objects.select_for_update().get(pk=self.project.pk)
        if not can_author_playbook_drafts(self.request.user, project):
            raise PermissionDenied(
                "Assignment drafts require active Admin or Member roles in this workspace and program."
            )
        return get_object_or_404(plays(project).select_for_update(of=("self",)), page_id=page_id)

    @transaction.atomic
    def put(self, request, slug, project_id, page_id):
        form = SaveAssignmentDraft(data=request.data)
        form.is_valid(raise_exception=True)
        entry = self.lock_entry(page_id)
        saved = assignment_draft(entry, request.user)
        values = form.validated_data
        if not matches_assignment_draft(saved, values["expected_draft_id"], values["expected_revision"]):
            return revision_conflict()
        selections = values["content"]
        validate_play_due_date(selections["due_date"])
        group_ids = {group["roster_group_id"] for group in selections["recipient_groups"] if "roster_group_id" in group}
        if RosterPlayer.objects.filter(project_id=project_id, pk__in=selections["player_ids"]).count() != len(
            selections["player_ids"]
        ):
            raise serializers.ValidationError({"player_ids": "Choose players from this program."})
        if RosterGroup.objects.filter(project_id=project_id, pk__in=group_ids).count() != len(group_ids):
            raise serializers.ValidationError({"recipient_groups": "Choose groups from this program."})
        if PlaybookFilmApproval.objects.filter(
            project_id=project_id, pk__in=selections["film_approval_ids"]
        ).count() != len(selections["film_approval_ids"]):
            raise serializers.ValidationError({"film_approval_ids": "Choose film from this Program."})
        content = json.loads(json.dumps(selections, cls=DjangoJSONEncoder))
        if saved:
            saved.content = content
            saved.revision += 1
            saved.save(update_fields=["content", "revision", "updated_at"])
        else:
            saved = PlaybookAssignmentDraft.objects.create(
                project=entry.project, play=entry, author=request.user, content=content
            )
        return draft_response(saved)

    @transaction.atomic
    def delete(self, request, slug, project_id, page_id):
        form = AssignmentDraftRevision(data=request.data)
        form.is_valid(raise_exception=True)
        entry = self.lock_entry(page_id)
        saved = assignment_draft(entry, request.user)
        values = form.validated_data
        if not matches_assignment_draft(saved, values["expected_draft_id"], values["expected_revision"]):
            return revision_conflict()
        if saved:
            PlaybookAssignmentDraft.objects.filter(pk=saved.pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def resolve_play_recipients(project, values, *, lock=False):
    project_staff = ProjectMember.objects.filter(project=project, is_active=True).values("member_id")
    workspace_members = WorkspaceMember.objects.filter(workspace_id=project.workspace_id, is_active=True).values(
        "member_id"
    )
    eligible = (
        eligible_roster_group_players(project.pk)
        .filter(user__is_active=True, user__is_bot=False, user_id__in=project_staff)
        .filter(user_id__in=workspace_members)
    )
    if lock:
        eligible = eligible.select_for_update(of=("self",))
    if values["recipient_groups"]:
        members, _, _, _ = _resolve_card_groups(project.pk, values)
        selected = [member.pk for member in members]
    else:
        selected = values["player_ids"]
    players = list(eligible.filter(pk__in=selected).order_by("player_name", "pk"))
    if not values["recipient_groups"] and len(players) != len(selected):
        raise serializers.ValidationError({"player_ids": "One or more players are no longer eligible in this program."})
    if not players or len(players) > 50:
        raise serializers.ValidationError("Choose between 1 and 50 eligible players.")
    return players


def recipient_version(players):
    identities = sorted((str(player.pk), str(player.user_id)) for player in players)
    return sha256(json.dumps(identities, separators=(",", ":")).encode()).hexdigest()


class PlaybookRecipientPreviewEndpoint(PlaybookAPIView):
    def post(self, request, slug, project_id, page_id):
        entry = get_object_or_404(plays(self.project), page_id=page_id)
        form = PlayRecipientSelection(data=request.data)
        form.is_valid(raise_exception=True)
        if entry.revision != form.validated_data["expected_revision"]:
            return revision_conflict()
        players = resolve_play_recipients(self.project, form.validated_data)
        return Response(
            {
                "recipients": [_player_snapshot(player) for player in players],
                "card_count": len(players),
                "recipient_version": recipient_version(players),
            }
        )


class PlaybookPublishEndpoint(PlaybookAPIView):
    @transaction.atomic
    def post(self, request, slug, project_id, page_id):
        form = PlayPublishRequest(data=request.data)
        form.is_valid(raise_exception=True)
        values = form.validated_data
        project = Project.objects.select_for_update().get(pk=self.project.pk)
        if not can_author_playbook_drafts(request.user, project):
            raise PermissionDenied(
                "Publishing plays requires active Admin or Member roles in this workspace and program."
            )
        fingerprint = sha256(
            json.dumps([page_id, values], cls=DjangoJSONEncoder, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()
        existing = PlaybookPublication.objects.filter(project=project, request_id=values["request_id"]).first()
        if existing:
            if existing.created_by_id != request.user.pk or existing.request_fingerprint != fingerprint:
                return Response({"detail": "This request ID has already been used."}, status=status.HTTP_409_CONFLICT)
            return Response(
                {
                    "publication_id": existing.pk,
                    "card_ids": list(
                        existing.cards.filter(issue__deleted_at__isnull=True).values_list("issue_id", flat=True)
                    ),
                    "created_count": 0,
                    "idempotent_replay": True,
                }
            )

        entry = get_object_or_404(plays(project).select_for_update(of=("self",)), page_id=page_id)
        if entry.revision != values["expected_revision"]:
            return revision_conflict()
        draft = None
        if "assignment_draft_revision" in values:
            draft = assignment_draft(entry, request.user)
            if not matches_assignment_draft(
                draft, values.get("assignment_draft_id"), values["assignment_draft_revision"]
            ):
                return revision_conflict()
        # Check new publications only; a retry may arrive after the original deadline.
        validate_play_due_date(values.get("due_date"))
        players = resolve_play_recipients(project, values, lock=True)
        if (
            sorted(player.pk for player in players) != values["preview_player_ids"]
            or recipient_version(players) != values["recipient_version"]
        ):
            return Response(
                {"detail": "Eligible recipients changed. Preview the selection again before publishing."},
                status=status.HTTP_409_CONFLICT,
            )
        ensure_project_card_states(project, request.user)
        assigned = assigned_stage_id(get_project_card_stage_config(project))
        if not assigned:
            raise serializers.ValidationError({"stages": "Configure the program's assigned coaching stage first."})
        state = State.objects.get(project=project, pk=assigned)
        film = resolve_approved_films(project, values.get("film_approval_ids", []))
        # Issue.save locks while assigning each sequence number. Keep the same
        # advisory lock through this whole batch so other inserts see it committed.
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [convert_uuid_to_integer(project.pk)])
        batch, cards = write_play_publication(
            entry,
            request.user,
            values,
            fingerprint,
            state,
            [(player, _player_snapshot(player)) for player in players],
            film,
        )
        if draft:
            PlaybookAssignmentDraft.objects.filter(pk=draft.pk).delete()
        return Response(
            {
                "publication_id": batch.pk,
                "card_ids": [card.pk for card in cards],
                "created_count": len(cards),
                "idempotent_replay": False,
            },
            status=status.HTTP_201_CREATED,
        )
