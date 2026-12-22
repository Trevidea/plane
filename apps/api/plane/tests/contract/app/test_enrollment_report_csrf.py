"""A browser session must pass CSRF without consuming roster report JSON."""

from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from plane.app.views import enrollment_diagnostics as reports
from plane.db.models import Project, ProjectMember, RosterPlayer, User, Workspace, WorkspaceMember


@override_settings(
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
    CUSTOMER_DIAGNOSTICS_ENABLED=True,
    CUSTOMER_DIAGNOSTICS_WORKSPACES="report-school",
    WEB_URL="http://testserver",
)
class EnrollmentReportCsrfTests(TestCase):
    def test_signed_in_coach_can_save_a_report_without_replaying_the_roster_write(self):
        coach = User.objects.create(email="report-coach@fixture.test", username="report-coach")
        workspace = Workspace.objects.create(name="Report School", slug="report-school", owner=coach)
        project = Project.objects.create(workspace=workspace, name="Varsity", identifier="REP")
        WorkspaceMember.objects.create(workspace=workspace, member=coach, role=20)
        ProjectMember.objects.create(project=project, member=coach, role=20)
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(coach)
        csrf = client.get("/auth/get-csrf-token/").json()["csrf_token"]
        operation = "enr-" + uuid4().hex
        roster_path = f"/api/workspaces/{workspace.slug}/projects/{project.pk}/roster/"
        created = client.post(
            roster_path,
            {"player_name": "Roster Fixture"},
            format="json",
            HTTP_ORIGIN="http://testserver",
            HTTP_X_CSRFTOKEN=csrf,
            HTTP_X_KANAVIO_OPERATION_ID=operation,
        )
        self.assertEqual(created.status_code, 201, created.content)

        route = "/api/player/enrollment-diagnostics/"
        payload = {
            "mode": "save",
            "operation_id": operation,
            "observation": {"action": "save", "result": "confirmed", "duration_ms": 1040.6999999284744},
        }
        with (
            patch.object(reports, "_bridge_key", return_value="k" * 43),
            patch.object(reports, "product_request", return_value=({"incident": {"id": "1" * 32}}, 202)) as bridge,
        ):
            rejected = client.post(route, payload, format="json", HTTP_ORIGIN="http://testserver")
            self.assertEqual(rejected.status_code, 403)
            oversized = client.post(
                route,
                {**payload, "operation_id": "x" * 2048},
                format="json",
                HTTP_ORIGIN="http://testserver",
                HTTP_X_CSRFTOKEN=csrf,
            )
            self.assertEqual(oversized.status_code, 400)
            bridge.assert_not_called()

            saved = client.post(route, payload, format="json", HTTP_ORIGIN="http://testserver", HTTP_X_CSRFTOKEN=csrf)
            self.assertEqual(saved.status_code, 202, saved.content)
            bridge.assert_called_once()
            self.assertEqual(bridge.call_args.args[3], "/api/product/incidents")
            self.assertIs(bridge.call_args.args[4]["share"], False)
        self.assertEqual(RosterPlayer.objects.filter(project=project).count(), 1)
