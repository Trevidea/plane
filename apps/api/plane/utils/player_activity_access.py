"""Explicit assignments and privacy-safe player activity responses."""

import hashlib
import json

from django.db.models import F, Q
from django.utils.html import strip_tags

from plane.db.models import (
    Issue,
    IssueAssignee,
    IssueComment,
    PlayerActivityProgress,
    Project,
    ProjectMember,
    RosterPlayer,
    WorkspaceMember,
)
from plane.utils.coaching_card import PLAY_CARD_TYPE
from plane.utils.coaching_card_clips import normalize_card_clips
from plane.utils.player_access import player_card_roster_queryset, player_roster_queryset
from plane.utils.player_card_annotations import player_clip_drawings


def player_programs(user):
    if not user.is_active or user.is_bot:
        return Project.objects.none()
    active_workspaces = WorkspaceMember.objects.filter(member=user, is_active=True).values("workspace_id")
    roster = RosterPlayer.objects.filter(
        user=user, status__in=["active", "injured"], workspace_id__in=active_workspaces
    ).values("project_id")
    joined = ProjectMember.objects.filter(member=user, is_active=True, workspace_id__in=active_workspaces).values(
        "project_id"
    )
    excluded = RosterPlayer.objects.filter(user=user, status__in=["inactive", "removed", "pending"]).values(
        "project_id"
    )
    return (
        Project.objects.exclude(pk__in=excluded)
        .filter(
            Q(pk__in=roster) | Q(pk__in=joined),
            workspace_id__in=active_workspaces,
            archived_at__isnull=True,
            workspace__deleted_at__isnull=True,
        )
        .select_related("workspace")
        .distinct()
    )


def player_activities(user, *, writable=False):
    programs = player_programs(user)
    assigned = Q(pk__in=IssueAssignee.objects.filter(assignee=user).values("issue_id"), project_id__in=programs) & ~Q(
        category="Coaching Card"
    )
    legacy_recipients = Q(coaching_card_data__recipient_ids__isnull=True) | Q(coaching_card_data__recipient_ids=None)

    roster = player_roster_queryset(user) if writable else player_card_roster_queryset(user)
    for player in roster:
        assigned |= Q(project_id=player.project_id, category="Coaching Card") & (
            (Q(roster_player=player) & legacy_recipients)
            | Q(coaching_card_data__recipient_ids__contains=[str(player.id)])
        )
    # Only the roster scopes above can include an archived program, and only for assigned cards.
    issues = Issue.issue_objects.all() if writable else Issue.issue_objects.including_archived_projects()
    is_play = Q(coaching_card_data__card_type=PLAY_CARD_TYPE)
    ordinary_activity = Q(published_play__isnull=True) & (~is_play | Q(coaching_card_data__card_type__isnull=True))
    published_for_user = Q(
        published_play__recipient_id=F("roster_player_id"),
        published_play__recipient__user=user,
        published_play__recipient_user=user,
        published_play__publication__project_id=F("project_id"),
        published_play__publication__deleted_at__isnull=True,
        is_draft=False,
    )
    return (
        issues.filter(assigned)
        .filter(ordinary_activity | published_for_user)
        .select_related("project__workspace", "state")
        .distinct()
    )


def progress_data(progress):
    return {
        "percent": progress.percent if progress else 0,
        "note": progress.note if progress else "",
        "completed_at": progress.completed_at.isoformat() if progress and progress.completed_at else None,
    }


def media_references(issue):
    data = issue.coaching_card_data or {}
    references = [data.get("source_media")]
    references.extend(
        clip.get("source_media") for playlist in data.get("playlists", []) for clip in playlist.get("clips", [])
    )
    return {
        (str(value["package_id"]), str(value["artifact_id"]))
        for value in references
        if isinstance(value, dict) and value.get("package_id") and value.get("artifact_id")
    }


def clip_media_reference(data, clip):
    source = data.get("source_media") or {}
    return clip.get("source_media") or (source if source.get("artifact_id") == clip.get("id") else None)


