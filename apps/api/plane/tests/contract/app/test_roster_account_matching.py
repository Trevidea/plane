from datetime import timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from django.core import mail
from django.core.mail.backends.locmem import EmailBackend
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import (
    Issue,
    PlayerRegistrationRequest,
    Project,
    ProjectMember,
    ReturningPlayerInvitationDelivery,
    RosterEvent,
    RosterNotice,
    RosterNoticeKind,
    RosterPlayer,
    User,
    Workspace,
    WorkspaceMember,
    WorkspaceMemberInvite,
)

NAME = "Jordan Lee"
YEAR = "2027"


@pytest.fixture
def programs(workspace, create_user):
    prior = Project.objects.create(
        workspace=workspace, name="Football 2025-2026", identifier="OLD", archived_at=timezone.now()
    )
    target = Project.objects.create(workspace=workspace, name="Football 2026-2027", identifier="NEW")
    ProjectMember.objects.create(project=target, member=create_user, role=20)
    root = f"/api/workspaces/{workspace.slug}/projects/{target.pk}/roster/"
    return prior, target, root


def returning(program, email, *, name=NAME, year=YEAR, role=1, jersey=None):
    user = User.objects.create(username=email, email=email)
    WorkspaceMember.objects.create(workspace=program.workspace, member=user, role=role)
    row = RosterPlayer.objects.create(
        project=program, user=user, player_name=name, class_year=year, jersey_number=jersey
    )
    return user, row


def lookup(client, root, name=NAME, year=YEAR, **options):
    return client.post(
        root + "account-matches/", {"player_name": name, "graduation_year": year, **options}, format="json"
    )


def add(client, root, user, *, name=NAME, year=YEAR, email="", **options):
    return client.post(
        root,
        {"player_name": name, "class_year": year, "existing_account_id": str(user.pk), "email": email, **options},
        format="json",
    )


@pytest.mark.django_db
def test_confirmed_returning_player_reuses_account_and_emails_program_addition(
    session_client, programs, create_user, django_capture_on_commit_callbacks
):
    prior, target, root = programs
    player, old_roster = returning(prior, "jordan@example.test", name=" Jordan\t  Lee ", jersey="12")
    old_tag = Issue.objects.create(project=prior, name="Old match", description={"roster_id": str(old_roster.pk)})
    card = Issue.objects.create(
        project=prior,
        name="Old card",
        category="Coaching Card",
        roster_player=old_roster,
        coaching_card_data={"recipient_ids": [str(old_roster.pk)]},
    )
    result = lookup(session_client, root, name="jordan lee")
    assert result.status_code == 200, result.data
    assert result.json() == {"results": [{"id": str(player.pk), "email": player.email}], "has_more": False}
    assert "no-store" in result.headers["Cache-Control"]
    with (
        patch("plane.app.serializers.roster.attach_imported_roster_member") as invite,
        patch("celery.app.task.Task.apply_async", autospec=True) as publish,
        django_capture_on_commit_callbacks(execute=True),
    ):
        created = add(session_client, root, player)
        assert publish.call_count == 0
        assert created.status_code == 201, created.data
        invite.assert_not_called()
        assert add(session_client, root, player).status_code == 400
    roster = RosterPlayer.objects.get(project=target, user=player)
    publish.assert_called_once()
    assert publish.call_args.args[0].name == "plane.bgtasks.workspace_invitation_task.roster_program_added_email"
    assert publish.call_args.kwargs["args"] == (str(roster.pk), str(player.pk))
    assert roster.pk != old_roster.pk
    assert roster.email == ""  # The login email and optional roster contact are independent.
    assert created.data["account_status"] == "linked"
    assert "existing_account_id" not in created.data
    assert ProjectMember.objects.get(project=target, member=player).role == 1
    assert RosterEvent.objects.filter(roster_player=roster, actor=create_user, action="account_linked").exists()
    assert not PlayerRegistrationRequest.objects.filter(project=target).exists()
    assert not WorkspaceMemberInvite.objects.filter(workspace=target.workspace).exists()
    assert User.objects.filter(email=player.email).count() == 1
    assert WorkspaceMember.objects.filter(workspace=target.workspace, member=player).count() == 1
    assert RosterPlayer.objects.filter(project=target, user=player).count() == 1
    assert RosterPlayer.objects.get(pk=old_roster.pk).user_id == player.pk
    assert Issue.objects.get(pk=old_tag.pk).description == {"roster_id": str(old_roster.pk)}
    assert Issue.objects.get(pk=card.pk).roster_player_id == old_roster.pk
    player_client = APIClient()
    player_client.force_authenticate(player)
    assert str(target.pk) in {p["id"] for p in player_client.get("/api/player/programs/").json()["results"]}
    notices = player_client.get("/api/player/roster-notices/").json()["results"]
    assert [(notice["kind"], notice["program_id"]) for notice in notices] == [("team_added", str(target.pk))]


