import json
from pathlib import Path

from plane.db.models import TeamSeasonStaff, WorkspaceMember
from plane.db.models.project import ROLE


_COACH_ROLES = (ROLE.ADMIN.value, ROLE.MEMBER.value)
_SPORT_PRESETS = json.loads(Path(__file__).with_name("playbook-sports.json").read_text(encoding="utf-8"))


def can_author_playbook_drafts(user, project):
    if not user.is_authenticated or not user.is_active or user.is_bot or project.archived_at:
        return False
    # A role permits editing, but only the explicit staff assignment identifies a coach.
    return (
        WorkspaceMember.objects.filter(
            workspace_id=project.workspace_id, member=user, is_active=True, role__in=_COACH_ROLES
        ).exists()
        and TeamSeasonStaff.objects.filter(
            assignment="coach",
            season__project=project,
            season__team__workspace_id=project.workspace_id,
            season__team__deleted_at__isnull=True,
            membership__project=project,
            membership__workspace_id=project.workspace_id,
            membership__member=user,
            membership__is_active=True,
            membership__deleted_at__isnull=True,
            membership__role__in=_COACH_ROLES,
        ).exists()
    )


def is_playbook_program_admin(user, project):
    return project.project_projectmember.filter(
        member=user, is_active=True, deleted_at__isnull=True, role=ROLE.ADMIN.value
    ).exists()


def can_edit_saved_play(user, entry):
    # The caller must first establish the explicit Coach assignment.
    return entry.page.owned_by_id == user.pk or is_playbook_program_admin(user, entry.project)


def playbook_form_config(sport):
    sport = (sport or "").strip()
    preset_id = sport.casefold()
    if preset_id in _SPORT_PRESETS:
        return {"sport": sport, "preset": preset_id, **_SPORT_PRESETS[preset_id]}
    return {"sport": sport or None, "preset": "neutral", "units": [], "positions": [], "labels": []}
