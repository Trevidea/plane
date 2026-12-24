import json
from pathlib import Path

from plane.db.models import WorkspaceMember
from plane.db.models.project import ROLE


_PLAYBOOK_STAFF_ROLES = (ROLE.ADMIN.value, ROLE.MEMBER.value)
_SPORT_PRESETS = json.loads(Path(__file__).with_name("playbook-sports.json").read_text(encoding="utf-8"))
PLAY_STAGES = {"assigned": "shared", "reviewed": "studied", "practice": "practiced", "verified": "competition"}


def play_stage(role, has_evidence):
    if role == "verified" and not has_evidence:
        return "legacy_verified"
    return PLAY_STAGES.get(role, "unavailable")


def can_author_playbook_drafts(user, project):
    if not user.is_authenticated or not user.is_active or user.is_bot or project.archived_at or project.deleted_at:
        return False
    return (
        WorkspaceMember.objects.filter(
            workspace_id=project.workspace_id,
            workspace__deleted_at__isnull=True,
            member=user,
            is_active=True,
            role__in=_PLAYBOOK_STAFF_ROLES,
        ).exists()
        and project.project_projectmember.filter(
            workspace_id=project.workspace_id,
            member=user,
            is_active=True,
            deleted_at__isnull=True,
            role__in=_PLAYBOOK_STAFF_ROLES,
        ).exists()
    )


def is_playbook_program_admin(user, project):
    return project.project_projectmember.filter(
        member=user, is_active=True, deleted_at__isnull=True, role=ROLE.ADMIN.value
    ).exists()


def can_edit_saved_play(user, entry):
    # The caller must first establish Playbook access.
    return entry.page.owned_by_id == user.pk or is_playbook_program_admin(user, entry.project)


def playbook_form_config(sport):
    sport = (sport or "").strip()
    preset_id = sport.casefold()
    if preset_id in _SPORT_PRESETS:
        return {"sport": sport, "preset": preset_id, **_SPORT_PRESETS[preset_id]}
    return {"sport": sport or None, "preset": "neutral", "units": [], "positions": [], "labels": []}
