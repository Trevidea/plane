from plane.utils.user_role_access import has_user_role
from html import escape
from math import isfinite
from datetime import timedelta
from uuid import UUID, uuid4
from urllib.parse import quote

from django.db import transaction
from django.db.models import Q
from django.db.models.functions import Trim
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.exceptions import NotFound

from plane.app.permissions import ROLE, allow_permission
from plane.db.models import (
    CardStageHistory,
    Issue,
    IssueActivity,
    PlaybookPublishedCard,
    Project,
    RosterGroup,
    RosterPlayer,
    State,
    WorkspaceMember,
)
from plane.utils.coaching_card import COACHING_CARD_CATEGORY, COACHING_CARD_KIND, PLAY_CARD_TYPE
from plane.utils.coaching_card_clips import CLIP_TYPES, mutate_card_clips
from plane.utils.coaching_card_media import build_uploaded_video_card_source, choose_card_context_value
from plane.utils.player_card_annotations import player_card_annotations
from plane.utils.playbook import play_stage
from plane.utils.roster_membership import eligible_roster_group_players
from plane.utils.coaching_card_stages import assigned_stage_id, can_edit_card_recipients
from plane.utils.media_library import (
    COACHING_CARD_CLIP_PACKAGE_PREFIX,
    manifest_path,
    read_manifest,
    resolve_artifact_metadata,
    validate_segment,
)
from plane.utils.coaching_card_lifecycle import (
    advance_card_after_review,
    ensure_project_card_states,
    get_project_card_stage_config,
    review_stage_ids,
    transition_coaching_card,
)

from .. import BaseAPIView


class CoachingCardClipSerializer(serializers.Serializer):
    key = serializers.CharField(max_length=512)
    id = serializers.CharField(max_length=255)
    media_id = serializers.CharField(max_length=255, allow_blank=True, required=False)
    source_url = serializers.CharField(max_length=2048, allow_blank=True, required=False)
    event_id = serializers.CharField(max_length=255, allow_blank=True, required=False)
    start_seconds = serializers.FloatField(min_value=0, allow_null=True, required=False)
    end_seconds = serializers.FloatField(min_value=0, allow_null=True, required=False)
    title = serializers.CharField(max_length=255)
    thumbnail = serializers.CharField(max_length=2048, allow_blank=True, allow_null=True, required=False)
    duration_seconds = serializers.FloatField(min_value=0, allow_null=True, required=False)
    timecode = serializers.CharField(max_length=100, allow_blank=True, required=False)
    team = serializers.CharField(max_length=100, allow_blank=True, required=False)
    detail = serializers.CharField(max_length=255, allow_blank=True, required=False)
    result = serializers.CharField(max_length=255, allow_blank=True, required=False)
    secondary_detail = serializers.CharField(max_length=255, allow_blank=True, required=False)
    group = serializers.CharField(max_length=255, allow_blank=True, required=False)

    def validate(self, attrs):
        start = attrs.get("start_seconds")
        end = attrs.get("end_seconds")
        if (start is None) != (end is None) or (start is not None and end <= start):
            raise serializers.ValidationError("Clip start and end must define a positive interval.")
        if attrs.get("media_id") and not attrs.get("source_url"):
            raise serializers.ValidationError("A media clip requires its source URL.")
        return attrs


class CoachingCardPlaylistSerializer(serializers.Serializer):
    id = serializers.CharField(max_length=255)
    name = serializers.CharField(max_length=255)
    clips = CoachingCardClipSerializer(many=True, allow_empty=False, max_length=500)


class CoachingCardMediaSourceSerializer(serializers.Serializer):
    package_id = serializers.CharField(max_length=255)
    artifact_id = serializers.CharField(max_length=255)

    def validate_package_id(self, value):
        return validate_segment(value, "package_id")

    def validate_artifact_id(self, value):
        return validate_segment(value, "artifact_id")


class CoachingCardContextSerializer(serializers.Serializer):
    sport = serializers.CharField(max_length=100, allow_blank=True, allow_null=True, required=False)
    level = serializers.CharField(max_length=100, allow_blank=True, allow_null=True, required=False)
    program = serializers.CharField(max_length=100, allow_blank=True, allow_null=True, required=False)
    season = serializers.CharField(max_length=20, allow_blank=True, allow_null=True, required=False)


class CoachingCardGroupAssignmentSerializer(serializers.Serializer):
    roster_group_id = serializers.UUIDField(required=False)
    position_group = serializers.CharField(max_length=100, required=False)

    def validate(self, attrs):
        if len(attrs) != 1:
            raise serializers.ValidationError("Choose a roster group or a position group.")
        return attrs


class CoachingCardBulkCreateSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()
    source_issue_id = serializers.UUIDField(required=False)
    source_media = CoachingCardMediaSourceSerializer(required=False)
    player_ids = serializers.ListField(
        child=serializers.UUIDField(),
        allow_empty=True,
        max_length=50,
        required=False,
        default=list,
    )
    position_group = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    roster_group_id = serializers.UUIDField(required=False)
    recipient_groups = CoachingCardGroupAssignmentSerializer(
        many=True, required=False, allow_empty=False, max_length=50
    )
    title = serializers.CharField(max_length=255, trim_whitespace=True)
    feedback = serializers.CharField(max_length=5000, allow_blank=True, required=False, default="")
    card_type = serializers.ChoiceField(
        choices=(
            "Correction",
            "Positive Reinforcement",
            "Opponent Scout",
            "S&C Connection",
            "Multi-Week Development",
        )
    )
    priority = serializers.ChoiceField(choices=("Game Plan Critical", "Standard", "Developmental"))
    sport_label = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")
    context = CoachingCardContextSerializer(required=False)
    playlists = CoachingCardPlaylistSerializer(many=True, allow_empty=False, max_length=25, required=False)
    program = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")
    level = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")
    season = serializers.CharField(max_length=20, allow_blank=True, required=False, default="")

    def validate_player_ids(self, player_ids):
        if len(player_ids) != len(set(player_ids)):
            raise serializers.ValidationError("Select each recipient only once.")
        return player_ids

    def validate(self, attrs):
        if bool(attrs.get("source_issue_id")) == bool(attrs.get("source_media")):
            raise serializers.ValidationError("Provide exactly one source event or uploaded video.")
        if attrs.get("source_media") and "playlists" in attrs:
            raise serializers.ValidationError({"playlists": "Uploaded video clips are resolved from saved media."})
        if attrs.get("source_issue_id") and not attrs.get("playlists"):
            raise serializers.ValidationError({"playlists": "At least one playlist is required."})
        if (
            sum(
                map(
                    bool,
                    (
                        attrs["player_ids"],
                        attrs["position_group"],
                        attrs.get("roster_group_id"),
                        attrs.get("recipient_groups"),
                    ),
                )
            )
            > 1
        ):
            raise serializers.ValidationError("Choose players or groups.")
        return attrs


def _card_source_queryset(project):
    # A database state reset can leave valid saved events without an assignment.
    # Retain the same intake/draft/archive visibility checks as IssueManager.
    return (
        Issue.objects.filter(
            project=project, archived_at__isnull=True, is_draft=False, project__archived_at__isnull=True
        )
        .filter(Q(issue_intake__status__in=(1, -1, 2)) | Q(issue_intake__isnull=True))
        .filter(Q(state__is_triage=False) | Q(state__isnull=True))
    )


def _resolve_media_source(project, slug, source):
    package_id, artifact_id = source["package_id"], source["artifact_id"]
    path = manifest_path(str(project.id), package_id)
    if not path.exists():
        raise NotFound("The uploaded video is unavailable in this program.")
    manifest = read_manifest(path)
    artifacts = manifest.get("artifacts") or []
    artifact = next((item for item in artifacts if isinstance(item, dict) and item.get("name") == artifact_id), None)
    if artifact is None:
        raise NotFound("The uploaded video is unavailable in this program.")
    metadata = resolve_artifact_metadata(artifact, manifest.get("metadata"))
    thumbnail = next(
        (
            item
            for item in artifacts
            if isinstance(item, dict)
            and item.get("link") == artifact_id
            and (item.get("format") == "thumbnail" or item.get("action") == "preview")
        ),
        None,
    )
    thumbnail_url = None
    if thumbnail and isinstance(thumbnail.get("name"), str):
        thumbnail_url = (
            f"/api/workspaces/{quote(slug, safe='')}/projects/{project.id}/media-library/"
            f"packages/{quote(package_id, safe='')}/artifacts/{quote(thumbnail['name'], safe='')}/file/"
        )
    try:
        resolved = build_uploaded_video_card_source(artifact, metadata, package_id, thumbnail_url)
    except ValueError as error:
        raise serializers.ValidationError({"source_media": str(error)}) from error
    linked_id = artifact.get("work_item_id") or metadata.get("work_item_id") or metadata.get("workItemId")
    try:
        linked_id = UUID(str(linked_id)) if linked_id else None
    except (ValueError, TypeError, AttributeError):
        linked_id = None
    resolved["source_issue"] = _card_source_queryset(project).filter(pk=linked_id).first() if linked_id else None
    return resolved


class CardTransitionSerializer(serializers.Serializer):
    stage_id = serializers.UUIDField()
    reason = serializers.CharField(required=False, allow_blank=True, max_length=2000, default="")
    sort_order = serializers.FloatField(required=False)

    def validate_sort_order(self, value):
        if not isfinite(value):
            raise serializers.ValidationError("Card order must be a finite number.")
        return value


class CoachingCardMineQuerySerializer(serializers.Serializer):
    limit = serializers.IntegerField(min_value=1, max_value=100, default=50)
    offset = serializers.IntegerField(min_value=0, default=0)
    card_type = serializers.ChoiceField(choices=("play", "coaching"), required=False)


class CoachingCardUpdateSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=255, required=False)
    feedback = serializers.CharField(max_length=5000, allow_blank=True, required=False)
    card_type = serializers.ChoiceField(
        choices=(
            "Correction",
            "Positive Reinforcement",
            "Opponent Scout",
            "S&C Connection",
            "Multi-Week Development",
        ),
        required=False,
    )
    priority = serializers.ChoiceField(choices=("Game Plan Critical", "Standard", "Developmental"), required=False)
    program = serializers.CharField(max_length=100, required=False)
    level = serializers.CharField(max_length=100, required=False)
    season = serializers.CharField(max_length=20, required=False)
    player_id = serializers.UUIDField(required=False)
    player_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=True, max_length=50, required=False)
    add_player_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False, max_length=50, required=False
    )
    position_group = serializers.CharField(max_length=100, required=False, allow_blank=True)
    roster_group_id = serializers.UUIDField(required=False)
    recipient_groups = CoachingCardGroupAssignmentSerializer(
        many=True, required=False, allow_empty=False, max_length=50
    )

    def validate(self, attrs):
        if "add_player_ids" in attrs and len(attrs) != 1:
            raise serializers.ValidationError("Send to additional players separately from other edits.")
        if (
            sum(
                key in attrs
                for key in ("player_id", "player_ids", "position_group", "roster_group_id", "recipient_groups")
            )
            > 1
        ):
            raise serializers.ValidationError("Choose players or groups.")
        if "player_ids" in attrs and len(attrs["player_ids"]) != len(set(attrs["player_ids"])):
            raise serializers.ValidationError({"player_ids": ["Select each recipient only once."]})
        return attrs


