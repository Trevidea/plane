from datetime import UTC, datetime, timedelta
from importlib import import_module
from io import BytesIO, StringIO
import json
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.apps import apps
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from plane.bgtasks.coaching_card_review_task import archive_finished_play_cards
from plane.db.models import (
    Issue,
    IssueActivity,
    Page,
    PlaybookDraft,
    PlaybookEntry,
    PlaybookFilmApproval,
    PlaybookPublication,
    PlaybookPublishedCard,
    PlaybookPublishedImage,
    Project,
    ProjectMember,
    ProjectPage,
    RosterGroup,
    RosterPlayer,
    State,
    TeamSeason,
    TeamSeasonStaff,
    User,
    WorkspaceMember,
)
from plane.utils.playbook_publication import freeze_page


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def enroll(program, user, *, role=15):
    return ProjectMember.objects.create(project=program, member=user, role=role)


def make_program(workspace, name, sport):
    program = Project.objects.create(name=name, identifier=name, workspace=workspace, sport=sport)
    return program, f"/api/workspaces/{workspace.slug}/projects/{program.id}/playbook/"


@pytest.fixture
def playbook(workspace, create_user):
    program, url = make_program(workspace, "Varsity", "Basketball")
    member = enroll(program, create_user)
    return program, url, member


def test_draft_can_resume_and_stale_saves_do_not_overwrite_it(session_client, playbook, create_user):
    program, url, _ = playbook
    created = session_client.post(f"{url}drafts/", {}, format="json")
    assert created.status_code == 201, created.data
    assert created["Cache-Control"] == "private, no-store"
    draft = created.json()
    assert draft["content"] == {}
    assert draft["revision"] == 1
    detail = f"{url}drafts/{draft['id']}/"
    content = {
        "basics": {"name": "Horns Flare", "unit": "offense", "category": "Sets"},
        "assignments": [{"position": "5", "job": "Catch at the elbow"}],
    }
    saved = session_client.patch(detail, {"expected_revision": 1, "content": content}, format="json")
    assert saved.status_code == 200, saved.data
    assert saved.json()["revision"] == 2
    assert saved.json()["content"] == content
    stale = session_client.patch(detail, {"expected_revision": 1, "content": {}}, format="json")
    assert stale.status_code == 409, stale.data
    assert stale.json()["code"] == "draft_conflict"
    assert session_client.get(detail).json()["content"] == content

    listed = session_client.get(f"{url}drafts/").json()["results"]
    assert [r["name"] for r in listed] == ["Horns Flare"]
    assert "content" not in listed[0]
    assert PlaybookDraft.objects.get(pk=draft["id"]).author_id == create_user.id
    assert not Page.objects.filter(projects=program).exists()

    assert session_client.delete(detail).status_code == 204
    assert session_client.get(detail).status_code == 404
    assert session_client.get(f"{url}drafts/").json()["results"] == []


def test_drafts_are_private_even_to_other_program_staff_and_admins(session_client, playbook, workspace, create_user):
    program, url, _ = playbook
    draft_id = session_client.post(f"{url}drafts/", {}, format="json").json()["id"]
    detail = f"{url}drafts/{draft_id}/"
    other, other_url = make_program(workspace, "JV", "Soccer")
    enroll(other, create_user)
    assert session_client.get(f"{other_url}drafts/{draft_id}/").status_code == 404

    colleague = User.objects.create(email="other-coach@example.com", username="other-coach")
    WorkspaceMember.objects.create(workspace=workspace, member=colleague, role=20)
    enroll(program, colleague, role=20)
    session_client.force_authenticate(user=colleague)
    assert session_client.get(f"{url}drafts/").json()["results"] == []
    assert session_client.get(detail).status_code == 404
    assert session_client.patch(detail, {"expected_revision": 1, "content": {}}, format="json").status_code == 404
    assert session_client.delete(detail).status_code == 404
    assert PlaybookDraft.objects.filter(pk=draft_id).exists()


@pytest.mark.parametrize("role", [15, 20])
def test_program_staff_can_create_plays_without_linking_a_team(session_client, playbook, create_user, role):
    program, url, member = playbook
    WorkspaceMember.objects.filter(workspace=program.workspace, member=create_user).update(role=role)
    ProjectMember.objects.filter(pk=member.pk).update(role=role)
    assert not TeamSeason.objects.filter(project=program, team__isnull=False).exists()
    assert not TeamSeasonStaff.objects.filter(membership=member).exists()

    assert session_client.get(f"{url}config/").status_code == 200
    created = session_client.post(f"{url}drafts/", {}, format="json")
    assert created.status_code == 201, created.data
    assert PlaybookDraft.objects.get(pk=created.json()["id"]).author_id == create_user.id


@pytest.mark.parametrize(
    ("workspace_role", "program_role", "active"),
    [(20, None, True), (20, 5, True), (20, 1, True), (20, 15, False), (5, 20, True), (1, 20, True)],
)
def test_playbook_requires_active_staff_membership_in_both_scopes(
    session_client, playbook, create_user, workspace_role, program_role, active
):
    program, url, member = playbook
    WorkspaceMember.objects.filter(workspace=program.workspace, member=create_user).update(role=workspace_role)
    members = ProjectMember.objects.filter(pk=member.pk)
    if program_role is None:
        members.delete()
    else:
        members.update(role=program_role, is_active=active)
    assert session_client.get(f"{url}config/").status_code == 403
    assert session_client.post(f"{url}drafts/", {}, format="json").status_code == 403


def test_revoked_workspace_membership_or_archived_program_blocks_author(session_client, playbook, create_user):
    program, url, _ = playbook
    detail = f"{url}drafts/{session_client.post(f'{url}drafts/', {}, format='json').json()['id']}/"
    WorkspaceMember.objects.filter(workspace=program.workspace, member=create_user).update(is_active=False)
    assert session_client.get(detail).status_code == 403
    WorkspaceMember.objects.filter(workspace=program.workspace, member=create_user).update(is_active=True)
    Project.objects.filter(pk=program.pk).update(archived_at=program.created_at)
    assert session_client.get(detail).status_code == 403


def test_basketball_preset_and_neutral_fallback_use_the_program_sport(session_client, playbook, workspace, create_user):
    _, url, _ = playbook
    config = session_client.get(f"{url}config/").json()
    assert config["preset"] == "basketball"
    assert [p["id"] for p in config["positions"]] == ["1", "2", "3", "4", "5"]
    assert config["units"][0]["categories"] == ["Sets", "Motion", "Quick hitters", "Zone offense"]

    other, other_url = make_program(workspace, "Soccer", "Soccer")
    enroll(other, create_user)
    neutral = session_client.get(f"{other_url}config/").json()
    assert neutral == {"sport": "Soccer", "preset": "neutral", "units": [], "positions": [], "labels": []}
    content = {"assignments": [{"position": "Corner taker", "job": "Play it short"}]}
    created = session_client.post(f"{other_url}drafts/", {"content": content}, format="json")
    assert created.status_code == 201, created.data
    assert created.json()["content"] == content


@pytest.mark.parametrize(
    "payload",
    [
        {"author": "someone-else"},
        {"content": {"basics": {"html": "<p>Unexpected HTML field</p>"}}},
        {"content": {"basics": {"name": "a" * 256}}},
        {"content": {"assignments": [{}] * 41}},
    ],
)
def test_invalid_draft_content_is_rejected_not_silently_discarded(session_client, playbook, payload):
    program, url, _ = playbook
    response = session_client.post(f"{url}drafts/", payload, format="json")
    assert response.status_code == 400, response.data
    assert not PlaybookDraft.objects.filter(project=program).exists()


def test_browser_session_requires_csrf_to_write(playbook, create_user):
    _, url, _ = playbook
    client = APIClient(enforce_csrf_checks=True)
    client.force_login(create_user)
    assert client.get(f"{url}config/").status_code == 200
    response = client.post(f"{url}drafts/", {}, format="json")
    assert response.status_code == 403, response.data
    assert "CSRF" in response.json()["detail"]

    token = client.get("/auth/get-csrf-token/").json()["csrf_token"]
    created = client.post(f"{url}drafts/", {}, format="json", HTTP_X_CSRFTOKEN=token)
    assert created.status_code == 201, created.data


def diagram_upload():
    png = BytesIO()
    Image.new("RGB", (48, 32), "white").save(png, format="PNG")
    return SimpleUploadedFile("diagram.png", png.getvalue(), content_type="image/png")


