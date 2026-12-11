import pytest

from plane.db.models import Project, ProjectMember, RosterGroup, RosterPlayer, User, WorkspaceMember


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def linked_player(project, name):
    user = User.objects.create(email=f"{name.lower()}@example.com", username=name.lower())
    ProjectMember.objects.create(project=project, member=user, role=1)
    return RosterPlayer.objects.create(project=project, player_name=name, user=user)


@pytest.fixture
def program(workspace, create_user):
    project = Project.objects.create(name="Roster Groups", identifier="GROUPS", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/roster/groups/"
    return project, url


def test_create_edit_duplicate_delete_and_restore(session_client, program, create_user):
    project, url = program
    player = linked_player(project, "Avery")
    response = session_client.post(
        url, {"name": "  First team ", "player_ids": [str(player.id)], "manager_id": str(create_user.id)}, format="json"
    )
    assert response.status_code == 201, response.data
    original = response.json()
    assert original["name"] == "First team"
    assert "kind" not in original
    assert original["player_ids"] == [str(player.id)]
    assert original["manager_name"] == create_user.display_name

    detail = f"{url}{original['id']}/"
    updated = session_client.patch(detail, {"description": "Game week", "color": "#43b05c"}, format="json")
    assert updated.status_code == 200, updated.data
    copy = session_client.post(f"{detail}duplicate/")
    assert copy.status_code == 201, copy.data
    assert copy.json()["name"] == "First team (copy)"
    assert copy.json()["description"] == "Game week"
    assert copy.json()["player_ids"] == [str(player.id)]

    assert session_client.delete(detail).status_code == 204
    assert [group["id"] for group in session_client.get(url).json()["groups"]] == [copy.json()["id"]]
    restored = session_client.post(f"{detail}restore/")
    assert restored.status_code == 200, restored.data
    assert restored.json()["player_ids"] == [str(player.id)]
    assert RosterPlayer.objects.filter(pk=player.id).exists()


def test_group_creator_is_the_authenticated_author(session_client, program, create_user):
    project, url = program
    colleague = User.objects.create(email="colleague@example.com", username="colleague", display_name="Colleague")
    WorkspaceMember.objects.create(workspace=project.workspace, member=colleague, role=20)
    ProjectMember.objects.create(project=project, member=colleague, role=20)

    created = session_client.post(
        url, {"name": "First team", "manager_id": str(colleague.id), "created_by": str(colleague.id)}, format="json"
    )
    assert created.status_code == 201, created.data
    original = created.json()
    assert original["manager_name"] == colleague.display_name
    assert original["created_by"] == str(create_user.id)
    assert original["created_by_name"] == create_user.display_name

    session_client.force_authenticate(user=colleague)
    detail = f"{url}{original['id']}/"
    edited = session_client.patch(detail, {"name": "Starting team", "created_by": str(colleague.id)}, format="json")
    assert edited.status_code == 200, edited.data
    assert edited.json()["created_by"] == original["created_by"]
    copied = session_client.post(f"{detail}duplicate/")
    assert copied.status_code == 201, copied.data
    assert copied.json()["created_by"] == str(colleague.id)
    assert copied.json()["created_by_name"] == colleague.display_name


def test_legacy_kind_values_are_ignored(session_client, program):
    _, url = program
    result = session_client.post(url, {"name": "First team", "kind": "unit"}, format="json")
    assert result.status_code == 201
    group_id = result.json()["id"]
    assert "kind" not in result.json()

    result = session_client.patch(f"{url}{group_id}/", {"kind": "travel"}, format="json")
    assert result.status_code == 200
    assert "kind" not in result.json()
    assert RosterGroup.objects.get(pk=group_id).kind == RosterGroup.Kind.CUSTOM


def test_move_and_undo_preserve_existing_target_members_without_overwriting_new_changes(session_client, program):
    project, url = program
    player_ids = [str(linked_player(project, name).id) for name in ("Avery", "Drew", "Lee")]
    source = session_client.post(url, {"name": "Offense", "player_ids": player_ids[:2]}, format="json").json()
    target = session_client.post(url, {"name": "Travel", "player_ids": player_ids[:1]}, format="json").json()
    membership_url = f"{url}memberships/"

    def members():
        return {group["id"]: set(group["player_ids"]) for group in session_client.get(url).json()["groups"]}

    move = {
        "add": {"group_id": target["id"], "player_ids": player_ids[:2]},
        "remove": {"group_id": source["id"], "player_ids": player_ids[:2]},
    }
    response = session_client.post(membership_url, move, format="json")
    assert response.status_code == 200, response.data
    assert response.json()["added"] == 1
    assert response.json()["removed"] == 2
    assert members() == {source["id"]: set(), target["id"]: set(player_ids[:2])}
    undo = session_client.post(membership_url, response.json()["undo"], format="json")
    assert undo.status_code == 200, undo.data
    assert members() == {source["id"]: set(player_ids[:2]), target["id"]: {player_ids[0]}}

    response = session_client.post(membership_url, move, format="json")
    undo_payload = response.json()["undo"]
    change = {"add": {"group_id": target["id"], "player_ids": [player_ids[2]]}}
    assert session_client.post(membership_url, change, format="json").status_code == 200
    assert session_client.post(membership_url, undo_payload, format="json").status_code == 409
    assert members() == {source["id"]: set(), target["id"]: set(player_ids)}


def test_group_membership_rejects_players_outside_the_current_roster(session_client, program, workspace):
    project, url = program
    other = Project.objects.create(name="Other program", identifier="OTHER", workspace=workspace)
    outside = RosterPlayer.objects.create(project=other, player_name="Outside")
    pending = RosterPlayer.objects.create(project=project, player_name="Pending", status="pending")
    unlinked = RosterPlayer.objects.create(project=project, player_name="Unlinked")
    current = linked_player(project, "Current")
    for player in (outside, pending, unlinked):
        result = session_client.post(url, {"name": "Unit", "player_ids": [str(player.id)]}, format="json")
        assert result.status_code == 400, result.data

    group = session_client.post(url, {"name": "Unit", "player_ids": [str(current.id)]}, format="json").json()
    current.status = "inactive"
    current.save()
    assert session_client.get(url).json()["groups"][0]["player_ids"] == []
    current.status = "active"
    current.save()
    assert session_client.get(url).json()["groups"][0]["player_ids"] == group["player_ids"]

    added = session_client.post(
        f"{url}memberships/",
        {"add": {"group_id": group["id"], "player_ids": [str(unlinked.id)]}},
        format="json",
    )
    assert added.status_code == 400, added.data

    linked_account = current.user
    current.user = None
    current.save(update_fields=["user"])
    assert session_client.get(url).json()["groups"][0]["player_ids"] == []
    assert RosterGroup.objects.get(pk=group["id"]).players.filter(pk=current.pk).exists()

    current.user = linked_account
    current.save(update_fields=["user"])
    assert session_client.get(url).json()["groups"][0]["player_ids"] == group["player_ids"]


def test_only_program_staff_can_access_groups(session_client, program):
    project, url = program
    guest = User.objects.create(email="group-guest@example.com", username="group-guest")
    WorkspaceMember.objects.create(workspace=project.workspace, member=guest, role=5)
    ProjectMember.objects.create(project=project, member=guest, role=5)
    session_client.force_authenticate(user=guest)
    assert session_client.get(url).status_code == 403
    assert session_client.post(url, {"name": "Guest group"}, format="json").status_code == 403
