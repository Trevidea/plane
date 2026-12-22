from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone

from plane.db.models import (
    CardStageHistory,
    Issue,
    PlayerRegistrationRequest,
    Project,
    ProjectMember,
    RosterPlayer,
    State,
    User,
    WorkspaceMember,
)

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def create_user(db):
    return User.objects.create(username="overview-coach", email="overview-coach@example.com")


@pytest.fixture
def program(workspace, create_user):
    project = Project.objects.create(name="Football", identifier="FB", workspace=workspace, sport="Football")
    ProjectMember.objects.create(project=project, member=create_user, role=15)
    return project, f"/api/workspaces/{workspace.slug}/projects/{project.id}/team-overview/"


def test_staff_snapshot_includes_only_current_program_data(session_client, program, create_user):
    project, url = program
    player = RosterPlayer.objects.create(project=project, player_name="Alex", notes="Private notes")
    claimant = User.objects.create(username="alex", email="alex@example.com")
    claim = PlayerRegistrationRequest.objects.create(project=project, roster_player=player, user=claimant)
    RosterPlayer.objects.create(project=project, player_name="Former", status="inactive")
    other = Project.objects.create(name="Another", identifier="OTHER", workspace=project.workspace)
    RosterPlayer.objects.create(project=other, player_name="Other player")
    stage = State.objects.create(project=project, name="Review", color="#123456", lifecycle_role="assigned")
    assigned = timezone.now().isoformat()
    card = Issue.objects.create(
        project=project,
        state=stage,
        created_by=create_user,
        category="Coaching Card",
        name="Drive",
        coaching_card_data={
            "recipient_ids": [str(player.pk)],
            "review": {"assigned_at": assigned, "viewed_by": {str(player.pk): assigned, "former": assigned}},
            "summary": {"clip_count": 3},
            "playlists": [{"clips": [{"source_url": "private.mp4"}]}],
            "feedback": "Private feedback",
        },
    )
    Issue.objects.filter(pk=card.pk).update(created_by=create_user)
    CardStageHistory.objects.create(
        issue=card,
        from_stage_id=stage.id,
        from_stage_name="Old",
        to_stage_id=stage.id,
        to_stage_name=stage.name,
        changed_by=create_user,
        reason="Private reason",
    )
    Issue.objects.create(project=project, state=stage, category="Coaching Card", archived_at=timezone.now())
    Issue.objects.create(project=project, state=stage, category="Event")
    response = session_client.get(url)
    assert response.status_code == 200, response.data
    data = response.json()
    assert "no-store" in response["Cache-Control"]
    assert [p["player_name"] for p in data["players"]] == ["Alex"]
    assert data["players"][0]["registration_email"] == claimant.email
    assert data["players"][0]["requested_at"] == claim.created_at.isoformat().replace("+00:00", "Z")
    assert [row["id"] for row in data["cards"]] == [str(card.pk)]
    assert data["cards"][0]["coach_id"] == str(create_user.pk)
    assert data["cards"][0]["clip_count"] == 3
    assert data["cards"][0]["viewed_by"] == {str(player.pk): assigned}
    assert data["cards"][0]["assigned_at"] == assigned
    assert data["changes"][0]["issue_id"] == str(card.pk)
    assert b"Private" not in response.content and b"private.mp4" not in response.content


def test_legacy_single_player_and_explicit_unassignment(session_client, program):
    project, url = program
    player = RosterPlayer.objects.create(project=project, player_name="Avery")
    stage = State.objects.create(project=project, name="Assigned", color="#123456")
    for data in ({"primary_clip": {"clip_id": "original"}}, {"recipient_ids": []}):
        Issue.objects.create(
            project=project, state=stage, roster_player=player, category="Coaching Card", coaching_card_data=data
        )
    cards = session_client.get(url).json()["cards"]
    assert cards[0]["assigned_at"] is None
    assert cards[1]["recipient_ids"] == [str(player.id)]
    assert cards[1]["clip_count"] == 1


def test_requires_active_staff_membership_in_both_scopes(session_client, program, create_user):
    project, url = program
    assert session_client.get(url.replace(project.workspace.slug, "wrong-school")).status_code in (403, 404)
    workspace_member = WorkspaceMember.objects.filter(workspace=project.workspace, member=create_user)
    workspace_member.update(role=5)
    assert session_client.get(url).status_code == 403
    workspace_member.update(role=20)
    ProjectMember.objects.filter(project=project, member=create_user).update(role=5)
    assert session_client.get(url).status_code == 403