@pytest.mark.parametrize(
    ("sport", "unit", "position", "job"),
    [
        ("American Football", "Offense", "Slot receiver", "Settle in the open zone"),
        ("Cricket", "Fielding", "Mid-off", "Back up the throw"),
        (None, "Offense", "Quarterback", "Read the safety"),
    ],
)
def test_neutral_sport_can_create_and_browse_a_play(session_client, workspace, create_user, sport, unit, position, job):
    program, url = make_program(workspace, "Varsity", sport)
    enroll(program, create_user)
    assert session_client.get(f"{url}config/").json()["preset"] == "neutral"
    content = {"basics": {"name": "Example play", "unit": unit}, "assignments": [{"position": position, "job": job}]}
    started = session_client.post(f"{url}drafts/", {"content": content}, format="json")
    assert started.status_code == 201, started.data
    draft = started.json()
    route = f"{url}drafts/{draft['id']}/"
    upload = session_client.put(
        f"{route}diagram/", {"image": diagram_upload(), "expected_revision": draft["revision"]}, format="multipart"
    )
    assert upload.status_code == 200, upload.data
    created = session_client.post(
        f"{route}create-page/", {"expected_revision": upload.json()["revision"]}, format="json"
    )
    assert created.status_code == 201, created.data
    assert f"<td><p>{position}</p></td><td><p>{job}</p></td>" in created.json()["description_html"]
    listed = session_client.get(f"{url}plays/").json()["results"]
    assert [(row["id"], row["unit"]) for row in listed] == [(created.json()["id"], unit)]
    player = linked_play_recipient(program, "Neutral sport player")
    play_url = f"{url}plays/{created.json()['id']}/"
    selection = {"expected_revision": created.json()["revision"], "player_ids": [str(player.pk)]}
    preview = session_client.post(f"{play_url}recipient-preview/", selection, format="json").json()
    sent = session_client.post(
        f"{play_url}publish/",
        {
            **selection,
            "title": "Study the example play",
            "request_id": str(uuid4()),
            "recipient_version": preview["recipient_version"],
            "preview_player_ids": [str(player.pk)],
        },
        format="json",
    )
    if sport is None:
        assert sent.status_code == 400, sent.data
        assert "The program needs a sport" in str(sent.json()["sport"])
        board = session_client.get(f"{url}assignments/board/")
        assert board.status_code == 200 and board.json()["results"] == []
        return
    assert sent.status_code == 201, sent.data
    result = session_client.get(f"{url}assignments/{sent.json()['publication_id']}/").json()
    assert result["counts"]["shared"] == 1 and result["recipients"][0]["stage"] == "shared"


@pytest.fixture
def complete_draft(session_client, playbook):
    _, url, _ = playbook
    content = {
        "basics": {"name": "Horns Flare", "unit": "offense", "category": "Sets", "call": "Horns <go>"},
        "assignments": [{"position": "5", "job": "Catch at the elbow"}]
        + [{"position": str(position), "not_in_play": True} for position in range(1, 5)],
        "diagram_caption": "Half court",
        "coaching_points": ["Keep the corners wide"],
    }
    response = session_client.post(f"{url}drafts/", {"content": content}, format="json")
    assert response.status_code == 201, response.data
    draft = response.json()
    route = f"{url}drafts/{draft['id']}/"
    assert session_client.post(f"{route}create-page/", {"expected_revision": 1}, format="json").status_code == 400
    uploaded = session_client.put(
        f"{route}diagram/", {"image": diagram_upload(), "expected_revision": 1}, format="multipart"
    )
    assert uploaded.status_code == 200, uploaded.data
    assert uploaded.json()["has_diagram"]
    return route, uploaded.json()


def test_create_page_is_idempotent_and_converts_only_the_saved_draft(session_client, playbook, complete_draft):
    project, url, _ = playbook
    route, draft = complete_draft
    assert session_client.post(f"{route}create-page/", {"expected_revision": 1}, format="json").status_code == 409
    body = {"expected_revision": draft["revision"]}
    result = session_client.post(f"{route}create-page/", body, format="json")
    assert result.status_code == 201, result.data
    play = result.json()
    page = Page.objects.get(pk=play["id"], projects=project)
    assert page.access == Page.PRIVATE_ACCESS
    assert page.name == "Horns Flare"
    assert page.description["type"] == "doc"
    assert "Horns &lt;go&gt;" in page.description_html
    assert "Half court" in page.description_html
    assert "<th><p>Position</p></th>" in page.description_html
    assert any(node["type"] == "table" for node in page.description["content"])
    assert play["unit"] == "Offense"
    repeat = session_client.post(f"{route}create-page/", body, format="json")
    assert repeat.status_code == 200
    assert play["id"] == repeat.json()["id"]
    assert Page.objects.filter(projects=project).count() == 1
    assert session_client.get(route).status_code == 404
    assert session_client.delete(route).status_code == 404
    assert session_client.get(f"{route}diagram/").status_code == 404
    image = session_client.get(f"{url}plays/{play['id']}/diagram/")
    assert image["Content-Type"] == "image/webp"
    assert image["Cache-Control"] == "private, no-store"
    assert session_client.get(f"{url}plays/?q=flare").json()["results"][0]["id"] == play["id"]
    assert session_client.get(f"{url}plays/?q=missing").json()["results"] == []


def test_generic_pages_and_page_content_do_not_expose_plays(session_client, playbook, workspace, complete_draft):
    project, _, _ = playbook
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    generic = f"/api/workspaces/{workspace.slug}/projects/{project.id}/pages/"
    assert session_client.get(generic).json() == []
    assert session_client.get(f"{generic}{play['id']}/").status_code == 403
    assert session_client.get(f"{generic}{play['id']}/description/").status_code == 403
    assert session_client.post(f"{generic}{play['id']}/access/", {"access": 0}, format="json").status_code == 403


def test_saved_play_keeps_editor_resize_settings(session_client, playbook, complete_draft):
    _, url, _ = playbook
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    detail = f"{url}plays/{play['id']}/"
    assert 'width="760px"' in play["editor_html"]
    response = session_client.patch(
        detail,
        {
            "name": play["name"],
            "expected_revision": play["revision"],
            "description_html": (
                f'<img src="{detail}diagram/" width="824.40625px" height="600px">'
                '<p><a href="https://example.test/scouting">Scouting notes</a> '
                '<a href="javascript:alert(1)">Unsafe link</a></p>'
                '<table><tbody><tr><th colspan="2" rowspan="2" colwidth="280,180"><p>Detail</p></th>'
                '<td colwidth="9999"><p>Instructions</p></td></tr></tbody></table>'
            ),
        },
        format="json",
    )
    assert response.status_code == 200, response.data
    saved = session_client.get(detail).json()["editor_html"]
    assert 'width="824px"' in saved and "height=" not in saved
    assert 'colwidth="280,180"' in saved and "9999" not in saved
    assert 'colspan="2"' in saved and 'rowspan="2"' in saved
    assert 'href="https://example.test/scouting"' in saved and "javascript:" not in saved
    entry = PlaybookEntry.objects.get(page_id=play["id"])
    assert entry.page.description["content"][0]["attrs"]["width"] == "824px"
    snapshot, _ = freeze_page(entry)
    assert 'width="824px"' in snapshot and 'colwidth="280,180"' in snapshot
    assert 'colspan="2"' in snapshot and 'rowspan="2"' in snapshot


def test_saved_play_staff_read_edit_and_diagram_permissions(session_client, playbook, workspace, complete_draft):
    project, url, _ = playbook
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    detail = f"{url}plays/{play['id']}/"
    body = {
        "expected_revision": 1,
        "name": "Horns Flare v2",
        "description_html": '<p>Read the switch</p><img src="https://fixture.invalid/image"><script>ignored()</script>',
    }
    colleague = User.objects.create(email="coach-pages@example.com", username="coach-pages")
    WorkspaceMember.objects.create(workspace=workspace, member=colleague, role=20)
    member = enroll(project, colleague)
    session_client.force_authenticate(user=colleague)
    assert not session_client.get(detail).json()["can_edit"]
    assert session_client.get(f"{detail}diagram/").status_code == 200
    assert session_client.patch(detail, body, format="json").status_code == 403
    ProjectMember.objects.filter(pk=member.pk).update(role=20)
    changed = session_client.patch(detail, body, format="json")
    assert changed.status_code == 200, changed.data
    assert changed.json()["name"] == "Horns Flare v2"
    assert changed.json()["description_html"] == "<p>Read the switch</p>"
    assert session_client.patch(detail, body, format="json").status_code == 409
    ProjectMember.objects.filter(pk=member.pk).update(role=5)
    assert session_client.get(detail).status_code == 403
    assert session_client.get(f"{detail}diagram/").status_code == 403


