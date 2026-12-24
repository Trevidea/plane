from rest_framework import serializers
from datetime import timedelta
from django.db import transaction
from django.db.models import Q
from django.utils.dateparse import parse_datetime
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from plane.db.models import CardStageHistory, PlaybookPublishedCard, Project, State
from plane.utils.coaching_card import PLAY_CARD_TYPE
from plane.utils.coaching_card_stages import build_stage_config, review_stage_ids, validate_stage_transition
from plane.utils.playbook import can_author_playbook_drafts


DEFAULT_COACHING_NAMES = (
    "Identify",
    "To Review",
    "Action Required",
    "In Progress",
    "Verified",
)


def default_project_state_definitions(project):
    """Create visible coaching defaults for sport programs, preserving legacy defaults otherwise."""
    if not project.sport:
        names = ("Backlog", "Todo", "In Progress", "Done")
        groups = ("backlog", "unstarted", "started", "completed")
        colors = ("#60646C", "#60646C", "#F59E0B", "#46A758")
        first_sequence = 15000
    else:
        names = DEFAULT_COACHING_NAMES
        groups = ("backlog", "unstarted", "started", "started", "completed")
        colors = tuple(
            "#46A758" if group == "completed" else "#F59E0B" if group == "started" else "#60646C" for group in groups
        )
        first_sequence = 5000

    states = [
        {
            "name": name,
            "color": colors[index],
            "sequence": first_sequence + index * 10000,
            "group": groups[index],
            "default": index == 0,
            "lifecycle_role": ("identified", "assigned", "reviewed", "practice", "verified")[index]
            if project.sport
            else "",
        }
        for index, name in enumerate(names)
    ]
    states.append(
        {
            "name": "Closed" if project.sport else "Cancelled",
            "color": "#9AA4BC",
            "sequence": first_sequence + len(names) * 10000,
            "group": "cancelled",
            "default": False,
            "lifecycle_role": "closed" if project.sport else "",
        }
    )
    return states


@transaction.atomic
def ensure_project_card_states(project, actor=None):
    """Initialize an empty program only during an explicit card-creation write."""
    Project.objects.select_for_update().get(pk=project.pk)
    if State.objects.filter(project=project, is_triage=False, deleted_at__isnull=True).exists():
        return
    State.objects.bulk_create(
        [
            State(project=project, workspace_id=project.workspace_id, created_by=actor, **definition)
            for definition in default_project_state_definitions(project)
        ]
    )


def get_project_card_stage_config(project):
    if not (project.sport or "").strip():
        raise serializers.ValidationError({"sport": ["The program needs a sport for coaching stages."]})

    states = list(
        State.objects.filter(project=project, is_triage=False, deleted_at__isnull=True)
        .filter(~Q(group="cancelled") | Q(lifecycle_role="closed"))
        .order_by("sequence", "id")
    )
    try:
        return build_stage_config(
            project.sport,
            [
                {
                    "id": state.id,
                    "name": state.name,
                    "sequence": state.sequence,
                    "group": state.group,
                    "lifecycle_role": state.lifecycle_role,
                }
                for state in states
            ],
        )
    except ValueError as exc:
        raise serializers.ValidationError({"stages": [str(exc)]}) from exc