def _get_initial_coaching_state(project, assigned=False, allow_missing_sport=False):
    if allow_missing_sport and not (project.sport or "").strip():
        state = (
            State.objects.filter(project=project, is_triage=False, deleted_at__isnull=True)
            .exclude(group="cancelled")
            .order_by("sequence", "id")
            .first()
        )
        if state is None:
            raise serializers.ValidationError({"stages": ["At least one coaching stage is required."]})
        return state
    config = get_project_card_stage_config(project)
    review_stages = review_stage_ids(config)
    stage_id = review_stages[0] if assigned and review_stages else config["initial_stage_id"]
    return State.objects.get(project=project, pk=stage_id)


def _player_snapshot(player):
    return {
        "id": str(player.id),
        "name": player.player_name,
        "jersey_number": player.jersey_number or "",
        "position": player.position or "",
    }


def _add_card_players(card, data, player_ids):
    # The caller locks the card. Merge against its latest recipients without resetting reviews.
    if card.archived_at:
        raise serializers.ValidationError({"detail": "Archived cards cannot be shared."})
    if str(card.state_id) != assigned_stage_id(get_project_card_stage_config(card.project)):
        raise serializers.ValidationError({"detail": "Additional players can only be added during To Review."})
    snapshots = list(data.get("recipients") or [])
    if not snapshots and data.get("player"):
        snapshots = [data["player"]]
    existing = data.get("recipient_ids") or [player["id"] for player in snapshots]
    if not existing and card.roster_player_id:
        existing = [str(card.roster_player_id)]
        snapshots = [_player_snapshot(card.roster_player)]
    if not existing:
        raise serializers.ValidationError({"detail": "Assign the first recipient before sharing this card."})
    additional = list(dict.fromkeys(pk for pk in player_ids if str(pk) not in existing))
    if not additional:
        return
    players = (
        eligible_roster_group_players(card.project_id)
        .filter(
            user__is_active=True,
            user__is_bot=False,
            account_link_held=False,
            user_id__in=WorkspaceMember.objects.filter(workspace_id=card.workspace_id, is_active=True).values(
                "member_id"
            ),
        )
        .in_bulk(additional)
    )
    if len(players) != len(additional):
        raise serializers.ValidationError({"detail": "Select linked players from this program."})
    data["recipient_ids"] = [*existing, *(str(pk) for pk in additional)]
    data["recipients"] = [*snapshots, *(_player_snapshot(players[pk]) for pk in additional)]
    data["player"] = None
    card.roster_player = None


def _group_recipients(project_id, roster_group_id, position_group):
    eligible = eligible_roster_group_players(project_id).order_by("id")
    if roster_group_id:
        group = RosterGroup.objects.filter(project_id=project_id, pk=roster_group_id).first()
        if group is None:
            raise serializers.ValidationError({"roster_group_id": ["Choose a group from this program."]})
        recipients = list(eligible.filter(roster_groups=group))
        if not recipients:
            raise serializers.ValidationError({"roster_group_id": ["This group has no linked players."]})
        return recipients, {"id": str(group.id), "name": group.name}, ""

    recipients = list(eligible.alias(roster_position=Trim("position")).filter(roster_position__iexact=position_group))
    if not recipients:
        raise serializers.ValidationError({"position_group": ["This position group has no linked players."]})
    return recipients, None, recipients[0].position.strip()


def _resolve_card_groups(project_id, values):
    assignments = values.get("recipient_groups") or [values]
    if len(assignments) == 1:
        assignment = assignments[0]
        recipients, roster_group, position_group = _group_recipients(
            project_id, assignment.get("roster_group_id"), assignment.get("position_group", "")
        )
        return recipients, roster_group, position_group, []

    players_by_id = {}
    groups = {}
    for assignment in assignments:
        players, roster_group, position_group = _group_recipients(
            project_id, assignment.get("roster_group_id"), assignment.get("position_group", "")
        )
        group = roster_group or {
            "id": f"position:{position_group.upper()}",
            "name": position_group,
            "position_group": position_group,
        }
        if group["id"] in groups:
            raise serializers.ValidationError({"recipient_groups": ["Choose each group only once."]})
        groups[group["id"]] = group
        players_by_id.update((player.id, player) for player in players)
    return [players_by_id[player_id] for player_id in sorted(players_by_id)], None, "", list(groups.values())


def _card_response(card):
    return {
        "id": card.id,
        "name": card.name,
        "sequence_id": card.sequence_id,
        "project_id": card.project_id,
        "state_id": card.state_id,
        "parent_id": card.parent_id,
        "work_item_type": card.work_item_type,
        "category": card.category,
        "roster_player_id": card.roster_player_id,
        "position_group": card.position_group,
        "coaching_card_data": card.coaching_card_data,
    }


def _linked_player(request, project_id, slug):
    from plane.app.views.player import _eligible_roster

    return _eligible_roster(request.user).filter(project_id=project_id, project__workspace__slug=slug).first()