def test_pages_list_can_include_plays_only_for_program_staff(
    session_client, playbook, workspace, complete_draft, create_user
):
    project, playbook_url, _ = playbook
    route, draft = complete_draft
    saved = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json")
    assert saved.status_code == 201
    play_id = saved.json()["id"]
    private_draft = session_client.post(f"{playbook_url}drafts/", {}, format="json").json()["id"]
    notes = Page.objects.create(
        workspace=workspace, owned_by=create_user, access=Page.PUBLIC_ACCESS, name="Practice notes"
    )
    ProjectPage.objects.create(workspace=workspace, project=project, page=notes)
    pages_url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/pages/"

    colleague = User.objects.create(email="pages-list-coach@example.com", username="pages-list-coach")
    WorkspaceMember.objects.create(workspace=workspace, member=colleague, role=20)
    member = enroll(project, colleague, role=20)
    session_client.force_authenticate(user=colleague)
    mixed = session_client.get(pages_url, {"include_plays": "true"})
    assert mixed.status_code == 200, mixed.data
    assert mixed["Cache-Control"] == "private, no-store"
    by_id = {row["id"]: row for row in mixed.json()}
    assert {key: row["is_play"] for key, row in by_id.items()} == {str(notes.id): False, play_id: True}
    assert by_id[play_id]["access"] == Page.PRIVATE_ACCESS
    assert by_id[play_id]["can_edit_play"] is True
    assert by_id[str(notes.id)]["can_edit_play"] is False
    assert "description_html" not in by_id[play_id]
    assert private_draft not in by_id
    assert session_client.get(f"{pages_url}{play_id}/", {"include_plays": "true"}).status_code == 403

    ProjectMember.objects.filter(pk=member.pk).update(role=15)
    member_rows = session_client.get(pages_url, {"include_plays": "true"}).json()
    assert next(row for row in member_rows if row["id"] == play_id)["can_edit_play"] is False
    session_client.force_authenticate(user=create_user)
    author_rows = session_client.get(pages_url, {"include_plays": "true"}).json()
    assert next(row for row in author_rows if row["id"] == play_id)["can_edit_play"] is True
    session_client.force_authenticate(user=colleague)

    other, _ = make_program(workspace, "JV", "Basketball")
    enroll(other, colleague)
    assert (
        session_client.get(
            f"/api/workspaces/{workspace.slug}/projects/{other.id}/pages/", {"include_plays": "true"}
        ).json()
        == []
    )

    Page.objects.filter(pk=play_id).update(archived_at=timezone.now())
    assert [item["id"] for item in session_client.get(pages_url, {"include_plays": "true"}).json()] == [str(notes.id)]
    Page.objects.filter(pk=play_id).update(archived_at=None)
    Project.objects.filter(pk=project.pk).update(guest_view_all_features=True)
    ProjectMember.objects.filter(pk=member.pk).update(role=5)
    guest = session_client.get(pages_url, {"include_plays": "true"})
    assert guest.status_code == 200
    assert [item["id"] for item in guest.json()] == [str(notes.id)]


def test_diagram_upload_rejects_non_image_and_uses_revision(session_client, playbook):
    _, url, _ = playbook
    draft = session_client.post(f"{url}drafts/", {}, format="json").json()
    detail = f"{url}drafts/{draft['id']}/diagram/"
    bogus = SimpleUploadedFile("diagram.png", b"not a picture", content_type="image/png")
    assert session_client.put(detail, {"expected_revision": 1, "image": bogus}, format="multipart").status_code == 400
    assert session_client.get(detail).status_code == 404
    assert (
        session_client.put(detail, {"expected_revision": 1, "image": diagram_upload()}, format="multipart").status_code
        == 200
    )
    assert session_client.delete(detail, {"expected_revision": 1}, format="json").status_code == 409
    assert session_client.delete(detail, {"expected_revision": 2}, format="json").status_code == 200
    assert session_client.get(detail).status_code == 404


def test_sequence_diagram_stays_with_the_step_and_is_readable_on_the_page(session_client, playbook, complete_draft):
    _, url, _ = playbook
    route, draft = complete_draft
    step, other = str(uuid4()), str(uuid4())
    content = {**draft["content"], "sequence": [{"id": step, "text": "Flare"}, {"id": other, "text": "Enter"}]}
    response = session_client.patch(route, {"expected_revision": draft["revision"], "content": content}, format="json")
    assert response.status_code == 200, response.data
    revision = response.json()["revision"]
    for item, expected in ((str(uuid4()), 404), (step, 200)):
        response = session_client.put(
            f"{route}diagram/?step={item}",
            {"image": diagram_upload(), "expected_revision": revision},
            format="multipart",
        )
        assert response.status_code == expected, response.data
    assert response.json()["illustrated_steps"] == [step]
    content["sequence"].reverse()
    reordered = session_client.patch(
        route, {"expected_revision": response.json()["revision"], "content": content}, format="json"
    )
    assert reordered.status_code == 200, reordered.data
    result = session_client.post(
        f"{route}create-page/", {"expected_revision": reordered.json()["revision"]}, format="json"
    )
    assert result.status_code == 201, result.data
    saved = result.json()
    src = f"{url}plays/{saved['id']}/diagram/?step={step}"
    assert (
        f'<li><p>Enter</p></li><li><p>Flare</p><img alt="Sequence step diagram" src="{src}"'
        in saved["description_html"]
    )
    assert session_client.get(src).status_code == 200
    assert session_client.get(f"{url}plays/{saved['id']}/diagram/?step={other}").status_code == 404


def test_create_play_requires_started_optional_rows_to_be_completed(session_client, playbook, complete_draft):
    _, url, _ = playbook
    route, draft = complete_draft
    step = str(uuid4())
    content = {
        **draft["content"],
        "sequence": [{"id": step, "text": ""}],
        "counters": [{"if_they": "Switch", "we": ""}],
    }

    def update(revision):
        saved = session_client.patch(route, {"expected_revision": revision, "content": content}, format="json")
        assert saved.status_code == 200, saved.data
        return saved.json()["revision"]

    def create(revision):
        return session_client.post(f"{route}create-page/", {"expected_revision": revision}, format="json")

    incomplete_counter = create(update(draft["revision"]))
    assert incomplete_counter.status_code == 400
    assert "Complete both fields" in incomplete_counter.json()["counters"]
    content["counters"][0]["we"] = "Slip the screen"
    revision = update(session_client.get(route).json()["revision"])
    uploaded = session_client.put(
        f"{route}diagram/?step={step}",
        {"image": diagram_upload(), "expected_revision": revision},
        format="multipart",
    )
    assert uploaded.status_code == 200, uploaded.data
    revision = uploaded.json()["revision"]
    incomplete_step = create(revision)
    assert incomplete_step.status_code == 400
    assert "Describe sequence step 1" in incomplete_step.json()["sequence"]
    content["sequence"][0]["text"] = "Open at the elbow"
    created = create(update(revision))
    assert created.status_code == 201, created.data
    assert "Slip the screen" in created.json()["description_html"]
    assert f"{url}plays/{created.json()['id']}/diagram/?step={step}" in created.json()["description_html"]