def test_initial_stage_is_not_yet_assigned(session_client, program):
    project, url = program
    stage = State.objects.create(project=project, name="Identify", color="#123456", lifecycle_role="identified")
    player = RosterPlayer.objects.create(project=project, player_name="Jordan")
    Issue.objects.create(
        project=project,
        state=stage,
        category="Coaching Card",
        coaching_card_data={"recipient_ids": [str(player.pk)], "review": {"assigned_at": None}},
    )
    assert session_client.get(url).json()["cards"][0]["assigned_at"] is None


def test_overview_lists_all_scheduled_events_in_chronological_groups(session_client, program):
    project, url = program
    active = State.objects.create(project=project, name="Scheduled", color="#123456", group="unstarted", default=True)
    cancelled = State.objects.create(project=project, name="Cancelled", color="#123456", group="cancelled")
    now = datetime(2026, 12, 18, 14, tzinfo=UTC)
    today = now.date()
    tomorrow = today + timedelta(days=1)

    def create_event(**fields):
        return Issue.objects.create(work_item_type=Issue.WorkItemType.SCHEDULED_EVENT, **fields)

    create_event(project=project, state=active, name="Past event", start_date=today - timedelta(days=1))
    create_event(
        project=project, state=active, name="Finished today", start_date=today, start_time=now - timedelta(hours=1)
    )
    create_event(
        project=project, state=active, name="Later today", start_date=today, start_time=now + timedelta(hours=1)
    )
    archived = create_event(
        project=project,
        state=active,
        name="Archived game",
        target_date=today - timedelta(days=2),
        archived_at=today,
    )
    create_event(
        project=project,
        state=cancelled,
        name="Cancelled game",
        start_date=tomorrow,
        start_time=now + timedelta(days=1, hours=3),
    )
    for offset in (2, 3):
        create_event(
            project=project, state=active, name=f"Event in {offset} days", start_date=today + timedelta(days=offset)
        )
    create_event(project=project, state=active, name="Draft event", start_date=tomorrow, is_draft=True)
    create_event(project=project, state=active, name="Deleted event", start_date=tomorrow, deleted_at=now)
    Issue.objects.create(
        project=project,
        state=active,
        name="Dated task",
        work_item_type="task",
        start_date=tomorrow,
        start_time=now + timedelta(days=1),
    )
    Issue.objects.create(project=project, state=active, name="Unscheduled work item")
    Issue.objects.create(
        project=project,
        state=active,
        name="Coaching card",
        start_date=tomorrow,
        category="Coaching Card",
        work_item_type="coaching_card",
    )
    other = Project.objects.create(name="Another", identifier="OTHER", workspace=project.workspace)
    create_event(project=other, name="Other program event", start_date=tomorrow)
    # Older events can store the scheduled date separately from the time of day.
    create_event(
        project=project, state=active, name="Legacy game", start_date=tomorrow, start_time=now - timedelta(days=2)
    )
    create_url = url.replace("/team-overview/", "/issues/")
    with (
        patch("plane.utils.issue_datetime.timezone.now", return_value=now),
        patch("plane.app.views.issue.base.service_gateway_event_sync"),
        patch("plane.app.views.issue.base.issue_activity.delay"),
        patch("plane.app.views.issue.base.model_activity.delay"),
        patch("plane.app.views.issue.base.issue_description_version_task.delay"),
    ):
        created = session_client.post(
            create_url,
            {
                "name": "Team practice",
                "work_item_type": "scheduled_event",
                "category": "Practice",
                "start_date": tomorrow.isoformat(),
                "start_time": (now + timedelta(days=1, hours=2)).isoformat(),
            },
            format="json",
        )
        assert created.status_code == 201, created.data
        response = session_client.get(url)

    assert response.status_code == 200, response.data
    data = response.json()
    upcoming, past = data["upcoming_events"], data["past_events"]
    assert [event["name"] for event in upcoming] == [
        "Later today",
        "Legacy game",
        "Team practice",
        "Cancelled game",
        "Event in 2 days",
        "Event in 3 days",
    ]
    assert upcoming[2]["id"] == str(created.data["id"])
    assert upcoming[2]["event_date"] == tomorrow.isoformat()
    assert upcoming[2]["category"] == "Practice"
    assert upcoming[3]["state_group"] == "cancelled"
    assert [event["name"] for event in past] == ["Finished today", "Past event", "Archived game"]
    assert past[-1]["id"] == str(archived.pk)
    assert past[-1]["archived_at"] == today.isoformat()