def _player_card_response(card, player_id, restricted_user=None, annotation_cache=None):
    response = _card_response(card)
    response["coach_id"] = str(card.created_by_id) if card.created_by_id else None
    stored = card.coaching_card_data or {}
    if stored.get("card_type") == PLAY_CARD_TYPE:
        coach = ((stored.get("metadata") or {}).get("author") or {}).get("name")
        return {
            **response,
            "roster_player_id": player_id,
            "member_id": player_id,
            "position_group": None,
            "parent_id": None,
            "target_date": card.target_date,
            "play_stage": play_stage(
                card.state.lifecycle_role if card.state else None, bool(card.published_play.competition_film)
            ),
            "coaching_card_data": {
                "kind": COACHING_CARD_KIND,
                "card_type": PLAY_CARD_TYPE,
                "title": card.name,
                "feedback": stored.get("feedback") or "",
                "metadata": {
                    "created_at": card.created_at,
                    "author": {"name": coach} if isinstance(coach, str) and "@" not in coach else {},
                },
                "review": _player_review_response(stored, player_id, [str(player_id)]),
            },
        }
    data = player_card_annotations(card, annotation_cache)
    recipient_ids = data.pop("recipient_ids", None) or ([str(card.roster_player_id)] if card.roster_player_id else [])
    data.pop("recipients", None)
    data["review"] = _player_review_response(data, player_id, recipient_ids)
    if restricted_user is not None:
        from plane.app.views.player_media import player_clip_thumbnail_url
        from plane.utils.player_activity_access import activity_data

        personal = activity_data(
            card,
            restricted_user,
            card_data=data,
            clip_thumbnail=lambda clip, media: player_clip_thumbnail_url(card, restricted_user, clip, media),
        )
        viewed_at = personal["progress"]["completed_at"]
        clips = [
            {
                "id": clip["key"],
                "key": clip["key"],
                "title": clip["title"],
                "thumbnail": clip["thumbnail"],
                "source_url": clip["sourceUrl"],
                "start_seconds": clip["startSeconds"],
                "end_seconds": clip["endSeconds"],
                "duration_seconds": clip["durationSeconds"],
                "playback_mode": clip.get("playbackMode"),
                "source_start_seconds": clip.get("sourceStartSeconds"),
                "playlist_start_seconds": clip.get("playlistStartSeconds"),
                "playlist_duration_seconds": clip.get("playlistDurationSeconds"),
                "annotations": clip["annotations"],
            }
            for clip in personal["clips"]
        ]
        data = {
            "schema_version": 2,
            "kind": "coaching_card",
            "feedback": personal["feedback"],
            "playlists": [{"id": str(card.id), "name": "Assigned feedback", "clips": clips}],
            "review": {
                **data["review"],
                "viewed_at": viewed_at,
                "recipient_count": 1,
                "viewed_count": int(viewed_at is not None),
            },
            "summary": {
                "playlist_count": 1,
                "clip_count": len(clips),
                "primary_thumbnail": clips[0]["thumbnail"] if clips else None,
                "primary_clip_title": clips[0]["title"] if clips else "",
            },
        }
        response["roster_player_id"] = player_id
        response["member_id"] = player_id
        response["position_group"] = None
        response["parent_id"] = None
    response["coaching_card_data"] = data
    return response


def _player_review_response(data, player_id, recipient_ids):
    review = data.get("review") or {}
    viewed_by = review.get("viewed_by") or {}
    return {
        "assigned_at": review.get("assigned_at"),
        "deadline_at": review.get("deadline_at"),
        "viewed_at": viewed_by.get(str(player_id)),
        "recipient_count": len(recipient_ids),
        "viewed_count": sum(recipient_id in viewed_by for recipient_id in recipient_ids),
    }