@pytest.mark.parametrize(
    "description,metadata_description,expected_description",
    [
        ("Flare against the scout team.", "", "Flare against the scout team."),
        (
            "<p>Watch the <strong>exchange</strong>!</p><p>QB&nbsp;&amp; RB timing<br>Second angle</p>",
            "",
            "Watch the exchange! QB & RB timing Second angle",
        ),
        ("<p>File uploaded to the Media Library.</p>", "", ""),
        ("<p>File uploaded to the Media Library.</p>", "<p>Check the timing.</p>", "Check the timing."),
    ],
)
def test_create_page_resolves_only_local_program_film_links(
    session_client,
    playbook,
    complete_draft,
    settings,
    tmp_path,
    description,
    metadata_description,
    expected_description,
):
    project, url, _ = playbook
    route, draft = complete_draft
    settings.MEDIA_LIBRARY_ROOT = tmp_path
    package = tmp_path / "projects" / str(project.pk) / "packages" / "training"
    package.mkdir(parents=True)
    (package / "manifest.json").write_text(
        json.dumps(
            {
                "artifacts": [
                    {
                        "name": "horns",
                        "format": "mp4",
                        "title": "Practice",
                        "description": description,
                        "link": "https://fixture.invalid/clip",
                        "meta": {"duration_seconds": 12, "description": metadata_description},
                    },
                    {"name": "horns-poster", "format": "thumbnail", "link": "horns"},
                ]
            }
        )
    )
    content = {**draft["content"], "film": [{"package_id": "training", "artifact_id": "missing"}]}
    saved = session_client.patch(
        route, {"expected_revision": draft["revision"], "content": content}, format="json"
    ).json()
    assert (
        session_client.post(f"{route}create-page/", {"expected_revision": saved["revision"]}, format="json").status_code
        == 400
    )
    content["film"][0]["artifact_id"] = "horns"
    saved = session_client.patch(
        route, {"expected_revision": saved["revision"], "content": content}, format="json"
    ).json()
    created = session_client.post(f"{route}create-page/", {"expected_revision": saved["revision"]}, format="json")
    assert created.status_code == 201, created.data
    html = created.json()["description_html"]
    assert "/packages/training/artifacts/horns/file/" in html
    assert "fixture.invalid" not in html
    assert created.json()["film"] == [{"package_id": "training", "artifact_id": "horns", "title": "Practice"}]
    assert "<h2>Film</h2>" not in created.json()["editor_html"]
    assert created.json()["film_cards"] == [
        {
            "package_id": "training",
            "artifact_id": "horns",
            "title": "Practice",
            "available": True,
            "thumbnail_id": "horns-poster",
            "description": expected_description,
            "duration": 12,
            "format": "mp4",
            "playback_source": None,
        }
    ]
    frozen, images = freeze_page(PlaybookEntry.objects.get(page_id=created.json()["id"]))
    assert "Film" not in frozen
    assert "/packages/" not in frozen
    assert len(images) == 1

    play_url = f"{url}plays/{created.json()['id']}/"
    updated = session_client.patch(
        play_url,
        {
            "expected_revision": created.json()["revision"],
            "name": "Updated play",
            "description_html": "<p>New coaching note</p><h2>Film</h2><ul><li><p>Scout team notes</p></li></ul>",
            "preserve_film": True,
        },
        format="json",
    )
    assert updated.status_code == 200, updated.data
    assert "New coaching note" in updated.json()["editor_html"]
    assert "Scout team notes" in updated.json()["editor_html"]
    assert "/packages/training/artifacts/horns/file/" in updated.json()["description_html"]
    assert updated.json()["film_cards"] == created.json()["film_cards"]

    (package / "manifest.json").unlink()
    unavailable = session_client.get(play_url)
    assert unavailable.status_code == 200
    assert unavailable.json()["film"] == []
    assert unavailable.json()["film_cards"] == [
        {"package_id": "training", "artifact_id": "horns", "title": "Practice", "available": False}
    ]


def test_play_recipient_preview_deduplicates_groups_and_never_creates_cards(
    session_client, playbook, complete_draft, workspace, create_user
):
    project, url, _ = playbook
    route, draft = complete_draft
    result = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json")
    assert result.status_code == 201, result.data
    play = result.json()
    player = RosterPlayer.objects.create(project=project, player_name="Demo Guard", position="Guard", user=create_user)
    group = RosterGroup.objects.create(project=project, workspace=workspace, name="Guards")
    group.players.add(player)
    preview = f"{url}plays/{play['id']}/recipient-preview/"
    body = {
        "expected_revision": play["revision"],
        "recipient_groups": [{"roster_group_id": str(group.pk)}, {"position_group": "Guard"}],
    }
    response = session_client.post(preview, body, format="json")
    assert response.status_code == 200, response.data
    assert response.json()["card_count"] == 1
    assert response.json()["recipients"] == [
        {"id": str(player.pk), "name": "Demo Guard", "jersey_number": "", "position": "Guard"}
    ]
    body = {"expected_revision": play["revision"], "player_ids": [str(player.pk)]}
    assert session_client.post(preview, body, format="json").status_code == 200
    assert session_client.post(preview, {**body, "expected_revision": 9}, format="json").status_code == 409
    other, _ = make_program(workspace, "Foreign", "Basketball")
    foreign = RosterPlayer.objects.create(project=other, player_name="Other", user=create_user)
    assert session_client.post(preview, {**body, "player_ids": [str(foreign.pk)]}, format="json").status_code == 400
    WorkspaceMember.objects.filter(workspace=workspace, member=create_user).update(is_active=False)
    assert session_client.post(preview, body, format="json").status_code == 403
    WorkspaceMember.objects.filter(workspace=workspace, member=create_user).update(is_active=True)
    RosterPlayer.objects.filter(pk=player.pk).update(status="inactive")
    assert session_client.post(preview, body, format="json").status_code == 400
    assert not Issue.objects.filter(project=project, category="Coaching Card").exists()


def test_demo_seed_is_dry_run_by_default_and_repeatable(session_client, playbook, create_user):
    project, url, _ = playbook
    args = {"workspace": project.workspace.slug, "program": project.pk, "coach": create_user.email}
    output = StringIO()
    call_command("seed_playbook_demo", **args, stdout=output)
    assert "Would create: Horns Flare" in output.getvalue()
    assert session_client.get(f"{url}plays/").json()["results"] == []
    for _ in range(2):
        call_command("seed_playbook_demo", **args, apply=True, stdout=StringIO())
    entries = session_client.get(f"{url}plays/").json()["results"]
    assert len(entries) == 4
    assert {entry["unit"] for entry in entries} == {"Offense", "Defense", "Special situations"}
    for entry in entries:
        assert session_client.get(f"{url}plays/{entry['id']}/diagram/").status_code == 200


def linked_play_recipient(project, name):
    prefix = name.lower().replace(" ", "-")
    user = User.objects.create(email=f"{prefix}@example.test", username=prefix)
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=1)
    enroll(project, user, role=1)
    return RosterPlayer.objects.create(project=project, player_name=name, position="Guard", user=user)


def test_assignment_draft_is_private_and_rejects_stale_saves(session_client, playbook, complete_draft, create_user):
    project, url, _ = playbook
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    endpoint = f"{url}plays/{play['id']}/assignment-draft/"
    empty = {"id": None, "revision": 0, "content": None}
    assert session_client.get(endpoint).json() == empty

    player = linked_play_recipient(project, "Draft Guard")
    content = {
        "title": "Study this play",
        "note": "Private note",
        "due_date": (timezone.localdate() + timedelta(days=2)).isoformat(),
        "player_ids": [str(player.pk)],
    }
    saved = session_client.put(endpoint, {"expected_revision": 0, "content": content}, format="json")
    assert saved.status_code == 200, saved.data
    current = saved.json()
    assert current["revision"] == 1
    assert session_client.get(endpoint).json()["content"]["note"] == "Private note"
    tracking = f"{url}assignments/?status=drafts"
    [draft_row] = session_client.get(tracking).json()["results"]
    assert draft_row["play_name"] == play["name"]
    assert draft_row["title"] == content["title"]
    assert draft_row["selected_player_count"] == 1
    assert draft_row["selected_group_count"] == 0
    assert draft_row["due_date"] == content["due_date"]
    assert "note" not in draft_row and "player_ids" not in draft_row
    assert session_client.put(endpoint, {"expected_revision": 0, "content": content}, format="json").status_code == 409
    assert not Issue.objects.filter(project=project, category="Coaching Card").exists()
    colleague = User.objects.create(email="draft-colleague@example.test", username="draft colleague")
    WorkspaceMember.objects.create(workspace=project.workspace, member=colleague, role=20)
    enroll(project, colleague, role=20)
    session_client.force_authenticate(user=colleague)
    assert session_client.get(endpoint).json() == empty
    assert session_client.get(tracking).json()["results"] == []
    own_draft = {"expected_draft_id": current["id"], "expected_revision": current["revision"]}
    assert session_client.delete(endpoint, own_draft, format="json").status_code == 409
    session_client.force_authenticate(user=create_user)
    assert session_client.delete(endpoint, own_draft, format="json").status_code == 204
    fresh = session_client.put(endpoint, {"expected_revision": 0, "content": content}, format="json").json()
    assert fresh["revision"] == current["revision"] and fresh["id"] != current["id"]
    assert session_client.put(endpoint, {**own_draft, "content": content}, format="json").status_code == 409
    assert session_client.get(endpoint).json() == fresh


