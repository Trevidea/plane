from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone

from plane.db.models import (
    Issue,
    IssueAssignee,
    Notification,
    Project,
    ProjectMember,
    RosterPlayer,
    State,
    User,
    UserFavorite,
    UserRecentVisit,
)


@pytest.mark.contract
@pytest.mark.django_db
def test_team_activity_task_stays_local_with_date_and_time(session_client, workspace, create_user, settings):
    project = Project.objects.create(
        name="Team activity",
        identifier="TEAM",
        workspace=workspace,
        sport="Cricket",
        event_season="2025-2026",
        event_program="Men",
        event_level="Varsity",
    )
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    State.objects.create(name="Todo", color="#000000", group="unstarted", default=True, project=project)
    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"
    start = timezone.now() + timedelta(days=3)
    settings.SERVICE_GATEWAY_WEBHOOK_ENABLED = True
    settings.SERVICE_GATEWAY_EVENT_API = "https://example.invalid/event"

    with patch("plane.bgtasks.service_gateway_webhook_task._build_sync_context") as gateway:
        response = session_client.post(
            url,
            {
                "name": "Review clips",
                "work_item_type": "task",
                "start_date": start.date().isoformat(),
                "start_time": start.isoformat(),
            },
            format="json",
        )
        assert response.status_code == 201, response.data
        assert response.data["work_item_type"] == "task"
        task = Issue.objects.get(pk=response.data["id"])
        assert task.start_date == start.date()
        assert task.start_time == start
        assert task.sport == project.sport
        assert not any((task.year, task.program, task.level, task.category, task.opposition_team, task.sg_event_id))

        detail = f"{url}{task.id}/"
        response = session_client.patch(
            detail, {"name": "Review footage", "work_item_type": "scheduled_event"}, format="json"
        )
        assert response.status_code == 204, response.data
        task.refresh_from_db()
        assert task.work_item_type == "task"
        assert task.name == "Review footage"
        assert session_client.delete(detail).status_code == 204
        gateway.assert_not_called()

    with patch("plane.app.views.issue.base.service_gateway_event_sync") as sync:
        response = session_client.post(url, {"name": "Practice", "work_item_type": "scheduled_event"}, format="json")
        assert response.status_code == 201, response.data
        assert sync.call_args.kwargs["event_data"]["work_item_type"] == "scheduled_event"
        assert response.data["year"] == project.event_season

        assert response.data["work_item_type"] == "scheduled_event"
        event_id = response.data["id"]
        updated = session_client.patch(f"{url}{event_id}/", {"work_item_type": "task"}, format="json")
        assert updated.status_code == 204
        assert Issue.objects.get(pk=event_id).work_item_type == "scheduled_event"

    invalid = session_client.post(url, {"name": "Card", "work_item_type": "coaching_card"}, format="json")
    assert invalid.status_code == 400


