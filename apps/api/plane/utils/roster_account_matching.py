import re

from django.db.models import Case, CharField, Exists, Func, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce, Lower, Trim
from rest_framework.exceptions import PermissionDenied, ValidationError

from plane.db.models import PlayerRegistrationRequest, ProjectMember, RosterEvent, RosterPlayer, User, WorkspaceMember
from plane.db.models.project import ProjectNetwork
from plane.utils.player_registration import can_manage_registration

MATCH_LIMIT = 10
SIMILAR_SURNAME_MAX_LENGTH = 64


def _similar_name_pattern(name):
    leading_names, separator, surname = name.rpartition(" ")
    if not separator or len(surname) > SIMILAR_SURNAME_MAX_LENGTH or not any(map(str.isalpha, surname)):
        return None

    # Keep every input character literal. Only the one edited letter can vary.
    letter = "[[:alpha:]]"
    edits = {re.escape(surname[:i]) + letter + re.escape(surname[i:]) for i in range(len(surname) + 1)}
    for i, character in enumerate(surname):
        if character.isalpha():
            before, after = re.escape(surname[:i]), re.escape(surname[i + 1 :])
            edits.update((before + after, before + letter + after))
    return rf"\A{re.escape(leading_names)} (?:{'|'.join(sorted(edits))})\Z"


def _eligible_accounts_and_prior_roster(project):
    roster = RosterPlayer.objects.filter(
        workspace_id=project.workspace_id,
        project__workspace_id=project.workspace_id,
        project__deleted_at__isnull=True,
        user_id=OuterRef("pk"),
    )
    prior = roster.exclude(project_id=project.pk).filter(status__in=("active", "injured", "inactive", "removed"))
    membership = WorkspaceMember.objects.filter(
        workspace_id=project.workspace_id, member_id=OuterRef("pk"), is_active=True, role__in=(1, 5)
    )
    revoked = ProjectMember.all_objects.filter(project=project, member_id=OuterRef("pk")).filter(
        Q(is_active=False) | Q(deleted_at__isnull=False)
    )
    pending_claim = PlayerRegistrationRequest.objects.filter(
        project=project, user_id=OuterRef("pk"), approved_at__isnull=True, roster_player__deleted_at__isnull=True
    )
    candidates = (
        User.objects.filter(is_active=True, is_bot=False, email__isnull=False)
        .exclude(email="")
        .filter(
            Exists(membership),
            ~Exists(roster.filter(project=project)),
            ~Exists(revoked),
            ~Exists(pending_claim),
        )
    )
    return candidates, prior


def _visible_previous_roster(project, prior, actor):
    permitted_projects = ProjectMember.objects.filter(member=actor, is_active=True)
    admin_scope = WorkspaceMember.objects.filter(workspace=project.workspace, member=actor, is_active=True, role=20)
    return prior.filter(
        Q(project__network=ProjectNetwork.PUBLIC.value)
        | Q(project_id__in=permitted_projects.values("project_id"))
        | Exists(admin_scope)
    ).order_by("-project__created_at", "pk")


def returning_account_candidates(project, name, graduation_year, *, previous_program_for=None, include_similar=False):
    name = " ".join((name or "").split())
    graduation_year = (graduation_year or "").strip()
    if not name or not re.fullmatch(r"[0-9]{4}", graduation_year):
        return User.objects.none()

    # Only previously linked roster records provide evidence of a graduation year.
    candidates, prior = _eligible_accounts_and_prior_roster(project)
    prior = prior.alias(
        match_name=Lower(
            Trim(
                Func(
                    "player_name",
                    Value(r"\s+"),
                    Value(" "),
                    Value("g"),
                    function="regexp_replace",
                    output_field=CharField(),
                )
            )
        ),
        graduation_year=Trim("class_year"),
    ).filter(graduation_year=graduation_year)
    exact_name = Q(match_name=Lower(Value(name)))
    exact_prior = prior.filter(exact_name)
    if previous_program_for is None:
        return candidates.filter(Exists(exact_prior))

    visible_prior = _visible_previous_roster(project, prior, previous_program_for)
    visible_exact = visible_prior.filter(exact_name)
    if not include_similar:
        return candidates.filter(Exists(exact_prior)).annotate(
            previous_program=Subquery(visible_exact.values("project__name")[:1])
        )

    pattern = _similar_name_pattern(name)
    visible_similar = visible_prior.filter(match_name__iregex=pattern) if pattern else prior.none()
    return candidates.filter(Exists(exact_prior) | Exists(visible_similar)).annotate(
        match_type=Case(When(Exists(exact_prior), then=Value("exact")), default=Value("similar")),
        player_name=Case(
            When(match_type="exact", then=Coalesce(Subquery(visible_exact.values("player_name")[:1]), Value(name))),
            default=Subquery(visible_similar.values("player_name")[:1]),
        ),
        previous_program=Case(
            When(match_type="exact", then=Subquery(visible_exact.values("project__name")[:1])),
            default=Subquery(visible_similar.values("project__name")[:1]),
        ),
    )