def test_assignment_due_date_uses_coach_timezone_and_allows_publish_replays(
    session_client, playbook, complete_draft, create_user, monkeypatch
):
    project, url, _ = playbook
    create_user.user_timezone = "America/Los_Angeles"
    create_user.save(update_fields=["user_timezone"])
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    player = linked_play_recipient(project, "Deadline Guard")
    play_url = f"{url}plays/{play['id']}/"
    selection = {"expected_revision": play["revision"], "player_ids": [str(player.pk)]}
    preview = session_client.post(f"{play_url}recipient-preview/", selection, format="json").json()
    instant = datetime(2027, 1, 12, 3, tzinfo=UTC)
    monkeypatch.setattr(timezone, "now", lambda: instant)
    yesterday, today, tomorrow = "2027-01-10", "2027-01-11", "2027-01-12"
    draft_url = f"{play_url}assignment-draft/"
    publish_url = f"{play_url}publish/"
    draft_revision = {"expected_revision": 0}
    content = {"title": "Study this play", "player_ids": selection["player_ids"], "due_date": yesterday}
    rejected_draft = session_client.put(draft_url, {**draft_revision, "content": content}, format="json")
    assert rejected_draft.status_code == 400
    assert rejected_draft.json() == {"due_date": "Due date must be today or later."}

    values = {
        **selection,
        "request_id": str(uuid4()),
        "title": content["title"],
        "preview_player_ids": selection["player_ids"],
        "recipient_version": preview["recipient_version"],
        "due_date": yesterday,
    }
    rejected_publish = session_client.post(publish_url, values, format="json")
    assert rejected_publish.status_code == 400
    assert rejected_publish.json() == rejected_draft.json()
    assert not PlaybookPublication.objects.filter(project=project).exists()

    for due_date in (today, tomorrow, None):
        saved = session_client.put(
            draft_url, {**draft_revision, "content": {**content, "due_date": due_date}}, format="json"
        )
        assert saved.status_code == 200, saved.data
        assert saved.json()["content"]["due_date"] == due_date
        draft_revision = {"expected_revision": saved.json()["revision"], "expected_draft_id": saved.json()["id"]}

    values["due_date"] = today
    published = session_client.post(publish_url, values, format="json")
    assert published.status_code == 201, published.data
    [card_id] = published.json()["card_ids"]
    instant += timedelta(days=1)
    replay = session_client.post(publish_url, values, format="json")
    assert replay.status_code == 200
    assert replay.json()["idempotent_replay"]
    assert replay.json()["card_ids"] == [card_id]
    assert Issue.objects.get(pk=card_id).target_date.isoformat() == today
    assert PlaybookPublication.objects.filter(project=project).count() == 1


def test_publish_consumes_matching_draft_and_verified_play_archives_after_14_days(
    session_client, playbook, complete_draft, create_user, monkeypatch, local_playbook_film
):
    project, url, _ = playbook
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    player = linked_play_recipient(project, "Archive Guard")
    play_url = f"{url}plays/{play['id']}/"
    content = {"title": "Study this play", "player_ids": [str(player.pk)]}
    draft_url = f"{play_url}assignment-draft/"
    saved = session_client.put(draft_url, {"expected_revision": 0, "content": content}, format="json").json()
    tracking = f"{url}assignments/"
    assert [row["id"] for row in session_client.get(f"{tracking}?status=drafts").json()["results"]] == [saved["id"]]
    colleague = User.objects.create(email="tracking-coach@example.com", username="tracking-coach")
    WorkspaceMember.objects.create(workspace=project.workspace, member=colleague, role=15)
    enroll(project, colleague)
    session_client.force_authenticate(user=colleague)
    assert session_client.get(f"{tracking}?status=drafts").json()["results"] == []
    session_client.force_authenticate(user=create_user)
    selection = {"expected_revision": play["revision"], "player_ids": [str(player.pk)]}
    preview = session_client.post(f"{play_url}recipient-preview/", selection, format="json").json()
    body = {
        **selection,
        "title": content["title"],
        "request_id": str(uuid4()),
        "preview_player_ids": [str(player.pk)],
        "recipient_version": preview["recipient_version"],
        "assignment_draft_id": saved["id"],
        "assignment_draft_revision": saved["revision"],
    }
    assert (
        session_client.post(f"{play_url}publish/", {**body, "assignment_draft_revision": 2}, format="json").status_code
        == 409
    )
    assert session_client.get(draft_url).json() == saved
    response = session_client.post(f"{play_url}publish/", body, format="json")
    assert response.status_code == 201, response.data
    assert session_client.get(draft_url).json()["content"] is None
    assert session_client.get(f"{tracking}?status=drafts").json()["results"] == []
    assert session_client.post(f"{play_url}publish/", body, format="json").json()["idempotent_replay"]
    card_id = response.json()["card_ids"][0]
    batch_id = response.json()["publication_id"]
    detail = f"{tracking}{batch_id}/"
    transition_url = f"{detail}cards/{card_id}/stage/"
    batch = session_client.get(f"{tracking}?play_id={play['id']}").json()["results"][0]
    assert batch["id"] == batch_id and batch["counts"]["shared"] == 1
    assert session_client.get(f"{tracking}?play_id={uuid4()}").json()["results"] == []
    assert session_client.post(transition_url, {"stage": "practiced"}, format="json").status_code == 400
    assert (
        session_client.post(f"{detail}cards/{uuid4()}/stage/", {"stage": "practiced"}, format="json").status_code == 404
    )
    route = url.replace("/playbook/", f"/coaching-cards/{card_id}/")
    session_client.force_authenticate(user=player.user)
    assert session_client.get(detail).status_code == 403
    assert session_client.post(transition_url, {"stage": "practiced"}, format="json").status_code == 403
    assert session_client.post(f"{route}review-complete/", {}, format="json").status_code == 200
    session_client.force_authenticate(user=create_user)
    assert session_client.get(detail).json()["recipients"][0]["stage"] == "studied"
    assert session_client.post(transition_url, {"stage": "practiced"}, format="json").status_code == 200
    state = State.objects.get(project=project, lifecycle_role="verified")
    assert session_client.post(f"{route}transition/", {"stage_id": str(state.pk)}, format="json").status_code == 400
    assert session_client.post(transition_url, {"stage": "competition"}, format="json").status_code == 400
    film = {"package_id": "training", "artifact_id": "synthetic"}
    assert (
        session_client.post(
            transition_url, {"stage": "competition", "film": {**film, "artifact_id": "remote"}}, format="json"
        ).status_code
        == 400
    )
    result = session_client.post(transition_url, {"stage": "competition", "film": film}, format="json")
    assert result.status_code == 200, result.data
    assert result.json()["competition_film"] == {**film, "title": "Synthetic drill"}
    assert session_client.get(detail).json()["counts"]["competition"] == 1
    publication = PlaybookPublishedCard.objects.get(issue_id=card_id)
    PlaybookPublishedCard.objects.filter(pk=publication.pk).update(competition_film=None)
    legacy = session_client.get(detail).json()
    assert legacy["counts"]["competition"] == 0 and legacy["counts"]["legacy_verified"] == 1
    assert legacy["recipients"][0]["stage"] == "legacy_verified"
    PlaybookPublishedCard.objects.filter(pk=publication.pk).update(competition_film=publication.competition_film)
    verified_at = publication.verified_at
    assert verified_at is not None
    PlaybookPublishedCard.objects.filter(pk=publication.pk).update(verified_at=None)
    migration = import_module("plane.db.migrations.0159_playbook_assignment_drafts_and_archive")
    migration.backfill_verified_at(apps, SimpleNamespace(connection=connection))
    publication.refresh_from_db()
    assert publication.verified_at == verified_at
    ordinary = Issue.objects.create(project=project, name="Development", state=state, category="Coaching Card")
    Issue.objects.filter(pk__in=[ordinary.pk, card_id]).update(updated_at=verified_at - timedelta(days=60))
    monkeypatch.setattr(timezone, "now", lambda: verified_at + timedelta(days=14, seconds=-1))
    assert archive_finished_play_cards() == 0
    monkeypatch.setattr(timezone, "now", lambda: verified_at + timedelta(days=14))
    assert archive_finished_play_cards() == 1
    assert archive_finished_play_cards() == 0
    assert IssueActivity.objects.filter(issue_id=card_id, field="archived_at").count() == 1
    assert Issue.objects.get(pk=ordinary.pk).archived_at is None
    assert Issue.objects.get(pk=card_id).archived_at == timezone.now().date()
    assert session_client.get(tracking).json()["results"] == []
    assert session_client.get(f"{tracking}?status=archived").json()["results"][0]["id"] == batch_id
    assert session_client.get(detail).json()["recipients"][0]["archived"] is True
    assert session_client.get(f"{tracking}board/?assignment_id={batch_id}").json()["results"] == []
    archived_board = session_client.get(f"{tracking}board/?assignment_id={batch_id}&status=archived").json()
    assert archived_board["counts"]["competition"] == 1
    assert archived_board["results"][0]["id"] == card_id
    session_client.force_authenticate(user=player.user)
    archive_copy = url.replace("/api/", "/api/player/").replace("/playbook/", f"/activities/{card_id}/play-copy/")
    assert session_client.get(archive_copy).status_code == 200
    Issue.objects.filter(pk=card_id).update(archived_at=None)
    assert archive_finished_play_cards() == 0


