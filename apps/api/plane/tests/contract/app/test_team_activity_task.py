from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone

from plane.db.models import Issue, Project, ProjectMember, State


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