@pytest.mark.django_db
def test_program_addition_email_uses_login_email_and_skips_removed_player(session_client, programs):
    from plane.bgtasks.workspace_invitation_task import roster_program_added_email

    prior, target, root = programs
    player, _ = returning(prior, "player@example.test")
    assert add(session_client, root, player).status_code == 201
    roster = RosterPlayer.objects.get(project=target, user=player)
    with patch(
        "plane.bgtasks.workspace_invitation_task._email_connection",
        return_value=(EmailBackend(), "coaching@example.test"),
    ):
        roster_program_added_email.run(str(roster.pk), str(player.pk))
        assert len(mail.outbox) == 1
        email = mail.outbox[0]
        assert email.to == [player.email]
        assert target.name in email.subject
        assert target.workspace.name in email.body
        assert "sign in with your existing account" in email.body
        roster.status = "removed"
        roster.save(update_fields=["status"])
        roster_program_added_email.run(str(roster.pk), str(player.pk))
        assert len(mail.outbox) == 1


@pytest.mark.django_db
@pytest.mark.parametrize("save", ["add", "edit", "change-email"])
@override_settings(
    PLAYER_APP_API_URL="https://player.fixture.test",
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
def test_returning_roster_email_requires_coach_approval_after_sign_in(
    session_client, programs, create_user, django_capture_on_commit_callbacks, save
):
    from plane.bgtasks import workspace_invitation_task

    prior, target, root = programs
    player, _ = returning(prior, "returning@example.test")
    password = "Fixture-player-password-827!"
    player.set_password(password)
    player.save(update_fields=["password"])
    other = Project.objects.create(workspace=target.workspace, name="Basketball", identifier="BB")
    unrelated = RosterPlayer.objects.create(project=other, player_name=NAME, email=player.email)
    old_invite = WorkspaceMemberInvite.objects.create(
        workspace=target.workspace, email=player.email, role=1, accepted=True, responded_at=timezone.now()
    )
    existing = (
        RosterPlayer.objects.create(project=target, player_name=NAME, email=player.email if save == "edit" else "")
        if save != "add"
        else None
    )

    with (
        patch("celery.app.task.Task.apply_async", autospec=True) as publish,
        django_capture_on_commit_callbacks(execute=True),
    ):
        if existing:
            response = session_client.patch(f"{root}{existing.pk}/", {"email": player.email}, format="json")
            assert response.status_code == 200, response.data
            assert response.json()["id"] == str(existing.pk)
        else:
            response = session_client.post(root, {"player_name": NAME, "email": player.email}, format="json")
            assert response.status_code == 201, response.data
    roster = RosterPlayer.objects.get(pk=response.data["id"])
    assert response.data["account_status"] == "invitation_pending"
    assert response.data["invitation_delivery"]["status"] == "queued"
    assert roster.user_id is None
    assert not ProjectMember.objects.filter(project=target, member=player).exists()
    deliveries = [
        call
        for call in publish.call_args_list
        if call.args[0].name == "plane.bgtasks.workspace_invitation_task.roster_returning_player_invitation"
    ]
    assert len(deliveries) == 1
    with patch.object(
        workspace_invitation_task, "_email_connection", return_value=(EmailBackend(), "coach@example.test")
    ):
        original_message_count = len(getattr(mail, "outbox", []))
        deliveries[0].args[0].run(*deliveries[0].kwargs["args"])
        deliveries[0].args[0].run(*deliveries[0].kwargs["args"])
        assert len(mail.outbox) == original_message_count + 1
    details = session_client.get(f"{root}{roster.pk}/").json()
    assert details["account_status"] == "invitation_pending"
    assert details["invitation_delivery"]["status"] == "accepted"
    email = mail.outbox[-1]
    assert email.to == [player.email]
    assert target.name in email.subject
    assert "already have a Kanavio Player account" in email.body
    assert "Sign in and request access" in email.alternatives[0][0]
    link = next(line for line in email.body.splitlines() if line.startswith("https://"))
    ticket = parse_qs(urlsplit(link).fragment)["token"][0]

    client = APIClient()
    preview = client.post("/api/player/invitations/preview/", {"token": ticket}, format="json")
    assert preview.status_code == 200, preview.content
    assert preview.json()["account_exists"] is True
    assert preview.json()["program_name"] == target.name
    accept_url = "/auth/player-invitation/accept/"
    other_account = APIClient()
    other_account.force_login(create_user)
    assert other_account.post(accept_url, {"token": ticket, "password": password}).status_code == 400
    rejected = client.post(accept_url, {"token": ticket, "password": "incorrect", "browser": "1"})
    assert rejected.status_code == 400
    assert rejected.headers["Content-Type"].startswith("text/html")
    assert rejected.headers["Cache-Control"] == "private, no-store"
    assert b"The password did not match this account." in rejected.content
    assert b'id="invitation-form"' in rejected.content
    assert b'value="incorrect"' not in rejected.content
    assert not ProjectMember.objects.filter(project=target, member=player).exists()
    response = client.post(accept_url, {"token": ticket, "password": password, "browser": "1"})
    assert response.status_code == 200, response.content
    assert not ProjectMember.objects.filter(project=target, member=player).exists()
    assert b"Waiting for coach approval" in response.content
    assert client.get("/api/users/me/").status_code == 200
    assert str(target.pk) not in {program["id"] for program in client.get("/api/player/programs/").json()["results"]}
    [pending] = client.get("/api/player/registration/requests/").json()["results"]
    assert pending["program_name"] == target.name
    registration = PlayerRegistrationRequest.objects.get(roster_player=roster, user=player)
    assert registration.approved_at is None
    assert (
        RosterNotice.objects.filter(
            receiver=create_user, project=target, roster_identity=roster.pk, kind=RosterNoticeKind.JOIN_REQUESTED
        ).count()
        == 1
    )
    details = session_client.get(f"{root}{roster.pk}/").json()
    assert details["registration_status"] == "pending"
    assert details["user"] is None
    used = client.post(accept_url, {"token": ticket, "password": password, "browser": "1"})
    assert used.status_code == 400
    assert b"Invitation unavailable or expired." in used.content
    assert b'id="invitation-form"' not in used.content
    approved = session_client.post(f"{root}{roster.pk}/approve/", {}, format="json")
    assert approved.status_code == 200, approved.data
    assert str(target.pk) in {program["id"] for program in client.get("/api/player/programs/").json()["results"]}
    assert client.get("/api/player/registration/requests/").json()["results"] == []
    roster.refresh_from_db()
    unrelated.refresh_from_db()
    assert roster.user_id == player.pk
    details = session_client.get(f"{root}{roster.pk}/").json()
    assert details["account_status"] == "linked"
    assert details["invitation_delivery"] is None
    assert unrelated.user_id is None
    assert ProjectMember.objects.get(project=target, member=player).role == 1
    registration.refresh_from_db()
    assert registration.approved_by_id == create_user.pk
    assert User.objects.filter(email=player.email).count() == 1
    assert WorkspaceMember.objects.filter(workspace=target.workspace, member=player).count() == 1
    assert list(WorkspaceMemberInvite.objects.filter(workspace=target.workspace).values_list("pk", flat=True)) == [
        old_invite.pk
    ]


@pytest.mark.django_db
def test_failed_returning_invitation_is_visible_and_can_be_resent(
    session_client, programs, django_capture_on_commit_callbacks
):
    from plane.bgtasks.workspace_invitation_task import roster_returning_player_invitation

    prior, target, root = programs
    player, _ = returning(prior, "resend@example.test")
    roster = RosterPlayer.objects.create(project=target, player_name=NAME, email=player.email)
    detail_url = f"{root}{roster.pk}/"
    with (
        patch.object(roster_returning_player_invitation, "apply_async", side_effect=ConnectionError),
        django_capture_on_commit_callbacks(execute=True),
    ):
        assert session_client.patch(detail_url, {"email": player.email}, format="json").status_code == 200
    failed = session_client.get(detail_url).json()
    assert failed["account_status"] == "not_linked"
    assert failed["invitation_delivery"]["status"] == "failed"

    ReturningPlayerInvitationDelivery.objects.filter(roster_player=roster).update(
        changed_at=timezone.now() - timedelta(minutes=1)
    )
    with (
        patch.object(roster_returning_player_invitation, "apply_async") as publish,
        django_capture_on_commit_callbacks(execute=True),
    ):
        retried = session_client.post(detail_url + "resend-invitation/")
    assert retried.status_code == 200, retried.data
    assert retried.json()["invitation_delivery"]["status"] == "queued"
    publish.assert_called_once()


@pytest.mark.django_db
def test_scope_year_and_ambiguity_do_not_link_automatically(session_client, programs, create_user):
    prior, target, root = programs
    first, _ = returning(prior, "first@example.test")
    second, _ = returning(prior, "second@example.test")
    different_year, _ = returning(prior, "different@example.test", year="2028")
    school = Workspace.objects.create(owner=create_user, name="Other school", slug="other-school")
    foreign_program = Project.objects.create(workspace=school, name="Football", identifier="OT")
    foreign, _ = returning(foreign_program, "foreign@example.test")

    result = lookup(session_client, root)
    assert result.status_code == 200, result.data
    assert {row["id"] for row in result.json()["results"]} == {str(first.pk), str(second.pk)}
    assert not RosterPlayer.objects.filter(project=target).exists()
    assert lookup(session_client, root, year="Senior").status_code == 400
    assert add(session_client, root, foreign).status_code == 400
    assert add(session_client, root, different_year).status_code == 400
    assert add(session_client, root, first, email=second.email).status_code == 400
    assert not RosterPlayer.objects.filter(project=target).exists()
    assert add(session_client, root, second, email=second.email).status_code == 201


@pytest.mark.django_db
def test_add_match_returns_exact_first_and_visible_original_roster_names(session_client, programs):
    prior, target, root = programs
    exact, exact_roster = returning(prior, "z@example.test", name="Noah J. CARTER", year="2028")
    similar, similar_roster = returning(prior, "a@example.test", name="Noah J. Cartier", year="2028")
    returning(prior, "other-year@example.test", name="Noah J. Cartier", year="2027")
    returning(prior, "other-middle@example.test", name="Noah Jx Cartier", year="2028")
    returning(prior, "two-edits@example.test", name="Noah J. Carnerz", year="2028")

    response = lookup(session_client, root, name="noah  j. carter", year="2028", include_similar=True)
    assert response.status_code == 200, response.data
    assert response.json() == {
        "results": [
            {
                "id": str(exact.pk),
                "email": exact.email,
                "player_name": exact_roster.player_name,
                "previous_program": prior.name,
                "match_type": "exact",
            },
            {
                "id": str(similar.pk),
                "email": similar.email,
                "player_name": similar_roster.player_name,
                "previous_program": prior.name,
                "match_type": "similar",
            },
        ],
        "has_more": False,
    }
    legacy = lookup(session_client, root, name="Noah J. Carter", year="2028", include_similar=False)
    assert legacy.json() == {"results": [{"id": str(exact.pk), "email": exact.email}], "has_more": False}
    assert not RosterPlayer.objects.filter(project=target).exists()


@pytest.mark.django_db
def test_add_match_hides_private_prior_names_and_revalidates_access_at_save(programs):
    prior, target, root = programs
    prior.network = 0
    prior.save(update_fields=["network"])
    exact, _ = returning(prior, "exact@example.test", name="JORDAN LEE")
    similar, _ = returning(prior, "similar@example.test", name="Jordan Leed")
    coach = User.objects.create(username="other-coach", email="coach@example.test")
    WorkspaceMember.objects.create(workspace=target.workspace, member=coach, role=15)
    ProjectMember.objects.create(project=target, member=coach, role=15)
    client = APIClient()
    client.force_authenticate(coach)

    response = lookup(client, root, include_similar=True)
    assert response.status_code == 200, response.data
    assert response.json()["results"] == [
        {
            "id": str(exact.pk),
            "email": exact.email,
            "player_name": NAME,
            "previous_program": None,
            "match_type": "exact",
        },
    ]
    access = ProjectMember.objects.create(project=prior, member=coach, role=15)
    response = lookup(client, root, include_similar=True)
    assert response.json()["results"][1] == {
        "id": str(similar.pk),
        "email": similar.email,
        "player_name": "Jordan Leed",
        "previous_program": prior.name,
        "match_type": "similar",
    }
    access.is_active = False
    access.save(update_fields=["is_active"])
    denied = add(client, root, similar, existing_account_match_type="similar")
    assert denied.status_code == 400
    assert not RosterPlayer.objects.filter(project=target).exists()


@pytest.mark.django_db
def test_similar_account_requires_explicit_single_add_confirmation(session_client, programs):
    prior, target, root = programs
    account, _ = returning(prior, "similar@example.test", name="Noah Carter", year="2028")
    row = {"player_name": "Noah Cartel", "class_year": "2028", "existing_account_id": str(account.pk)}
    match_type = {"existing_account_match_type": "similar"}

    assert session_client.post(root, row, format="json").status_code == 400
    assert session_client.post(root, {**row, "existing_account_match_type": "exact"}, format="json").status_code == 400
    assert session_client.post(root, {**row, **match_type, "class_year": "2027"}, format="json").status_code == 400
    assert add(session_client, root, account, name="Liam Cartel", year="2028", **match_type).status_code == 400
    assert add(session_client, root, account, name="Noah Carter", year="2028", **match_type).status_code == 400
    no_account = {"player_name": "Noah Cartel", "class_year": "2028", **match_type}
    assert session_client.post(root, no_account, format="json").status_code == 400
    assert session_client.post(root + "import/", {"players": [{**row, **match_type}]}, format="json").status_code == 400
    assert not RosterPlayer.objects.filter(project=target).exists()

    created = session_client.post(root, {**row, **match_type}, format="json")
    assert created.status_code == 201, created.data
    assert "existing_account_match_type" not in created.data
    assert RosterPlayer.objects.get(project=target, user=account).player_name == "Noah Cartel"


@pytest.mark.django_db
def test_add_account_by_login_email_supports_a_class_label(session_client, programs):
    prior, target, root = programs
    account, old_row = returning(prior, "returning@example.test", name="Jordan Lee", year="Sophomore")
    old_row.email = "contact@example.test"
    old_row.save(update_fields=["email"])
    email_lookup = {"login_email": " Returning@Example.Test "}
    result = session_client.post(root + "account-matches/", email_lookup, format="json")
    assert result.status_code == 200, result.data
    assert result.json() == {
        "results": [
            {
                "id": str(account.pk),
                "email": account.email,
                "player_name": old_row.player_name,
                "previous_program": prior.name,
                "match_type": "email",
            }
        ],
        "has_more": False,
    }
    assert "no-store" in result.headers["Cache-Control"]
    assert lookup(session_client, root, year="Junior", **email_lookup).json() == result.json()
    assert session_client.post(root + "account-matches/", {"login_email": "invalid"}, format="json").status_code == 400
    assert lookup(session_client, root, login_email=old_row.email).json()["results"] == []

    row = {"player_name": "Jordan Lee Jr.", "class_year": "Junior", "existing_account_id": str(account.pk)}
    selection = {**row, "existing_account_match_type": "email"}
    assert session_client.post(root, {**row, "email": account.email}, format="json").status_code == 400
    assert session_client.post(root, selection, format="json").status_code == 400
    assert session_client.post(root, {**selection, "email": old_row.email}, format="json").status_code == 400
    assert (
        session_client.post(
            root + "import/", {"players": [{**selection, "email": account.email}]}, format="json"
        ).status_code
        == 400
    )
    assert not RosterPlayer.objects.filter(project=target).exists()

    saved = session_client.post(root, {**selection, "email": " Returning@Example.Test "}, format="json")
    assert saved.status_code == 201, saved.data
    assert "existing_account_match_type" not in saved.data
    player = RosterPlayer.objects.get(project=target, user=account)
    assert (player.player_name, player.class_year, player.email) == ("Jordan Lee Jr.", "Junior", account.email)
    assert not WorkspaceMemberInvite.objects.filter(workspace=target.workspace).exists()
    assert lookup(session_client, root, **email_lookup).json()["results"] == []


@pytest.mark.django_db
def test_add_email_match_rechecks_prior_program_visibility_at_confirmation(programs):
    prior, target, root = programs
    prior.network = 0
    prior.save(update_fields=["network"])
    account, _ = returning(prior, "returning@example.test", year="Junior")
    coach = User.objects.create(username="other-coach", email="coach@example.test")
    WorkspaceMember.objects.create(workspace=target.workspace, member=coach, role=15)
    ProjectMember.objects.create(project=target, member=coach, role=15)
    client = APIClient()
    client.force_authenticate(coach)

    assert lookup(client, root, login_email=account.email).json()["results"] == []
    access = ProjectMember.objects.create(project=prior, member=coach, role=15)
    assert [match["id"] for match in lookup(client, root, login_email=account.email).json()["results"]] == [
        str(account.pk)
    ]
    access.is_active = False
    access.save(update_fields=["is_active"])
    denied = add(client, root, account, year="Junior", email=account.email, existing_account_match_type="email")
    assert denied.status_code == 400
    assert not RosterPlayer.objects.filter(project=target).exists()


@pytest.mark.django_db
def test_add_email_match_excludes_target_roster_contacts_and_ineligible_accounts(session_client, programs):
    prior, target, root = programs
    pending, _ = returning(prior, "pending@example.test")
    revoked, _ = returning(prior, "revoked@example.test")
    contact, _ = returning(prior, "contact@example.test")
    held, _ = returning(prior, "held@example.test")
    unlinked = User.objects.create(username="unlinked", email="unlinked@example.test")
    WorkspaceMember.objects.create(workspace=target.workspace, member=unlinked, role=1)
    claim = RosterPlayer.objects.create(project=target, player_name=NAME, status="pending")
    PlayerRegistrationRequest.objects.create(project=target, roster_player=claim, user=pending)
    ProjectMember.objects.create(project=target, member=revoked, role=1, is_active=False)
    RosterPlayer.objects.create(project=target, player_name="Already entered", email=contact.email)
    held_row = RosterPlayer.objects.create(project=target, player_name="Held Player", account_link_held=True)
    RosterEvent.objects.create(
        project=target,
        roster_player=held_row,
        roster_identity=held_row.pk,
        player_name=held_row.player_name,
        previous_account_id=held.pk,
        action="account_link_revoked",
        status=held_row.status,
    )

    for account in (contact, held, pending, revoked, unlinked):
        found = lookup(session_client, root, login_email=account.email)
        assert found.status_code == 200
        assert found.json() == {"results": [], "has_more": False}


@pytest.mark.django_db
def test_returning_match_cannot_bypass_staff_permission_or_revoked_access(session_client, programs):
    prior, target, root = programs
    player, _ = returning(prior, "jordan@example.test")
    guest = User.objects.create(username="program-only", email="owner@example.test")
    WorkspaceMember.objects.create(workspace=target.workspace, member=guest, role=5)
    ProjectMember.objects.create(project=target, member=guest, role=20)
    limited = APIClient()
    limited.force_authenticate(guest)
    assert lookup(limited, root).status_code == 403
    assert add(limited, root, player).status_code == 403
    assert lookup(session_client, root).json()["results"]
    ProjectMember.objects.create(project=target, member=player, role=1, is_active=False)
    assert lookup(session_client, root).json()["results"] == []
    assert add(session_client, root, player).status_code == 400
    assert not RosterPlayer.objects.filter(project=target).exists()


@pytest.mark.django_db
def test_pending_claim_cannot_be_linked_by_add_or_import(session_client, programs):
    prior, target, root = programs
    player, _ = returning(prior, "jordan@example.test")
    pending = RosterPlayer.objects.create(project=target, player_name=NAME, status="pending")
    PlayerRegistrationRequest.objects.create(project=target, roster_player=pending, user=player)
    assert lookup(session_client, root).json()["results"] == []
    assert add(session_client, root, player).status_code == 400
    uploaded = session_client.post(
        root + "import/",
        {"players": [{"player_name": NAME, "class_year": YEAR, "existing_account_id": str(player.pk)}]},
        format="json",
    )
    assert uploaded.status_code == 400
    assert RosterPlayer.objects.filter(project=target).count() == 1
    assert not ProjectMember.objects.filter(project=target, member=player).exists()


@pytest.mark.django_db
def test_import_preview_groups_returning_matches_without_writing(session_client, programs):
    prior, target, root = programs
    first, _ = returning(prior, "first@example.test")
    second, _ = returning(prior, "second@example.test")
    response = session_client.post(
        root + "import-matches/",
        {
            "rows": [
                {"player_name": NAME, "graduation_year": YEAR},
                {"player_name": "New Player", "graduation_year": YEAR},
            ]
        },
        format="json",
    )
    assert response.status_code == 200, response.content
    assert "no-store" in response.headers["Cache-Control"]
    matched, new = response.json()["rows"]
    assert matched == {
        "results": [
            {"id": str(first.pk), "email": first.email, "previous_program": prior.name},
            {"id": str(second.pk), "email": second.email, "previous_program": prior.name},
        ],
        "has_more": False,
    }
    assert new == {"results": [], "has_more": False}
    assert not RosterPlayer.objects.filter(project=target).exists()


@pytest.mark.django_db
def test_mixed_import_links_confirmed_row_and_replays_without_second_write(session_client, programs, create_user):
    prior, target, root = programs
    account, old_row = returning(prior, "returning@example.test")
    payload = {
        "import_id": str(uuid4()),
        "players": [
            {"player_name": NAME, "class_year": YEAR, "existing_account_id": str(account.pk)},
            {"player_name": "Email Player", "email": "new@example.test"},
            {"player_name": "QR Player"},
        ],
    }
    with patch("plane.app.serializers.roster.attach_imported_roster_member") as invite:
        first = session_client.post(root + "import/", payload, format="json")
        assert first.status_code == 201, first.data
        again = session_client.post(root + "import/", payload, format="json")
        assert again.status_code == 201, again.data
        assert again.json() == first.json()
        assert [call.args[0].email for call in invite.call_args_list] == ["new@example.test"]
        changed = session_client.post(root + "import/", {**payload, "players": payload["players"][:1]}, format="json")
        assert changed.status_code == 409, changed.data
    assert RosterPlayer.objects.filter(project=target).count() == 3
    roster = RosterPlayer.objects.get(project=target, user=account)
    assert RosterEvent.objects.filter(roster_player=roster, actor=create_user, action="account_linked").count() == 1
    assert ProjectMember.objects.filter(project=target, member=account, role=1).count() == 1
    assert not PlayerRegistrationRequest.objects.filter(project=target).exists()
    old_row.refresh_from_db()
    assert old_row.user_id == account.pk


@pytest.mark.django_db
def test_import_match_errors_rollback_the_entire_batch(session_client, programs):
    prior, target, root = programs
    account, _ = returning(prior, "returning@example.test")
    row = {"player_name": NAME, "class_year": YEAR, "existing_account_id": str(account.pk)}
    payload = {"import_id": str(uuid4()), "players": [row, {**row, "email": "wrong@example.test"}]}
    rejected = session_client.post(root + "import/", payload, format="json")
    assert rejected.status_code == 400
    assert "Row 2" in str(rejected.data)
    assert not RosterPlayer.objects.filter(project=target).exists()
    assert not ProjectMember.objects.filter(project=target, member=account).exists()
    payload["players"] = [{**row, "email": "wrong@example.test"}]
    mismatched = session_client.post(root + "import/", payload, format="json")
    assert mismatched.status_code == 400
    assert mismatched.json()["row_error"]["index"] == "0"
    payload["players"] = [row]
    assert session_client.post(root + "import/", payload, format="json").status_code == 201


@pytest.mark.django_db
@pytest.mark.parametrize("confirmed_first", [True, False])
def test_import_rejects_another_row_using_selected_accounts_email(session_client, programs, confirmed_first):
    prior, target, root = programs
    account, _ = returning(prior, "returning@example.test")
    rows = [
        {"player_name": NAME, "class_year": YEAR, "existing_account_id": str(account.pk)},
        {"player_name": "Other Player", "email": account.email},
    ]
    if not confirmed_first:
        rows.reverse()
    rejected = session_client.post(root + "import/", {"players": rows}, format="json")
    assert rejected.status_code == 400
    assert f"Row {2 if confirmed_first else 1}" in str(rejected.data)
    assert not RosterPlayer.objects.filter(project=target).exists()


@pytest.mark.django_db
def test_preview_respects_previous_program_visibility(programs):
    prior, target, root = programs
    prior.network = 0
    prior.save(update_fields=["network"])
    account, _ = returning(prior, "returning@example.test")
    coach = User.objects.create(username="other-coach", email="coach@example.test")
    WorkspaceMember.objects.create(workspace=target.workspace, member=coach, role=15)
    ProjectMember.objects.create(project=target, member=coach, role=15)
    client = APIClient()
    client.force_authenticate(coach)
    body = {"rows": [{"player_name": NAME, "graduation_year": YEAR}]}
    response = client.post(root + "import-matches/", body, format="json")
    assert response.status_code == 200
    assert response.json()["rows"][0]["results"] == [
        {"id": str(account.pk), "email": account.email, "previous_program": None}
    ]
    ProjectMember.objects.create(project=prior, member=coach, role=15)
    response = client.post(root + "import-matches/", body, format="json")
    assert response.json()["rows"][0]["results"][0]["previous_program"] == prior.name