def test_publish_freezes_content_and_creates_individual_cards_with_retry_safety(
    session_client, playbook, complete_draft, create_user, settings
):
    project, url, _ = playbook
    create_user.display_name = "Playbook Coach"
    create_user.save(update_fields=["display_name"])
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    assert play["revision"] == 1
    first = linked_play_recipient(project, "First Guard")
    group = RosterGroup.objects.create(project=project, name="Guards")
    group.players.add(first)
    endpoint = f"{url}plays/{play['id']}/publish/"
    values = {
        "expected_revision": 1,
        "request_id": str(uuid4()),
        "recipient_groups": [{"roster_group_id": str(group.pk)}, {"position_group": "Guard"}],
        "preview_player_ids": [str(first.pk)],
        "title": "Study Horns Flare",
        "note": "Run <today>",
        "due_date": (timezone.localdate() + timedelta(days=2)).isoformat(),
    }
    preview = f"{url}plays/{play['id']}/recipient-preview/"
    selected = {"expected_revision": 1, "recipient_groups": values["recipient_groups"]}
    values["recipient_version"] = session_client.post(preview, selected, format="json").json()["recipient_version"]
    second = linked_play_recipient(project, "Second Guard")
    stale = session_client.post(endpoint, values, format="json")
    assert stale.status_code == 409, stale.data
    assert not PlaybookPublication.objects.filter(project=project).exists()
    values["preview_player_ids"].append(str(second.pk))
    values["recipient_version"] = session_client.post(preview, selected, format="json").json()["recipient_version"]
    replacement = User.objects.create(email="relinked@example.test", username="relinked")
    WorkspaceMember.objects.create(workspace=project.workspace, member=replacement, role=1)
    enroll(project, replacement, role=1)
    RosterPlayer.objects.filter(pk=first.pk).update(user=replacement)
    assert session_client.post(endpoint, values, format="json").status_code == 409
    RosterPlayer.objects.filter(pk=first.pk).update(user=first.user)
    published = session_client.post(endpoint, values, format="json")
    assert published.status_code == 201, published.data
    assert published.json()["created_count"] == 2
    batch = PlaybookPublication.objects.get(project=project)
    assert PlaybookPublishedImage.objects.filter(publication=batch).count() == 1
    cards = {card.roster_player_id: card for card in Issue.objects.filter(pk__in=published.json()["card_ids"])}
    assert set(cards) == {first.pk, second.pk}
    for card in cards.values():
        assert card.work_item_type == Issue.WorkItemType.COACHING_CARD
        assert card.coaching_card_data["card_type"] == "Play"
        assert card.coaching_card_data["recipient_ids"] == [str(card.roster_player_id)]
        assert card.state.lifecycle_role == "assigned"
        assert card.target_date.isoformat() == values["due_date"]
        assert card.description_html == "<p>Run &lt;today&gt;</p>"
    copy = f"{url}cards/{cards[first.id].id}/copy/"
    original = session_client.get(copy).json()
    assert "/copy/images/1/" in original["rendered_html"]
    assert "Catch at the elbow" in original["rendered_html"]
    assert session_client.get(f"{copy}images/1/")["Cache-Control"] == "private, no-store"
    saved = session_client.patch(
        f"{url}plays/{play['id']}/",
        {"expected_revision": 1, "name": "New revision", "description_html": "<p>Updated instructions</p>"},
        format="json",
    )
    assert saved.status_code == 200, saved.data
    assert session_client.get(copy).json() == original
    replay = session_client.post(endpoint, values, format="json")
    assert replay.status_code == 200
    assert replay.json()["idempotent_replay"]
    assert set(replay.json()["card_ids"]) == set(published.json()["card_ids"])
    assert session_client.post(endpoint, {**values, "title": "Different"}, format="json").status_code == 409
    new_publish = session_client.post(
        endpoint, {**values, "expected_revision": 2, "request_id": str(uuid4())}, format="json"
    )
    assert new_publish.status_code == 201, new_publish.data
    assert new_publish.json()["publication_id"] != str(batch.pk)

    root = url.replace("/playbook/", "/")
    card_endpoint = f"{root}coaching-cards/{cards[first.id].id}/"
    assert session_client.patch(card_endpoint, {"title": "Change the published card"}, format="json").status_code == 400
    player_base = root.replace("/api/", "/api/player/")
    own = f"{player_base}activities/{cards[first.id].id}/play-copy/"
    others = f"{player_base}activities/{cards[second.id].id}/play-copy/"
    Issue.objects.filter(pk=cards[first.id].id).update(work_item_type=Issue.WorkItemType.TASK)
    session_client.force_authenticate(user=first.user)
    mine_path = f"{root}coaching-cards/mine/"
    mine = session_client.get(mine_path)
    assert mine.status_code == 200, mine.data
    assigned = {row["id"]: row for row in mine.json()["results"]}
    assert str(cards[second.id].id) not in assigned
    mobile_card = assigned[str(cards[first.id].id)]
    assert mobile_card["name"] == values["title"]
    assert mobile_card["target_date"] == values["due_date"]
    assert mobile_card["coaching_card_data"]["card_type"] == "Play"
    assert mobile_card["coaching_card_data"]["feedback"] == values["note"]
    assert mobile_card["coaching_card_data"]["metadata"]["author"] == {"name": create_user.display_name}
    assert session_client.get(own).status_code == 200
    settings.CUSTOMER_DIAGNOSTICS_ENABLED = True
    settings.CUSTOMER_DIAGNOSTICS_WORKSPACE = project.workspace.slug
    measurement = {
        "operation_id": "player-test-123",
        "workflow_step": "playbook-mobile-review",
        "occurred_at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "duration_ms": 250,
        "outcome": "ok",
    }
    with patch("plane.app.views.playbook_diagnostics.logger.info") as emit:
        steps = [
            "playbook-mobile-review",
            "playbook-mobile-open",
            "playbook-mobile-film-prepare",
            "playbook-mobile-hls-first-frame",
            "playbook-mobile-mp4-first-frame",
            "playbook-mobile-buffering",
        ]
        for index, step in enumerate(steps):
            event = {**measurement, "workflow_step": step, "operation_id": f"player-test-{index}"}
            assert session_client.post(own + "diagnostics/", event, format="json").status_code == 200
            assert emit.call_args.kwargs["extra"]["attributes"] == {"action": step}
        assert session_client.post(others + "diagnostics/", measurement, format="json").status_code == 404
        assert (
            session_client.post(own + "diagnostics/", {**measurement, "title": "private"}, format="json").status_code
            == 400
        )
        assert emit.call_count == len(steps)
    feed = mine_path
    mine = session_client.get(f"{feed}?card_type=play").json()["results"]
    own_card = next(row for row in mine if row["id"] == str(cards[first.id].id))
    assert all(row["roster_player_id"] == str(first.pk) for row in mine)
    assert own_card["play_stage"] == "shared"
    assert own_card["target_date"] == values["due_date"]
    assert own_card["coaching_card_data"]["card_type"] == "Play"
    assert own_card["coaching_card_data"]["feedback"] == values["note"]
    assert "recipient_ids" not in own_card["coaching_card_data"]
    assert "competition_film" not in own_card
    assert session_client.get(f"{feed}?card_type=coaching").json()["results"] == []
    assert (
        session_client.patch(own.replace("play-copy/", "progress/"), {"percent": 100}, format="json").status_code == 400
    )
    mobile_copy = session_client.get(f"{own}?view=mobile")
    assert mobile_copy.status_code == 200
    assert mobile_copy["Cache-Control"] == "private, no-store"
    assert session_client.get(f"{others}?view=mobile").status_code == 404
    blocks = mobile_copy.json()["blocks"]
    assert any("Catch at the elbow" in block["text"] for block in blocks)
    assert not any("Updated instructions" in block["text"] for block in blocks)
    diagram_url = next(block["url"] for block in blocks if block["kind"] == "image")
    public_request = APIClient()
    streamed_diagram = public_request.get(diagram_url)
    assert streamed_diagram.status_code == 200
    assert streamed_diagram["Content-Type"] == "image/webp"
    assert streamed_diagram["Cache-Control"] == "private, no-store"
    assert public_request.get(diagram_url.replace("/diagram.webp", "/video.mp4")).status_code == 404
    assert Issue.objects.get(pk=cards[first.id].id).state.lifecycle_role == "assigned"
    assert session_client.get(f"{own}images/1/")["Content-Type"] == "image/webp"
    assert session_client.get(f"{own}images/99/").status_code == 404
    assert session_client.get(others).status_code == 404
    assert session_client.get(f"{others}images/1/").status_code == 404
    assert session_client.get(copy).status_code == 403
    assert session_client.get(f"{url}plays/{play['id']}/").status_code == 403
    reviewed = session_client.post(f"{card_endpoint}review-complete/", {}, format="json")
    assert reviewed.status_code == 200, reviewed.data
    assert Issue.objects.get(pk=cards[first.id].id).state.lifecycle_role == "reviewed"
    assert Issue.objects.get(pk=cards[second.id].id).state.lifecycle_role == "assigned"
    studied = next(
        row
        for row in session_client.get(f"{feed}?card_type=play").json()["results"]
        if row["id"] == str(cards[first.id].id)
    )
    assert studied["play_stage"] == "studied"
    assert studied["coaching_card_data"]["review"]["viewed_at"]
    refreshed = session_client.get(mine_path).json()["results"]
    reviewed_card = next(row for row in refreshed if row["id"] == str(cards[first.id].id))
    assert reviewed_card["coaching_card_data"]["review"] == studied["coaching_card_data"]["review"]
    Issue.objects.filter(pk=cards[first.id].id).update(is_draft=True)
    assert str(cards[first.id].id) not in {row["id"] for row in session_client.get(mine_path).json()["results"]}
    assert session_client.get(own).status_code == 404
    Issue.objects.filter(pk=cards[first.id].id).update(is_draft=False)
    foreign_program, _ = make_program(project.workspace, "Other Team", "Basketball")
    PlaybookPublication.objects.filter(pk=batch.pk).update(project=foreign_program)
    assert str(cards[first.id].id) not in {row["id"] for row in session_client.get(mine_path).json()["results"]}
    assert session_client.post(f"{card_endpoint}review-complete/", {}, format="json").status_code == 404
    PlaybookPublication.objects.filter(pk=batch.pk).update(project=project)
    RosterPlayer.objects.filter(pk=first.pk).update(user=replacement)
    assert public_request.get(diagram_url).status_code == 404
    session_client.force_authenticate(user=replacement)
    assert session_client.get(mine_path).json()["results"] == []
    assert session_client.get(f"{feed}?card_type=play").json()["results"] == []
    assert session_client.get(own).status_code == 404
    assert session_client.get(f"{own}?view=mobile").status_code == 404
    assert session_client.post(f"{card_endpoint}review-complete/", {}, format="json").status_code == 404
    RosterPlayer.objects.filter(pk=first.pk).update(user=first.user)
    session_client.force_authenticate(user=playbook[2].member)
    summaries = session_client.get(f"{url}assignments/").json()["results"]
    assert [(entry["id"], entry["counts"]["shared"], entry["counts"]["studied"]) for entry in summaries] == [
        (new_publish.json()["publication_id"], 2, 0),
        (str(batch.pk), 1, 1),
    ]
    board_url = f"{url}assignments/board/"
    all_cards = session_client.get(board_url).json()
    assert all_cards["counts"]["shared"] == 3 and all_cards["counts"]["studied"] == 1
    work_items = session_client.get(
        f"{root}issues/", {"layout": "kanban", "coaching_cards": "true", "exclude_play_cards": "true"}
    )
    assert work_items.status_code == 200
    assert work_items.data["total_count"] == 0
    assert work_items.data["results"] == []
    focused = session_client.get(f"{board_url}?assignment_id={batch.pk}").json()
    assert set(row["id"] for row in focused["results"]) == {str(card.pk) for card in cards.values()}
    assert focused["assignment"]["id"] == str(batch.pk)
    assert session_client.get(f"{board_url}?assignment_id={uuid4()}").status_code == 404
    session_client.force_authenticate(user=first.user)
    assert session_client.get(board_url).status_code == 403


