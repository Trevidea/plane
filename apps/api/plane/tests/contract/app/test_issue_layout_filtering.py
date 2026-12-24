import json
from datetime import date
from unittest.mock import patch

import pytest
import requests
from rest_framework import status

from plane.db.models import Issue, IssueAssignee, Project, ProjectMember, State, User
from plane.utils.calendar_filters import event_status, gateway_statuses


@pytest.mark.contract
class TestIssueLayoutFiltering:
    @pytest.mark.django_db
    @patch("plane.app.views.issue.base.recent_visited_task.delay")
    def test_work_items_kanban_excludes_plays_from_rows_and_counts(
        self, _visited, session_client, workspace, create_user
    ):
        project = Project.objects.create(name="Play filtering", identifier="PLAY", workspace=workspace)
        ProjectMember.objects.create(project=project, member=create_user, role=20)
        state = State.objects.create(name="Open", color="#000000", group="unstarted", default=True, project=project)
        fields = {
            "project": project,
            "state": state,
            "work_item_type": Issue.WorkItemType.COACHING_CARD,
            "category": "Coaching Card",
        }
        Issue.objects.create(name="Older coaching card", coaching_card_data={"kind": "coaching_card"}, **fields)
        coaching = Issue.objects.create(
            name="Footwork", coaching_card_data={"kind": "coaching_card", "card_type": "Correction"}, **fields
        )
        play = Issue.objects.create(
            name="Study the play", coaching_card_data={"kind": "coaching_card", "card_type": "Play"}, **fields
        )
        url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"
        params = {"coaching_cards": "true", "group_by": "state_id", "cursor": "1:0:0", "per_page": 1}
        result = session_client.get(url, {**params, "layout": "kanban", "exclude_play_cards": "true"})
        assert result.status_code == status.HTTP_200_OK
        assert result.data["total_count"] == 2
        group = result.data["results"][str(state.pk)]
        assert group["total_results"] == 2
        assert [str(row["id"]) for row in group["results"]] == [str(coaching.pk)]

        for extra in ({"layout": "kanban"}, {"layout": "list", "exclude_play_cards": "true"}):
            unchanged = session_client.get(url, {**params, **extra})
            assert unchanged.status_code == status.HTTP_200_OK
            assert unchanged.data["total_count"] == 3
            group = unchanged.data["results"][str(state.pk)]
            assert [str(row["id"]) for row in group["results"]] == [str(play.pk)]

    @pytest.mark.django_db
    def test_service_gateway_issues_are_exclusive_to_calendar_layout(self, session_client, workspace, create_user):
        project = Project.objects.create(
            name="Calendar filtering",
            identifier="CAL",
            workspace=workspace,
            created_by=create_user,
            updated_by=create_user,
        )
        ProjectMember.objects.create(project=project, member=create_user, role=20)
        state = State.objects.create(
            name="Todo",
            color="#000000",
            group="unstarted",
            default=True,
            project=project,
        )

        regular_issue = Issue.objects.create(
            name="Regular work item",
            workspace=workspace,
            project=project,
            state=state,
        )
        dated_task = Issue.objects.create(
            name="Prepare equipment",
            project=project,
            workspace=workspace,
            state=state,
            work_item_type="task",
            start_date=date(2026, 12, 18),
        )
        event_issue = Issue.objects.create(
            name="Service Gateway event",
            workspace=workspace,
            project=project,
            state=state,
            work_item_type="scheduled_event",
            sg_event_id=1234,
        )
        pending = Issue.objects.create(
            project=project, workspace=workspace, state=state, name="Pending sync", work_item_type="scheduled_event"
        )
        coaching_card = Issue.objects.create(
            name="Coaching card",
            workspace=workspace,
            project=project,
            state=state,
            start_date=date(2026, 12, 18),
            work_item_type="coaching_card",
            category="Coaching Card",
            coaching_card_data={"kind": "coaching_card"},
        )

        url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"

        with patch("plane.app.views.issue.base.recent_visited_task.delay"):
            calendar_response = session_client.get(url, {"layout": "calendar", "cursor": "100:0:0"})
            month_response = session_client.get(
                url,
                {
                    "layout": "calendar",
                    "group_by": "start_date",
                    "start_date": "2026-11-29;after,2027-01-02;before",
                    "cursor": "4:0:0",
                },
            )
            list_response = session_client.get(url, {"layout": "list", "cursor": "100:0:0"})
            coaching_list_response = session_client.get(
                url, {"layout": "list", "coaching_cards": "true", "group_by": "state_id", "cursor": "100:0:0"}
            )
            spreadsheet_response = session_client.get(
                url, {"layout": "spreadsheet", "coaching_cards": "true", "cursor": "100:0:0"}
            )
            coaching_board_response = session_client.get(
                url,
                {
                    "layout": "kanban",
                    "coaching_cards": "true",
                    "group_by": "state_id",
                    "cursor": "100:0:0",
                },
            )

        assert calendar_response.status_code == status.HTTP_200_OK
        assert {str(issue["id"]) for issue in calendar_response.data["results"]} == {
            str(event_issue.id),
            str(pending.id),
            str(dated_task.id),
        }
        assert calendar_response.data["total_count"] == 3
        assert month_response.status_code == status.HTTP_200_OK
        # After navigation the calendar rebuilds its visible cards from these grouped rows.
        rows = month_response.data["results"]["2026-12-18"]["results"]
        assert [(str(row["id"]), row["work_item_type"], str(row["start_date"])) for row in rows] == [
            (str(dated_task.id), "task", "2026-12-18")
        ]

        assert list_response.status_code == status.HTTP_200_OK
        assert {str(issue["id"]) for issue in list_response.data["results"]} == {
            str(regular_issue.id),
            str(dated_task.id),
            str(coaching_card.id),
        }
        assert list_response.data["total_count"] == 3

        def activities(kind, **filters):
            return session_client.get(
                url,
                {
                    "layout": "calendar",
                    "cursor": "100:0:0",
                    "calendar_filters": json.dumps({"activity_types": [kind], **filters}),
                },
            )

        with (
            patch("plane.app.views.issue.base.recent_visited_task.delay"),
            patch("plane.utils.calendar_filters.gateway_statuses") as gateway,
        ):
            tasks = activities("task", date_from="2026-12-18", statuses=["Scheduled"])
            assert [str(row["id"]) for row in tasks.data["results"]] == [str(dated_task.pk)]
            assert activities("task", date_from="2026-12-19").data["total_count"] == 0
            assert activities("scheduled_event").data["total_count"] == 2
            assert activities("coaching_card").status_code == 400
            gateway.assert_not_called()

        assert coaching_list_response.status_code == status.HTTP_200_OK
        assert coaching_list_response.data["total_count"] == 1
        assert [
            (str(item["id"]), item["work_item_type"])
            for group in coaching_list_response.data["results"].values()
            for item in group["results"]
        ] == [(str(coaching_card.id), "coaching_card")]

        assert spreadsheet_response.status_code == status.HTTP_200_OK
        assert spreadsheet_response.data["total_count"] == 1
        assert [
            (str(row["id"]), row["work_item_type"], row["coaching_card_data"])
            for row in spreadsheet_response.data["results"]
        ] == [(str(coaching_card.id), "coaching_card", {"kind": "coaching_card"})]

        assert coaching_board_response.status_code == status.HTTP_200_OK
        coaching_card_results = [
            issue for group in coaching_board_response.data["results"].values() for issue in group["results"]
        ]
        assert {str(issue["id"]) for issue in coaching_card_results} == {str(coaching_card.id)}
        assert coaching_card_results[0]["roster_player_id"] is None
        assert coaching_card_results[0]["coaching_card_data"] == {"kind": "coaching_card"}
        assert coaching_board_response.data["total_count"] == 1

    @pytest.mark.django_db
    @patch("plane.app.views.issue.base.recent_visited_task.delay")
    @patch("plane.utils.calendar_filters.gateway_statuses")
    def test_calendar_filters(self, statuses, _visited, session_client, workspace, create_user):
        project = Project.objects.create(name="Calendar", identifier="ACT", workspace=workspace)
        ProjectMember.objects.create(project=project, member=create_user, role=20)
        state = State.objects.create(name="Open", color="#000000", group="unstarted", default=True, project=project)
        for event_id, category, opponent in [
            (1, "Game", "North, East"),
            (2, "Game", "South"),
            (3, "Practice", "North, East"),
            (4, "Game", "North, East"),
            (None, "Coaching Card", "Hidden"),
        ]:
            Issue.objects.create(
                name=f"Event {event_id}",
                workspace=workspace,
                project=project,
                state=state,
                start_date=date(2026, 12, 18),
                work_item_type="scheduled_event" if event_id else "coaching_card",
                sg_event_id=event_id,
                category=category,
                opposition_team=opponent if event_id == 2 else {"name": opponent, "logo": ""},
            )
        statuses.return_value = {1: "past", 2: "on-going", 3: "upcoming", 4: "upcoming"}
        url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"
        params = {"layout": "calendar", "group_by": "start_date", "cursor": "1:0:0"}
        options = session_client.get(url, {**params, "calendar_filter_options": "1"})
        assert options.data == {"types": ["Game", "Practice"], "opponents": ["North, East", "South"], "coaches": []}
        statuses.assert_not_called()

        def filtered(**filters):
            return session_client.get(url, {**params, "calendar_filters": json.dumps(filters)})

        response = filtered(types=["Game"], opponents=["North, East"], statuses=["Scheduled"])
        assert response.status_code == 200
        assert response.data["total_count"] == 1
        assert response.data["results"]["2026-12-18"]["results"][0]["sg_event_id"] == 4
        assert filtered(statuses=["Completed", "Live"]).data["total_count"] == 2
        assert filtered(types=["Game", "Practice"]).data["total_count"] == 4
        assert filtered(opponents=["Missing"]).data["total_count"] == 0
        assert filtered(opponents=["South"]).data["total_count"] == 1
        assert filtered(statuses=["Invalid"]).status_code == 400
        assert filtered(types="Game").status_code == 400
        statuses.return_value = {}
        assert filtered(statuses=["Scheduled"]).data["total_count"] == 4

    @pytest.mark.django_db
    @patch("plane.app.views.issue.base.recent_visited_task.delay")
    def test_calendar_coaches_and_date_range(self, _visited, session_client, workspace, create_user):
        project = Project.objects.create(name="Calendar", identifier="ACT", workspace=workspace)
        ProjectMember.objects.create(project=project, member=create_user, role=20)
        coach = User.objects.create(email="coach@example.com", username="coach", display_name="Alex")
        player = User.objects.create(email="player@example.com", username="player")
        ProjectMember.objects.create(project=project, member=coach, role=15)
        ProjectMember.objects.create(project=project, member=player, role=1)
        other = Project.objects.create(name="Other", identifier="OTH", workspace=workspace)
        ProjectMember.objects.create(project=other, member=player, role=20)
        state = State.objects.create(name="Open", color="#000000", group="unstarted", default=True, project=project)
        for day, assignees in [(17, [coach]), (18, [coach, create_user]), (19, [create_user]), (20, [player])]:
            event = Issue.objects.create(
                name=f"Game {day}",
                project=project,
                state=state,
                work_item_type="scheduled_event",
                sg_event_id=day,
                start_date=date(2026, 12, day),
                category="Game" if day == 18 else "Practice",
            )
            for assignee in assignees:
                IssueAssignee.objects.create(project=project, issue=event, assignee=assignee)

        url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"
        params = {"layout": "calendar", "cursor": "1:0:0", "group_by": "start_date"}
        options = session_client.get(url, {**params, "calendar_filter_options": "1"})
        assert options.data["coaches"] == [
            {"id": str(coach.id), "name": "Alex"},
            {"id": str(create_user.id), "name": create_user.display_name},
        ]

        def filtered(**filters):
            return session_client.get(url, {**params, "calendar_filters": json.dumps(filters)})

        both = [str(coach.id), str(create_user.id)]
        assert filtered(coaches=both).data["total_count"] == 3
        assert filtered(coaches=[str(player.id)]).data["total_count"] == 0
        assert filtered(date_from="2026-12-19").data["total_count"] == 2
        assert filtered(date_to="2026-12-17").data["total_count"] == 1
        assert filtered(coaches=both, date_from="2026-12-18", date_to="2026-12-19").data["total_count"] == 2
        result = filtered(types=["Game"], coaches=[str(coach.id)], date_from="2026-12-18", date_to="2026-12-18")
        assert result.data["total_count"] == 1
        assert result.data["results"]["2026-12-18"]["results"][0]["sg_event_id"] == 18
        assert filtered(coaches=["invalid"]).status_code == 400
        assert filtered(date_from="2026-02-30").status_code == 400
        assert filtered(date_from="2026-12-19", date_to="2026-12-18").status_code == 400

    @pytest.mark.django_db
    def test_calendar_options_respect_guest_visibility(self, session_client, workspace, create_user):
        project = Project.objects.create(name="Guest calendar", identifier="GST", workspace=workspace)
        ProjectMember.objects.create(project=project, member=create_user, role=5)
        state = State.objects.create(name="Open", color="#000000", group="unstarted", default=True, project=project)
        for event_id, creator, label in [(1, create_user, "Visible"), (2, None, "Hidden")]:
            event = Issue(
                name=label,
                project=project,
                workspace=workspace,
                created_by=creator,
                state=state,
                work_item_type="scheduled_event",
                sg_event_id=event_id,
                category=label,
                opposition_team={"name": label},
            )
            event.save(disable_auto_set_user=True)
            if creator is None:
                coach = User.objects.create(email="hidden@example.com", username="hidden")
                ProjectMember.objects.create(project=project, member=coach, role=15)
                IssueAssignee.objects.create(project=project, issue=event, assignee=coach)
        response = session_client.get(
            f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/",
            {"layout": "calendar", "calendar_filter_options": "1"},
        )
        assert response.data == {"types": ["Visible"], "opponents": ["Visible"], "coaches": []}

    @patch("plane.utils.calendar_filters.requests.get")
    def test_gateway_statuses_and_fallback(self, get, settings):
        settings.SERVICE_GATEWAY_EVENT_API = "https://gateway.example/api/event"
        get.return_value.json.return_value = {
            "Gateway Response": {
                "result": [
                    [{"field": "id", "value": "42"}, {"field": "status", "value": "on-going"}],
                    [{"field": "id", "value": "99"}, {"field": "status", "value": "past"}],
                ]
            }
        }
        assert gateway_statuses({42}) == {42: "on-going"}
        assert get.call_args.kwargs["url"] == "https://gateway.example/api/events"
        get.side_effect = requests.Timeout()
        assert gateway_statuses({42}) == {}
        assert event_status(None, "started", None) == "Live"
        assert event_status("upcoming", "cancelled", None) == "Cancelled"
        assert event_status(None, "completed", None) == "Completed"