class CoachingCardBulkCreateEndpoint(BaseAPIView):
    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    @transaction.atomic
    def post(self, request, slug, project_id):
        serializer = CoachingCardBulkCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        project = Project.objects.select_for_update().get(pk=project_id, workspace__slug=slug)
        request_id = str(payload["request_id"])
        existing_cards = list(
            _card_source_queryset(project)
            .filter(
                category=COACHING_CARD_CATEGORY,
                coaching_card_data__request_id=request_id,
            )
            .order_by("sequence_id")
        )
        if existing_cards:
            return Response(
                {
                    "created_count": 0,
                    "idempotent_replay": True,
                    "cards": [_card_response(card) for card in existing_cards],
                },
                status=status.HTTP_200_OK,
            )

        media_source = (
            _resolve_media_source(project, slug, payload["source_media"]) if payload.get("source_media") else None
        )
        source_issue = (
            media_source["source_issue"]
            if media_source
            else _card_source_queryset(project).filter(pk=payload["source_issue_id"]).first()
        )
        if not media_source and source_issue is None:
            return Response(
                {"source_issue_id": ["The source event does not exist in this program."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        source_context = media_source["context"] if media_source else {}
        selected_context = {key: payload[key] for key in ("program", "level", "season") if payload.get(key)}
        selected_context.update(payload.get("context") or {})

        level = choose_card_context_value(
            "level", source_context, selected_context, getattr(source_issue, "level", None)
        )
        program = choose_card_context_value(
            "program", source_context, selected_context, getattr(source_issue, "program", None)
        )
        season = choose_card_context_value(
            "season", source_context, selected_context, getattr(source_issue, "year", None)
        )

        players_by_id = {
            player.id: player
            for player in RosterPlayer.objects.filter(
                project=project, status__in=["active", "injured"], id__in=payload["player_ids"]
            )
        }
        missing_player_ids = [player_id for player_id in payload["player_ids"] if player_id not in players_by_id]
        if missing_player_ids:
            return Response(
                {"player_ids": ["One or more selected players do not belong to this program."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        playlists = media_source["playlists"] if media_source else payload["playlists"]
        position_group = payload["position_group"].strip()
        roster_group = None
        recipient_groups = []
        recipients = [players_by_id[player_id] for player_id in payload["player_ids"]]
        if position_group or payload.get("roster_group_id") or payload.get("recipient_groups"):
            recipients, roster_group, position_group, recipient_groups = _resolve_card_groups(project.id, payload)
        single_recipient = len(recipients) == 1 and not (position_group or roster_group or recipient_groups)

        first_clip = playlists[0]["clips"][0]
        clip_count = sum(len(playlist["clips"]) for playlist in playlists)
        feedback = payload["feedback"].strip()
        description_html = f"<p>{escape(feedback)}</p>" if feedback else "<p></p>"
        created_at = timezone.now().isoformat()
        sport = choose_card_context_value(
            "sport",
            source_context,
            selected_context,
            ("" if media_source else payload["sport_label"]) or project.sport or getattr(source_issue, "sport", None),
        )
        if not media_source:
            sport = project.sport or sport
            if (
                project.sport
                and payload["sport_label"]
                and project.sport.casefold() != payload["sport_label"].casefold()
            ):
                return Response({"sport_label": ["The card sport must match the program sport."]}, status=400)
        ensure_project_card_states(project, request.user)
        state = _get_initial_coaching_state(project, assigned=bool(recipients), allow_missing_sport=True)
        recipient_snapshots = [_player_snapshot(player) for player in recipients]
        assigned_at = (
            timezone.now()
            if recipients
            and (
                state.lifecycle_role == "assigned" or (not state.lifecycle_role and state.name.casefold() == "assigned")
            )
            else None
        )
        card_data = {
            "schema_version": 3,
            "kind": COACHING_CARD_KIND,
            "stage_id": str(state.id),
            "request_id": request_id,
            "title": payload["title"],
            "source_issue": {
                "id": str(source_issue.id),
                "name": source_issue.name,
                "sequence_id": source_issue.sequence_id,
                "sg_event_id": source_issue.sg_event_id,
            }
            if source_issue
            else None,
            **({"source_media": media_source["source_media"]} if media_source else {}),
            "player": recipient_snapshots[0] if single_recipient else None,
            "recipients": recipient_snapshots,
            "recipient_ids": [recipient["id"] for recipient in recipient_snapshots],
            "review": {
                "assigned_at": assigned_at.isoformat() if assigned_at else None,
                "deadline_at": (assigned_at + timedelta(days=3)).isoformat() if assigned_at else None,
                "viewed_by": {},
            },
            "position_group": position_group or None,
            **({"roster_group": roster_group} if roster_group else {}),
            **({"recipient_groups": recipient_groups} if recipient_groups else {}),
            "sport": sport,
            "feedback": feedback,
            "card_type": payload["card_type"],
            "priority": payload["priority"],
            "playlists": playlists,
            "primary_clip": {
                "playlist_id": playlists[0]["id"],
                "clip_id": first_clip["id"],
                "media_id": first_clip.get("media_id", ""),
                "event_id": first_clip.get("event_id", ""),
                "source_url": first_clip.get("source_url", ""),
                "start_seconds": first_clip.get("start_seconds"),
                "end_seconds": first_clip.get("end_seconds"),
            },
            "metadata": {
                "serial_number": f"CC-{uuid4()}",
                "sport": sport,
                "season": season or "",
                "program": program,
                "level": level or "",
                **(
                    {
                        "category": media_source["source_media"]["metadata"]["category"],
                        "location": media_source["source_media"]["metadata"]["location"],
                        "tags": media_source["source_media"]["metadata"]["tags"],
                        "start_date": media_source["source_media"]["metadata"]["start_date"],
                        "start_time": media_source["source_media"]["metadata"]["start_time"],
                        "uploaded_by": media_source["source_media"]["metadata"]["created_by"],
                    }
                    if media_source
                    else {}
                ),
                "created_at": created_at,
                "author": {
                    "id": str(request.user.id),
                    "name": request.user.display_name or request.user.email,
                    "email": request.user.email or "",
                },
                "project": {
                    "id": str(project.id),
                    "name": project.name,
                    "identifier": project.identifier,
                },
            },
            "summary": {
                "playlist_count": len(playlists),
                "clip_count": clip_count,
                "primary_thumbnail": first_clip.get("thumbnail"),
                "primary_clip_title": first_clip["title"],
            },
        }
        card = Issue(
            work_item_type=Issue.WorkItemType.COACHING_CARD,
            project=project,
            parent=source_issue,
            state=state,
            name=payload["title"],
            description_html=description_html,
            sport=sport,
            level=level,
            program=program,
            year=season,
            category=COACHING_CARD_CATEGORY,
            roster_player=recipients[0] if single_recipient else None,
            position_group=position_group or None,
            coaching_card_data=card_data,
        )
        card.save(created_by_id=request.user.id)

        return Response(
            {
                "created_count": 1,
                "idempotent_replay": False,
                "cards": [_card_response(card)],
            },
            status=status.HTTP_201_CREATED,
        )


class CoachingCardConfigEndpoint(BaseAPIView):
    user_role_readonly = True

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST])
    def get(self, request, slug, project_id):
        project = Project.objects.get(pk=project_id, workspace__slug=slug)
        return Response(get_project_card_stage_config(project))


class CoachingCardMineEndpoint(BaseAPIView):
    user_role_access = True

    def get(self, request, slug, project_id):
        player = _linked_player(request, project_id, slug)
        if player is None:
            return Response({"detail": "Coaching cards not found."}, status=status.HTTP_404_NOT_FOUND)
        query = CoachingCardMineQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        limit = query.validated_data["limit"]
        offset = query.validated_data["offset"]
        from plane.utils.player_activity_access import player_activities

        is_play = Q(coaching_card_data__card_type=PLAY_CARD_TYPE)
        cards = (
            player_activities(request.user)
            .filter(project_id=project_id, category=COACHING_CARD_CATEGORY)
            .select_related("published_play")
            .order_by("-created_at", "-id")
        )
        if query.validated_data.get("card_type") == "play":
            cards = cards.filter(is_play)
        elif query.validated_data.get("card_type") == "coaching":
            cards = cards.filter(published_play__isnull=True)
        annotation_cache = {}
        response = Response(
            {
                "total_count": cards.count(),
                "limit": limit,
                "offset": offset,
                "results": [
                    {
                        **_player_card_response(
                            card, player.id, restricted_user=request.user, annotation_cache=annotation_cache
                        ),
                        "read_only": player.status in ("inactive", "removed"),
                    }
                    for card in cards[offset : offset + limit]
                ],
            }
        )
        response["Cache-Control"] = "no-store"
        return response


class CoachingCardDetailEndpoint(BaseAPIView):
    user_role_readonly = True

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST])
    def get(self, request, slug, project_id, card_id):
        card = Issue.issue_objects.filter(
            pk=card_id, project_id=project_id, project__workspace__slug=slug, category=COACHING_CARD_CATEGORY
        ).first()
        if card is None:
            return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(_card_response(card))

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    @transaction.atomic
    def patch(self, request, slug, project_id, card_id):
        if any(key in request.data for key in ("stage_id", "state_id", "coaching_card_data", "playlists")):
            return Response(
                {"detail": "Use the transition endpoint for stage changes; evidence is read only."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = CoachingCardUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        if values.get("roster_group_id") or values.get("recipient_groups"):
            # Group membership writes take the same project lock.
            Project.objects.select_for_update().filter(pk=project_id, workspace__slug=slug).first()
        card = (
            Issue.issue_objects.select_for_update(of=("self",))
            .select_related("project")
            .filter(pk=card_id, project_id=project_id, project__workspace__slug=slug, category=COACHING_CARD_CATEGORY)
            .first()
        )
        if card is None:
            return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)

        data = dict(card.coaching_card_data or {})
        if data.get("card_type") == PLAY_CARD_TYPE:
            raise serializers.ValidationError("Published Play cards cannot be edited; assign the play again.")
        metadata = dict(data.get("metadata") or {})
        for field in ("title", "feedback", "card_type", "priority"):
            if field in values:
                data[field] = values[field]
        if "title" in values:
            card.name = values["title"]
        if "feedback" in values:
            card.description_html = f"<p>{escape(values['feedback'])}</p>" if values["feedback"] else "<p></p>"
        for field, issue_field in (("program", "program"), ("level", "level"), ("season", "year")):
            if field in values:
                setattr(card, issue_field, values[field])
                metadata[field] = values[field]
        if "add_player_ids" in values:
            _add_card_players(card, data, values["add_player_ids"])
        assignment_changed = any(
            key in values
            for key in ("player_id", "player_ids", "position_group", "roster_group_id", "recipient_groups")
        )
        if assignment_changed:
            config = get_project_card_stage_config(card.project)
            is_assigned = str(card.state_id) == assigned_stage_id(config)
            if card.archived_at or not can_edit_card_recipients(config, card.state_id):
                return Response(
                    {"detail": "Recipients can only be edited on active cards in the first two lifecycle stages."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            player_ids = values.get("player_ids", [values["player_id"]] if "player_id" in values else [])
            players_by_id = {
                player.id: player
                for player in RosterPlayer.objects.filter(
                    project=card.project, status__in=["active", "injured"], id__in=player_ids
                )
            }
            if len(players_by_id) != len(player_ids):
                return Response({"player_ids": ["One or more players are not in this program's roster."]}, status=400)
            position_group = values.get("position_group", "").strip()
            roster_group = None
            recipient_groups = []
            recipients = [players_by_id[player_id] for player_id in player_ids]
            if position_group or values.get("roster_group_id") or values.get("recipient_groups"):
                recipients, roster_group, position_group, recipient_groups = _resolve_card_groups(project_id, values)
            single_recipient = len(recipients) == 1 and not (position_group or roster_group or recipient_groups)
            snapshots = [_player_snapshot(player) for player in recipients]
            old_ids = data.get("recipient_ids") or ([data["player"]["id"]] if data.get("player") else [])
            new_ids = [snapshot["id"] for snapshot in snapshots]
            if (
                old_ids != new_ids
                or (card.position_group or "") != position_group
                or (data.get("roster_group") or {}).get("id") != (roster_group or {}).get("id")
                or {group["id"] for group in data.get("recipient_groups", [])}
                != {group["id"] for group in recipient_groups}
            ):
                assigned_at = timezone.now() if snapshots and is_assigned else None
                data["review"] = {
                    "assigned_at": assigned_at.isoformat() if assigned_at else None,
                    "deadline_at": (assigned_at + timedelta(days=3)).isoformat() if assigned_at else None,
                    "viewed_by": {},
                }
            data["schema_version"] = 3
            data["recipients"] = snapshots
            data["recipient_ids"] = new_ids
            data["player"] = snapshots[0] if single_recipient else None
            data["position_group"] = position_group or None
            if roster_group:
                data["roster_group"] = roster_group
            else:
                data.pop("roster_group", None)
            if recipient_groups:
                data["recipient_groups"] = recipient_groups
            else:
                data.pop("recipient_groups", None)
            card.roster_player = recipients[0] if single_recipient else None
            card.position_group = position_group or None
        data["metadata"] = metadata
        card.coaching_card_data = data
        card.updated_by = request.user
        card.save(disable_auto_set_user=True)
        if assignment_changed:
            review_stages = review_stage_ids(config)
            if data.get("recipient_ids") and review_stages and str(card.state_id) == config["initial_stage_id"]:
                transition_coaching_card(card, review_stages[0], request.user)
            elif not data.get("recipient_ids") and is_assigned:
                transition_coaching_card(
                    card, config["initial_stage_id"], request.user, reason="All recipients removed."
                )
        return Response(_card_response(card))


class CoachingEvidenceSerializer(serializers.Serializer):
    request_id = serializers.UUIDField(required=False)
    title = serializers.CharField(max_length=255)
    clip_type = serializers.ChoiceField(choices=CLIP_TYPES, required=False)
    source_url = serializers.CharField(max_length=2048, required=False)
    source_media = CoachingCardMediaSourceSerializer(required=False, allow_null=True)
    source_type = serializers.CharField(max_length=100, allow_blank=True, required=False)
    source_name = serializers.CharField(max_length=255, allow_blank=True, required=False)
    event_id = serializers.CharField(max_length=255, allow_blank=True, required=False)
    event_name = serializers.CharField(max_length=255, allow_blank=True, required=False)
    stream_id = serializers.CharField(max_length=255, allow_blank=True, required=False)
    start_segment = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    end_segment = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    start_seconds = serializers.FloatField(min_value=0, required=False, allow_null=True)
    end_seconds = serializers.FloatField(min_value=0, required=False, allow_null=True)
    source_start_seconds = serializers.FloatField(min_value=0, required=False, allow_null=True)
    playback_mode = serializers.ChoiceField(choices=("source", "clip"), required=False)
    period = serializers.CharField(max_length=100, allow_blank=True, required=False)
    game_clock = serializers.CharField(max_length=100, allow_blank=True, required=False)
    thumbnail = serializers.CharField(max_length=2048, allow_blank=True, allow_null=True, required=False)
    note = serializers.CharField(max_length=10000, allow_blank=True, required=False)
    tags = serializers.ListField(child=serializers.CharField(max_length=100), max_length=50, required=False)
    player_ids = serializers.ListField(child=serializers.UUIDField(), max_length=200, required=False)
    position_group_ids = serializers.ListField(
        child=serializers.CharField(max_length=100), max_length=100, required=False
    )


class CoachingCardClipsEndpoint(BaseAPIView):
    def _card(self, slug, project_id, card_id):
        card = (
            Issue.issue_objects.select_for_update(of=("self",))
            .select_related("project")
            .filter(pk=card_id, project_id=project_id, project__workspace__slug=slug, category=COACHING_CARD_CATEGORY)
            .first()
        )
        if card is None:
            raise NotFound("Coaching card not found.")
        return card

    def _mutate(self, request, slug, project_id, card_id, operation, association_id=None):
        card = self._card(slug, project_id, card_id)
        if (card.coaching_card_data or {}).get("card_type") == PLAY_CARD_TYPE:
            raise serializers.ValidationError("Published Play clips cannot be edited.")
        values = {}
        if operation != "remove":
            serializer = CoachingEvidenceSerializer(data=request.data, partial=operation == "edit")
            serializer.is_valid(raise_exception=True)
            values = dict(serializer.validated_data)
            if operation == "add" and "request_id" not in values:
                raise serializers.ValidationError({"request_id": "A retry identity is required."})
            if "request_id" in values:
                values["request_id"] = str(values["request_id"])
            if "player_ids" in values:
                ids = values["player_ids"]
                if RosterPlayer.objects.filter(project_id=project_id, id__in=ids).count() != len(set(ids)):
                    raise serializers.ValidationError({"player_ids": "Players must belong to this program."})
                values["player_ids"] = [str(value) for value in ids]
            if values.get("source_media"):
                package_id = values["source_media"]["package_id"]
                if package_id.startswith(COACHING_CARD_CLIP_PACKAGE_PREFIX) and package_id != (
                    f"{COACHING_CARD_CLIP_PACKAGE_PREFIX}{card.id}"
                ):
                    raise serializers.ValidationError({"source_media": "Choose a video uploaded to this card."})
                source = _resolve_media_source(card.project, slug, values["source_media"])
                clip = source["playlists"][0]["clips"][0]
                values["source_name"] = values.get("source_name") or source["source_media"]["title"]
                values["thumbnail"] = clip.get("thumbnail")
                values["source_url"] = clip.get("source_url") or (
                    f"/api/workspaces/{quote(slug, safe='')}/projects/{project_id}/media-library/packages/"
                    f"{quote(values['source_media']['package_id'], safe='')}/artifacts/"
                    f"{quote(values['source_media']['artifact_id'], safe='')}/file/"
                )
            source_url = values.get("source_url", "")
            if "/api/workspaces/" in source_url and f"/projects/{project_id}/" not in source_url:
                raise serializers.ValidationError({"source_url": "Choose a source from this program."})
            if "event_id" in values and values["event_id"]:
                event_id = values["event_id"]
                if (
                    not Issue.issue_objects.filter(project_id=project_id)
                    .filter(Q(sg_event_id=event_id) if event_id.isdigit() else Q(id=event_id))
                    .exists()
                ):
                    raise serializers.ValidationError({"event_id": "Event must belong to this program."})
        previous = card.coaching_card_data
        try:
            updated = mutate_card_clips(
                previous,
                operation,
                values,
                {
                    "id": str(request.user.id),
                    "name": request.user.display_name or request.user.first_name or request.user.email,
                },
                timezone.now().isoformat(),
                association_id,
            )
        except KeyError:
            raise NotFound("Clip not found on this card.")
        except ValueError as error:
            raise serializers.ValidationError({"detail": str(error)})
        if updated != previous:
            card.coaching_card_data = updated
            card.save(update_fields=["coaching_card_data", "updated_at"])
            IssueActivity.objects.create(
                issue=card,
                project=card.project,
                workspace=card.workspace,
                actor=request.user,
                field="coaching_clip",
                verb={"add": "created", "edit": "updated", "remove": "deleted"}[operation],
                new_value=values.get("title", "Clip"),
                old_value=association_id or "",
                comment={
                    "add": "Added a coaching clip",
                    "edit": "Updated a coaching clip",
                    "remove": "Removed a coaching clip",
                }[operation],
            )
        return Response(_card_response(card), status=201 if operation == "add" else 200)

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    @transaction.atomic
    def post(self, request, slug, project_id, card_id):
        return self._mutate(request, slug, project_id, card_id, "add")

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    @transaction.atomic
    def patch(self, request, slug, project_id, card_id, association_id):
        return self._mutate(request, slug, project_id, card_id, "edit", association_id)

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    @transaction.atomic
    def delete(self, request, slug, project_id, card_id, association_id):
        return self._mutate(request, slug, project_id, card_id, "remove", association_id)


class CoachingCardTransitionEndpoint(BaseAPIView):
    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    @transaction.atomic
    def post(self, request, slug, project_id, card_id):
        serializer = CardTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        card = (
            Issue.issue_objects.select_for_update(of=("self",))
            .select_related("project")
            .filter(pk=card_id, project_id=project_id, project__workspace__slug=slug, category=COACHING_CARD_CATEGORY)
            .first()
        )
        if card is None:
            return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)
        values = serializer.validated_data
        if card.state_id != values["stage_id"] or "sort_order" not in values:
            transition_coaching_card(card, values["stage_id"], request.user, values["reason"])
        if "sort_order" in values:
            card.sort_order = values["sort_order"]
            card.save(update_fields=["sort_order", "updated_at"])
        return Response(
            {
                "id": str(card.id),
                "stage_id": str(card.state_id),
                "state_id": str(card.state_id),
                "coaching_card_data": card.coaching_card_data,
                "roster_player_id": card.roster_player_id,
                "position_group": card.position_group,
            }
        )


class CoachingCardReviewCompleteEndpoint(BaseAPIView):
    user_role_access = True

    @transaction.atomic
    def post(self, request, slug, project_id, card_id):
        from plane.utils.player_access import player_roster_queryset

        card = (
            Issue.issue_objects.select_for_update(of=("self",))
            .select_related("project")
            .filter(pk=card_id, project_id=project_id, project__workspace__slug=slug, category=COACHING_CARD_CATEGORY)
            .first()
        )
        if card is None:
            return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)

        player = player_roster_queryset(request.user).filter(project_id=project_id, workspace__slug=slug).first()
        data = dict(card.coaching_card_data or {})
        restricted_user = has_user_role(request, self)
        recipient_ids = data.get("recipient_ids") or ([str(card.roster_player_id)] if card.roster_player_id else [])
        if player is None or str(player.id) not in recipient_ids:
            return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)
        if (
            data.get("card_type") == PLAY_CARD_TYPE
            and not PlaybookPublishedCard.objects.filter(
                issue=card,
                issue__is_draft=False,
                recipient=player,
                recipient_id=card.roster_player_id,
                recipient_user=request.user,
                publication__project_id=card.project_id,
                publication__deleted_at__isnull=True,
            ).exists()
        ):
            return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)

        if restricted_user:
            from plane.utils.player_activity_access import player_activities

            if not player_activities(request.user).filter(pk=card.pk).exists():
                return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)
            from plane.db.models import PlayerActivityProgress

            progress, _ = PlayerActivityProgress.objects.get_or_create(
                issue=card, project=card.project, user=request.user
            )
            progress.percent = 100
            progress.completed_at = progress.completed_at or timezone.now()
            progress.save()

        # Personal completion and the board's shared review must be recorded in
        # the same transaction, including for User-role players.
        review = dict(data.get("review") or {})
        viewed_by = dict(review.get("viewed_by") or {})
        viewed_by.setdefault(str(player.id), timezone.now().isoformat())
        review["viewed_by"] = viewed_by
        data["review"] = review
        data["recipient_ids"] = recipient_ids
        card.coaching_card_data = data
        card.save(update_fields=["coaching_card_data", "updated_at"], disable_auto_set_user=True)
        # Legacy programs without a sport have no coaching lifecycle to advance.
        if (card.project.sport or "").strip():
            advance_card_after_review(card, timezone.now())
        response_review = _player_review_response(card.coaching_card_data, player.id, recipient_ids)
        if restricted_user:
            response_review = {
                "assigned_at": response_review.get("assigned_at"),
                "deadline_at": response_review.get("deadline_at"),
                "viewed_at": progress.completed_at.isoformat(),
                "recipient_count": 1,
                "viewed_count": 1,
            }
        return Response(
            {
                "id": str(card.id),
                "stage_id": str(card.state_id),
                "review": response_review,
            }
        )


class CoachingCardStageHistoryEndpoint(BaseAPIView):
    user_role_readonly = True

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST])
    def get(self, request, slug, project_id, card_id):
        if not Issue.issue_objects.filter(
            pk=card_id, project_id=project_id, project__workspace__slug=slug, category=COACHING_CARD_CATEGORY
        ).exists():
            return Response({"detail": "Coaching card not found."}, status=status.HTTP_404_NOT_FOUND)
        history = CardStageHistory.objects.filter(issue_id=card_id).values(
            "id",
            "from_stage_id",
            "from_stage_name",
            "to_stage_id",
            "to_stage_name",
            "changed_by_id",
            "changed_at",
            "reason",
        )
        return Response(list(history))