@pytest.fixture
def local_playbook_film(playbook, settings, tmp_path):
    project, _, _ = playbook
    settings.MEDIA_LIBRARY_ROOT = tmp_path
    package = tmp_path / "projects" / str(project.pk) / "packages" / "training"
    film = package / "artifacts" / "synthetic.mp4"
    film.parent.mkdir(parents=True)
    film.write_bytes(b"\x00\x00\x00\x18ftypisom" + bytes(80))
    (package / "manifest.json").write_text(
        json.dumps(
            {
                "artifacts": [
                    {"name": "synthetic", "format": "mp4", "title": "Synthetic drill", "path": str(film)},
                    {"name": "remote", "format": "mp4", "path": "https://fixture.invalid/clip.mp4"},
                    {"name": "hls", "format": "hls", "path": str(film.with_suffix(".m3u8"))},
                ]
            }
        )
    )
    return film


def test_film_approval_requires_coach_admin_confirmation_and_supported_storage(
    session_client, playbook, local_playbook_film
):
    project, url, membership = playbook
    coach = membership.member
    approval_url = f"{url}film-approvals/"
    film = {"package_id": "training", "artifact_id": "synthetic"}
    payload = {**film, "approval_reference": "Synthetic contract fixture", "confirms_player_sharing": True}
    assert session_client.post(approval_url, payload, format="json").status_code == 403
    ProjectMember.objects.filter(project=project, member=coach).update(role=20)
    assert (
        session_client.post(approval_url, {**payload, "confirms_player_sharing": False}, format="json").status_code
        == 400
    )
    assert session_client.post(approval_url, {**payload, "approval_reference": " "}, format="json").status_code == 400
    for artifact in ("remote", "hls"):
        assert session_client.post(approval_url, {**payload, "artifact_id": artifact}, format="json").status_code == 404
    response = session_client.post(approval_url, payload, format="json")
    assert response.status_code == 201, response.data
    approval_id = response.json()["id"]
    assert PlaybookFilmApproval.objects.get(pk=approval_id).created_by_id == coach.pk
    assert session_client.post(approval_url, payload, format="json").json()["id"] == approval_id
    checked = session_client.post(f"{approval_url}status/", {"items": [film]}, format="json").json()
    assert checked["results"][0]["state"] == "approved"
    local_playbook_film.write_bytes(local_playbook_film.read_bytes() + b"replacement")
    checked = session_client.post(f"{approval_url}status/", {"items": [film]}, format="json").json()
    assert checked["results"][0]["state"] == "unapproved"
    changed = session_client.post(approval_url, payload, format="json")
    assert changed.status_code == 201, changed.data
    assert changed.json()["id"] != approval_id
    assert PlaybookFilmApproval.objects.get(pk=approval_id).revoked_by_id == coach.pk