def activity_data(issue, user, *, card_data=None, clip_thumbnail=None):
    data = card_data if card_data is not None else issue.coaching_card_data or {}
    base = f"/api/player/workspaces/{issue.project.workspace.slug}/projects/{issue.project_id}/activities/{issue.id}/"
    clips = []
    drawing_budget = {}
    playlists = data.get("playlists") or []
    if not playlists and data.get("primary_clip"):
        primary = data["primary_clip"]
        playlists = [
            {
                "id": primary.get("playlist_id") or "original",
                "clips": [
                    {
                        **primary,
                        "id": primary.get("clip_id"),
                        "title": (data.get("summary") or {}).get("primary_clip_title") or "Clip",
                    }
                ],
            }
        ]
    original_playlists = playlists
    playlists = normalize_card_clips({**data, "playlists": playlists})["playlists"]
    for playlist_index, playlist in enumerate(playlists):
        for index, clip in enumerate(playlist.get("clips", [])):
            original_clips = (
                original_playlists[playlist_index].get("clips", []) if playlist_index < len(original_playlists) else []
            )
            wire = original_clips[index] if index < len(original_clips) else data.get("primary_clip") or {}
            media = clip_media_reference(data, clip)
            source = clip.get("source_url") or ""
            if media and media.get("package_id") and media.get("artifact_id"):
                from urllib.parse import quote

                source = (
                    base
                    + "media/"
                    + quote(str(media["package_id"]), safe="")
                    + "/"
                    + quote(str(media["artifact_id"]), safe="")
                    + "/"
                )
                # Keep hidden source changes visible to the player's stale-media check.
                identity = [clip.get("source_url") or None, media.get("package_id"), media.get("artifact_id")]
                revision = hashlib.sha256(
                    json.dumps(identity, separators=(",", ":"), ensure_ascii=False).encode()
                ).hexdigest()
                source += "?source_revision=" + revision
                from plane.utils.player_media import is_hls_reference

                if is_hls_reference(issue.project_id, str(media["package_id"]), str(media["artifact_id"])):
                    # A fragment selects the HLS player without exposing a generic
                    # media-library URL or changing the authenticated request path.
                    source += "#video.m3u8"
            clips.append(
                {
                    "key": str(wire.get("association_id") or clip.get("id") or index),
                    "title": clip.get("title") or "Clip",
                    "sourceUrl": source,
                    "startSeconds": clip.get("start_seconds") or 0,
                    "endSeconds": clip.get("end_seconds"),
                    "durationSeconds": clip.get("duration_seconds"),
                    "playbackMode": clip.get("playback_mode"),
                    "sourceStartSeconds": clip.get("source_start_seconds"),
                    "playlistStartSeconds": clip.get("playlist_start_seconds"),
                    "playlistDurationSeconds": clip.get("playlist_duration_seconds"),
                    "annotations": player_clip_drawings(clip, media, drawing_budget),
                }
            )
            if clip_thumbnail is not None:
                clips[-1]["thumbnail"] = clip_thumbnail(clip, media)
    progress = PlayerActivityProgress.objects.filter(issue=issue, user=user).first()
    return {
        "id": str(issue.id),
        "name": issue.name,
        "category": issue.category,
        "description": strip_tags(issue.description_html or ""),
        "feedback": data.get("feedback") or "",
        "clips": clips,
        "project": {
            "id": str(issue.project_id),
            "name": issue.project.name,
            "workspace_slug": issue.project.workspace.slug,
        },
        "state": {"id": str(issue.state_id), "name": issue.state.name} if issue.state_id else None,
        "target_date": issue.target_date,
        "progress": progress_data(progress),
    }


def visible_comments(issue, user):
    # Player comments and coach-shared feedback only: internal notes stay internal.
    staff = ProjectMember.objects.filter(
        project=issue.project,
        is_active=True,
        role__in=[15, 20],
        member_id__in=WorkspaceMember.objects.filter(
            workspace=issue.workspace, is_active=True, role__in=[15, 20]
        ).values("member_id"),
    ).values("member_id")
    return (
        IssueComment.objects.filter(issue=issue)
        .filter(Q(actor=user) | Q(actor_id__in=staff, access="EXTERNAL"))
        .select_related("actor")
        .order_by("created_at", "id")
    )


def comment_data(comment, user):
    return {
        "id": str(comment.id),
        "text": comment.comment_stripped,
        "author": comment.actor.display_name if comment.actor else "Coach",
        "is_own": comment.actor_id == user.id,
        "created_at": comment.created_at.isoformat(),
    }