@transaction.atomic
def transition_coaching_card(card, target_stage_id, actor, reason="", *, competition_film=None):
    config = get_project_card_stage_config(card.project)
    data = dict(card.coaching_card_data or {})
    recipient_ids = data.get("recipient_ids") or ([data["player"]["id"]] if data.get("player") else [])
    if data.get("card_type") == PLAY_CARD_TYPE:
        if card.archived_at:
            raise serializers.ValidationError({"stage_id": "Archived Play cards cannot be moved."})
        if actor is not None and not can_author_playbook_drafts(actor, card.project):
            raise PermissionDenied("Only program staff with Playbook access can move a Play card.")
        roles = {stage["id"]: stage["lifecycle_role"] for stage in config["stages"]}
        move = (roles.get(str(card.state_id)), roles.get(str(target_stage_id)))
        allowed = {("reviewed", "practice"), ("practice", "verified")} if actor else {("assigned", "reviewed")}
        if move not in allowed:
            raise serializers.ValidationError({"stage_id": "This Play card cannot move to that stage."})
        if move == ("practice", "verified") and not competition_film:
            raise serializers.ValidationError(
                {"stage_id": "Open Play assignments and select competition film to verify this play."}
            )
    else:
        try:
            validate_stage_transition(config, card.state_id, target_stage_id, recipient_ids, reason, actor is None)
        except ValueError as exc:
            field = "reason" if "reason is required" in str(exc) else "stage_id"
            raise serializers.ValidationError({field: [str(exc)]}) from exc

    target = State.objects.filter(project=card.project, pk=target_stage_id, is_triage=False).first()
    if target is None:
        raise serializers.ValidationError({"stage_id": ["The stage is not in this sport's board."]})

    previous = card.state
    previous_name = next(stage["name"] for stage in config["stages"] if stage["id"] == str(previous.id))
    target_name = next(stage["name"] for stage in config["stages"] if stage["id"] == str(target.id))
    data["stage_id"] = str(target.id)
    review_stages = review_stage_ids(config)
    if review_stages and str(target.id) == review_stages[0] and recipient_ids:
        assigned_at = timezone.now()
        data["review"] = {
            "assigned_at": assigned_at.isoformat(),
            "deadline_at": (assigned_at + timedelta(days=3)).isoformat(),
            "viewed_by": {},
        }
    elif str(target.id) == config["initial_stage_id"]:
        data["recipient_ids"] = []
        data["recipients"] = []
        data["player"] = None
        data["position_group"] = None
        data.pop("roster_group", None)
        data.pop("recipient_groups", None)
        data["review"] = {"assigned_at": None, "deadline_at": None, "viewed_by": {}}
        card.roster_player = None
        card.position_group = None
    card.state = target
    card.coaching_card_data = data
    card.updated_by = actor
    # Automated transitions have no request user; never overwrite the author.
    card.save(
        update_fields=[
            "state",
            "completed_at",
            "coaching_card_data",
            "roster_player",
            "position_group",
            "updated_by",
            "updated_at",
        ],
        disable_auto_set_user=True,
    )
    change = CardStageHistory.objects.create(
        issue=card,
        from_stage_id=previous.id,
        from_stage_name=previous_name,
        to_stage_id=target.id,
        to_stage_name=target_name,
        changed_by=actor,
        reason=reason.strip(),
    )
    if data.get("card_type") == PLAY_CARD_TYPE and target.lifecycle_role == "verified":
        PlaybookPublishedCard.objects.filter(issue=card).update(
            verified_at=change.changed_at, competition_film=competition_film
        )
    return card


def advance_card_after_review(card, now):
    """Advance only an assigned broadcast card whose viewers or deadline satisfy review."""
    data = dict(card.coaching_card_data or {})
    recipient_ids = data.get("recipient_ids") or []
    review = dict(data.get("review") or {})
    config = get_project_card_stage_config(card.project)
    review_stages = review_stage_ids(config)
    if not review_stages or str(card.state_id) != review_stages[0] or not recipient_ids:
        return False

    viewed_by = review.get("viewed_by") or {}
    all_viewed = all(player_id in viewed_by for player_id in recipient_ids)
    if data.get("card_type") == PLAY_CARD_TYPE and not all_viewed:
        return False
    deadline_at = review.get("deadline_at")
    deadline = parse_datetime(deadline_at) if deadline_at else None
    if not all_viewed and (deadline is None or deadline > now):
        return False

    review["completed_at"] = now.isoformat()
    review["completion_reason"] = "all_viewed" if all_viewed else "three_day_timeout"
    data["review"] = review
    card.coaching_card_data = data
    transition_coaching_card(card, review_stages[1], None)
    return True