def test_published_film_is_private_and_revocation_does_not_change_the_play(
    session_client, playbook, complete_draft, local_playbook_film, workspace
):
    project, url, membership = playbook
    coach = membership.member
    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    approval_url = f"{url}film-approvals/"
    ProjectMember.objects.filter(project=project, member=coach).update(role=20)
    approval_payload = {
        "package_id": "training",
        "artifact_id": "synthetic",
        "confirms_player_sharing": True,
        "approval_reference": "Synthetic playback fixture",
    }
    approval = session_client.post(approval_url, approval_payload, format="json").json()["id"]
    player = linked_play_recipient(project, "Film Guard")
    other = linked_play_recipient(project, "Other Film Guard")
    play_url = f"{url}plays/{play['id']}/"
    selection = {"expected_revision": 1, "player_ids": [str(player.pk)]}
    preview = session_client.post(f"{play_url}recipient-preview/", selection, format="json").json()
    values = {
        **selection,
        "request_id": str(uuid4()),
        "preview_player_ids": [str(player.pk)],
        "recipient_version": preview["recipient_version"],
        "title": "Review synthetic drill",
    }
    other_program, _ = make_program(workspace, "Other Film", "Basketball")
    foreign = PlaybookFilmApproval.objects.create(
        project=other_program,
        package_id="training",
        artifact_id="synthetic",
        title="Foreign",
        asset_version="0" * 64,
        approval_reference="Other Program",
    )
    endpoint = f"{play_url}publish/"
    assert (
        session_client.post(endpoint, {**values, "film_approval_ids": [str(foreign.pk)]}, format="json").status_code
        == 400
    )
    assert not PlaybookPublication.objects.filter(project=project).exists()
    published = session_client.post(endpoint, {**values, "film_approval_ids": [approval]}, format="json")
    assert published.status_code == 201, published.data
    card = published.json()["card_ids"][0]
    copy = f"{url}cards/{card}/copy/"
    player_root = url.replace("/api/", "/api/player/").replace("/playbook/", "/")
    player_copy = f"{player_root}activities/{card}/play-copy/"
    before = session_client.get(copy).json()
    assert before["film"] == [{"index": 1, "title": "Synthetic drill", "playback_url": f"{copy}film/1/"}]
    assert str(local_playbook_film) not in json.dumps(before)
    session_client.force_authenticate(user=other.user)
    assert session_client.get(f"{player_copy}film/1/").status_code == 404
    session_client.force_authenticate(user=player.user)
    response = session_client.get(f"{player_copy}film/1/", HTTP_RANGE="bytes=0-7")
    assert response.status_code == 206
    assert response["Content-Type"] == "video/mp4"
    assert response["Cache-Control"] == "private, no-store"
    assert b"".join(response.streaming_content) == local_playbook_film.read_bytes()[:8]
    signed_film = session_client.get(f"{player_copy}?view=mobile").json()["film"]
    assert len(signed_film) == 1 and signed_film[0]["title"] == "Synthetic drill"
    signed_response = APIClient().get(signed_film[0]["url"], HTTP_RANGE="bytes=0-7")
    assert signed_response.status_code == 206
    assert b"".join(signed_response.streaming_content) == local_playbook_film.read_bytes()[:8]
    session_client.force_authenticate(user=coach)
    assert session_client.post(f"{approval_url}{approval}/revoke/", {}, format="json").status_code == 204
    assert session_client.post(approval_url, approval_payload, format="json").json()["id"] != approval
    assert session_client.get(copy).json() == {**before, "film": [{**before["film"][0], "playback_url": None}]}
    rejected = session_client.post(
        endpoint, {**values, "request_id": str(uuid4()), "film_approval_ids": [approval]}, format="json"
    )
    assert rejected.status_code == 400
    assert "changed or lost approval" in rejected.json()["film_approval_ids"]
    assert PlaybookPublication.objects.filter(project=project).count() == 1
    session_client.force_authenticate(user=player.user)
    assert session_client.get(f"{player_copy}film/1/").status_code == 404
    assert session_client.get(f"{player_copy}?view=mobile").json()["film"] == []
    assert APIClient().get(signed_film[0]["url"]).status_code == 404


def test_managed_hls_can_be_approved_published_and_streamed_to_the_assignee(
    session_client, playbook, complete_draft, local_playbook_film, settings, tmp_path
):
    from plane.utils.media_library import transcode_asset_id

    project, url, membership = playbook
    coach = membership.member
    ProjectMember.objects.filter(project=project, member=coach).update(role=20)
    settings.MEDIA_TRANSCODE_OUTPUT_BASE_URL = "/api/blobs/media"
    settings.MEDIA_TRANSCODE_OUTPUT_ROOT = tmp_path / "transcoded"
    artifact_id = "managed-hls"
    asset_id = transcode_asset_id(project.pk, "training", artifact_id)
    output = settings.MEDIA_TRANSCODE_OUTPUT_ROOT / asset_id
    variant = output / "render"
    variant.mkdir(parents=True)
    master = output / "master.m3u8"
    master.write_text("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nrender/video.m3u8\n")
    (variant / "video.m3u8").write_text('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4.0,\npart.m4s\n#EXT-X-ENDLIST\n')
    (variant / "init.mp4").write_bytes(bytes(range(16)))
    (variant / "part.m4s").write_bytes(bytes(range(32)))
    manifest_path = local_playbook_film.parent.parent / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    artifact = {
        "name": artifact_id,
        "title": "Managed drill",
        "path": f"/api/blobs/media/{asset_id}/master.m3u8",
        "format": "m3u8",
        "action": "play_hls",
    }
    manifest["artifacts"].extend([artifact, {**artifact, "name": "unmatched-output"}])
    manifest_path.write_text(json.dumps(manifest))

    approval_url = f"{url}film-approvals/"
    film = {"package_id": "training", "artifact_id": artifact_id}
    status = f"{approval_url}status/"
    checked = session_client.post(status, {"items": [film, {**film, "artifact_id": "unmatched-output"}]}, format="json")
    assert [row["state"] for row in checked.json()["results"]] == ["unapproved", "unavailable"]
    approval_payload = {**film, "confirms_player_sharing": True, "approval_reference": "Managed HLS fixture"}
    approval = session_client.post(approval_url, approval_payload, format="json")
    assert approval.status_code == 201, approval.data
    approval_id = approval.json()["id"]
    assert session_client.post(status, {"items": [film]}, format="json").json()["results"][0]["state"] == "approved"

    route, draft = complete_draft
    play = session_client.post(f"{route}create-page/", {"expected_revision": draft["revision"]}, format="json").json()
    player = linked_play_recipient(project, "HLS Guard")
    other = linked_play_recipient(project, "Other HLS Guard")
    play_url = f"{url}plays/{play['id']}/"
    selection = {"expected_revision": 1, "player_ids": [str(player.pk)]}
    preview = session_client.post(f"{play_url}recipient-preview/", selection, format="json").json()
    published = session_client.post(
        f"{play_url}publish/",
        {
            **selection,
            "request_id": str(uuid4()),
            "preview_player_ids": [str(player.pk)],
            "recipient_version": preview["recipient_version"],
            "title": "Review managed drill",
            "film_approval_ids": [approval_id],
        },
        format="json",
    )
    assert published.status_code == 201, published.data
    card = published.json()["card_ids"][0]
    coach_copy = f"{url}cards/{card}/copy/"
    coach_hls = f"{coach_copy}film/1/hls/"
    coach_film = session_client.get(coach_copy).json()["film"][0]
    assert coach_film["playback_url"] == f"{coach_hls}master.m3u8"
    assert coach_film["content_type"] == "hls"
    assert session_client.get(coach_film["playback_url"]).content == master.read_bytes()
    assert session_client.get(f"{coach_copy}film/1/").status_code == 404

    player_root = url.replace("/api/", "/api/player/").replace("/playbook/", "/")
    player_copy = f"{player_root}activities/{card}/play-copy/"
    playback = f"{player_copy}film/1/playback/"
    session_client.force_authenticate(user=other.user)
    assert session_client.get(playback).status_code == 404
    session_client.force_authenticate(user=player.user)
    assert session_client.get(player_copy).json()["film"] == [
        {"index": 1, "title": "Managed drill", "playback_url": None, "hls_playback_url": playback}
    ]
    assert session_client.get(f"{player_copy}?view=mobile").json()["film"] == []
    grant = session_client.get(playback).json()
    assert grant["delivery"] == "signed" and grant["content_type"] == "hls"
    assert asset_id not in grant["source_url"]
    endpoint = grant["source_url"].removesuffix("master.m3u8")
    master_response = APIClient().get(grant["source_url"])
    assert master_response.content == master.read_bytes()
    assert master_response["Content-Type"] == "application/vnd.apple.mpegurl"
    assert master_response["Cache-Control"] == "private, no-store"
    assert APIClient().get(f"{endpoint}render/video.m3u8").content == (variant / "video.m3u8").read_bytes()
    segment = APIClient().get(f"{endpoint}render/part.m4s", HTTP_RANGE="bytes=0-3")
    assert segment.status_code == 206
    assert b"".join(segment.streaming_content) == bytes(range(4))

    master.write_text(master.read_text() + "# Replaced by a newer managed export\n")
    assert session_client.get(playback).status_code == 404
    assert APIClient().get(f"{endpoint}render/part.m4s").status_code == 404
    session_client.force_authenticate(user=coach)
    refreshed = session_client.post(approval_url, approval_payload, format="json")
    assert refreshed.status_code == 201 and refreshed.json()["id"] != approval_id
    assert session_client.get(coach_copy).json()["film"][0]["playback_url"] is None