def _held_link(project):
    return RosterEvent.objects.filter(
        project=project,
        action="account_link_revoked",
        previous_account_id=OuterRef("pk"),
        roster_player__account_link_held=True,
        roster_player__deleted_at__isnull=True,
    )


def returning_account_email_candidates(project, login_email, actor):
    candidates, prior = _eligible_accounts_and_prior_roster(project)
    visible_prior = _visible_previous_roster(project, prior, actor)
    existing_contact = RosterPlayer.objects.filter(project=project, email__iexact=login_email)
    return candidates.filter(
        Exists(visible_prior), ~Exists(existing_contact), ~Exists(_held_link(project)), email__iexact=login_email
    ).annotate(
        player_name=Subquery(visible_prior.values("player_name")[:1]),
        previous_program=Subquery(visible_prior.values("project__name")[:1]),
        match_type=Value("email"),
    )


def returning_invitation_accounts(player):
    if (
        player.user_id
        or not player.email
        or player.account_link_held
        or player.status not in ("active", "injured")
        or player.project.archived_at
        or player.project.deleted_at
        or player.workspace_id != player.project.workspace_id
        or player.project.workspace.deleted_at
        or PlayerRegistrationRequest.objects.filter(roster_player=player, approved_at__isnull=True).exists()
    ):
        return User.objects.none()
    candidates, prior = _eligible_accounts_and_prior_roster(player.project)
    return candidates.filter(Exists(prior), ~Exists(_held_link(player.project)), email__iexact=player.email)


def lock_confirmed_returning_account(
    project, actor, account_id, *, name, graduation_year, roster_email, match_type=None
):
    """The caller holds the workspace and project locks for the roster save."""
    if not can_manage_registration(actor, project):
        raise PermissionDenied("Roster and workspace invitation permissions are required.")

    require_similar = match_type == "similar"
    if match_type == "email":
        if not roster_email:
            raise ValidationError({"email": "Enter the selected account's login email."})
        candidates = returning_account_email_candidates(project, roster_email, actor)
    else:
        candidates = returning_account_candidates(
            project,
            name,
            graduation_year,
            previous_program_for=actor if require_similar else None,
            include_similar=require_similar,
        )
    candidates = candidates.filter(pk=account_id)
    account = candidates.select_for_update(of=("self",)).first()
    if account is not None and require_similar:
        candidates = candidates.filter(match_type="similar")
    if account is None or not candidates.exists():
        match_fields = "login email" if match_type == "email" else "name and graduation year"
        raise ValidationError({"existing_account_id": f"No longer a match. Check the {match_fields}, then retry."})
    if roster_email and roster_email.casefold() != account.email.strip().casefold():
        raise ValidationError({"email": "Use the selected account's email or leave the roster email blank."})
    return account


def attach_confirmed_returning_account(player, actor, *, audit=True):
    from plane.db.models import RosterNoticeKind
    from plane.utils.roster_lifecycle import event
    from plane.utils.roster_notices import notify_player

    ProjectMember.objects.get_or_create(project=player.project, member_id=player.user_id, defaults={"role": 1})
    if audit:
        event(player, actor, "account_linked")
    notify_player(player, RosterNoticeKind.TEAM_ADDED, player.pk)