@pytest.mark.contract
@pytest.mark.django_db
def test_task_properties_are_scoped_to_program(session_client, workspace, create_user):
    project = Project.objects.create(name="Home", identifier="HOME", workspace=workspace)
    other = Project.objects.create(name="Away", identifier="AWAY", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    coach = User.objects.create(username="staff", email="staff@example.com")
    ProjectMember.objects.create(project=project, member=coach, role=15)
    guest = User.objects.create(username="guest", email="guest@example.com")
    ProjectMember.objects.create(project=project, member=guest, role=5)
    outsider = User.objects.create(username="away", email="away@example.com")
    ProjectMember.objects.create(project=other, member=outsider, role=20)
    state = State.objects.create(name="Todo", color="#000000", group="unstarted", default=True, project=project)
    player = RosterPlayer.objects.create(project=project, player_name="Chris")
    other_player = RosterPlayer.objects.create(project=other, player_name="Alex")
    inactive = RosterPlayer.objects.create(project=project, player_name="Former", status="inactive")
    start = timezone.localdate() + timedelta(days=3)
    task = Issue.objects.create(project=project, name="Prepare kit", start_date=start, state=state)
    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/{task.pk}/"
    values = {
        "roster_player_id": str(player.pk),
        "assignee_ids": [str(coach.pk), str(create_user.pk)],
        "target_date": (start + timedelta(days=1)).isoformat(),
        "priority": "high",
    }
    saved = session_client.patch(url, values, format="json")
    assert saved.status_code == 204, saved.data
    for invalid in [
        {"roster_player_id": str(other_player.pk)},
        {"roster_player_id": str(inactive.pk)},
        {"assignee_ids": [str(outsider.pk)]},
        {"assignee_ids": [str(coach.pk), str(guest.pk)]},
        {"target_date": (start - timedelta(days=1)).isoformat()},
        {"start_date": (start + timedelta(days=2)).isoformat()},
    ]:
        assert session_client.patch(url, invalid, format="json").status_code == 400
    with patch("plane.app.views.issue.base.recent_visited_task.delay"):
        details = session_client.get(url).json()
    assert sorted(details.pop("assignee_ids")) == sorted(values.pop("assignee_ids"))
    assert {key: details[key] for key in values} == values
    injured = RosterPlayer.objects.create(project=project, player_name="Pat", status="injured")
    same_day = {"roster_player_id": str(injured.pk), "target_date": start.isoformat()}
    assert session_client.patch(url, same_day, format="json").status_code == 204
    task.refresh_from_db()
    assert task.roster_player_id == injured.pk and task.target_date == start
    cleared = session_client.patch(
        url, {"roster_player_id": None, "target_date": None, "assignee_ids": [], "priority": "none"}, format="json"
    )
    assert cleared.status_code == 204
    task.refresh_from_db()
    assert task.target_date is None and task.roster_player_id is None and task.priority == "none"
    assert not IssueAssignee.objects.filter(issue=task).exists()


@pytest.mark.contract
@pytest.mark.django_db
def test_task_creation_respects_assignment_picker(session_client, workspace, create_user):
    project = Project.objects.create(name="Home", identifier="HOME", workspace=workspace, default_assignee=create_user)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    State.objects.create(name="Todo", color="#000000", group="unstarted", default=True, project=project)
    player = RosterPlayer.objects.create(project=project, player_name="Chris")
    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"
    for coaches, roster in [([], None), ([], player.id), ([create_user.id], player.id), ([create_user.id], None)]:
        response = session_client.post(
            url,
            {"name": "Prepare kit", "work_item_type": "task", "assignee_ids": coaches, "roster_player_id": roster},
            format="json",
        )
        assert response.status_code == 201, response.data
        task = Issue.objects.get(pk=response.data["id"])
        assert task.roster_player_id == roster
        assert task.roster_player_ids == ([roster] if roster else [])
        assert list(IssueAssignee.objects.filter(issue=task).values_list("assignee_id", flat=True)) == coaches


@pytest.mark.contract
@pytest.mark.django_db
def test_task_multiple_roster_players_and_coaches(session_client, workspace, create_user):
    project = Project.objects.create(name="Home", identifier="HOME", workspace=workspace)
    coach = User.objects.create(username="staff", email="staff@example.com")
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    ProjectMember.objects.create(project=project, member=coach, role=15)
    State.objects.create(name="Todo", color="#000000", group="unstarted", default=True, project=project)
    other = Project.objects.create(name="Away", identifier="AWAY", workspace=workspace)
    away = RosterPlayer.objects.create(project=other, player_name="Alex")
    inactive = RosterPlayer.objects.create(project=project, player_name="Former", status="inactive")
    first = RosterPlayer.objects.create(project=project, player_name="Chris")
    second = RosterPlayer.objects.create(project=project, player_name="Pat", status="injured")
    players = [str(first.pk), str(second.pk)]
    coaches = [str(coach.pk), str(create_user.pk)]
    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"
    response = session_client.post(
        url,
        {
            "name": "Prepare kit",
            "work_item_type": "task",
            "start_date": (timezone.localdate() + timedelta(days=1)).isoformat(),
            "assignee_ids": coaches,
            "roster_player_ids": [*players, players[0]],
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    assert response.json()["roster_player_ids"] == players
    detail = f"{url}{response.data['id']}/"
    for invalid in (away, inactive):
        payload = {"roster_player_ids": [players[1], str(invalid.pk)]}
        assert session_client.patch(detail, payload, format="json").status_code == 400
    with patch("plane.app.views.issue.base.recent_visited_task.delay"):
        saved = session_client.get(detail).json()
        calendar = session_client.get(url, {"layout": "calendar", "cursor": "100:0:0"}).json()
    assert calendar["results"][0]["roster_player_ids"] == players
    assert saved["roster_player_ids"] == players
    assert saved["roster_player_id"] == players[0]
    assert sorted(saved["assignee_ids"]) == sorted(coaches)

    assert session_client.patch(detail, {"roster_player_ids": players[1:]}, format="json").status_code == 204
    task = Issue.objects.get(pk=response.data["id"])
    assert task.roster_player_ids == [second.pk] and task.roster_player_id == second.pk
    assert IssueAssignee.objects.filter(issue=task).count() == 2
    assert session_client.patch(detail, {"assignee_ids": [], "roster_player_ids": []}, format="json").status_code == 204
    task.refresh_from_db()
    assert task.roster_player_ids == [] and task.roster_player_id is None
    assert not IssueAssignee.objects.filter(issue=task).exists()


@pytest.mark.contract
@pytest.mark.django_db
@patch("plane.app.views.issue.base.recent_visited_task.delay")
def test_task_toggle_hides_and_restores_tasks(_visited, session_client, workspace, create_user, settings):
    project = Project.objects.create(name="Home", identifier="HOME", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    state = State.objects.create(name="Todo", color="#000000", group="unstarted", default=True, project=project)
    fields = {"project": project, "state": state, "start_date": timezone.localdate()}
    task = Issue.objects.create(name="Prepare kit", work_item_type="task", **fields)
    event = Issue.objects.create(name="Practice", work_item_type="scheduled_event", **fields)
    card = Issue.objects.create(name="Footwork", work_item_type="coaching_card", category="Coaching Card", **fields)
    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/"
    detail = f"{url}issues/{task.pk}/"

    def visible_ids(layout):
        result = session_client.get(f"{url}issues/", {"layout": layout, "cursor": "100:0:0"}).json()
        return {item["id"] for item in result["results"]}

    settings.PLANE_TASKS_ENABLED = False
    assert visible_ids("calendar") == {str(event.id)}
    assert visible_ids("list") == {str(card.id)}
    assert session_client.get(detail).status_code == 404
    assert session_client.get(f"{url}search-issues/", {"search": task.name}).json() == []
    for payload in ({"name": "New task"}, {"name": "New task", "work_item_type": "task"}):
        assert session_client.post(f"{url}issues/", payload, format="json").status_code == 403
    with patch("plane.app.views.issue.base.service_gateway_event_sync"):
        payload = {"name": "New practice", "work_item_type": "scheduled_event"}
        assert session_client.post(f"{url}issues/", payload, format="json").status_code == 201

    settings.PLANE_TASKS_ENABLED = True
    assert str(task.id) in visible_ids("calendar")
    assert session_client.get(detail).json()["name"] == task.name
    assert session_client.get(f"{url}search-issues/", {"search": task.name}).json()[0]["id"] == str(task.pk)


@pytest.mark.contract
@pytest.mark.django_db
def test_task_toggle_filters_workspace_references(session_client, workspace, create_user, settings):
    project = Project.objects.create(name="Home", identifier="HOME", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    state = State.objects.create(name="Todo", color="#000000", group="unstarted", default=True, project=project)
    for kind in ("task", "scheduled_event"):
        issue = Issue.objects.create(name=kind, work_item_type=kind, state=state, project=project)
        fields = {"workspace": workspace, "project": project, "entity_identifier": issue.id}
        UserRecentVisit.objects.create(user=create_user, entity_name="issue", **fields)
        UserFavorite.objects.create(user=create_user, entity_type="issue", **fields)
        Notification.objects.create(entity_name="issue", receiver=create_user, title=kind, sender="test", **fields)

    url = f"/api/workspaces/{workspace.slug}/"
    for enabled, count in [(False, 1), (True, 2)]:
        settings.PLANE_TASKS_ENABLED = enabled
        for endpoint in ["recent-visits", "user-favorites", "users/notifications"]:
            response = session_client.get(f"{url}{endpoint}/")
            assert response.status_code == 200
            assert len(response.json()) == count, endpoint
        counts = session_client.get(f"{url}users/notifications/unread/").json()
        assert counts["total_unread_notifications_count"] == count
