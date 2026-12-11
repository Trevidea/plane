from django.db import transaction
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response

from plane.app.permissions import ROLE, ProjectEntityPermission, allow_permission
from plane.app.views.base import BaseViewSet
from plane.db.models import Project, ProjectMember, RosterGroup, RosterPlayerStatus
from plane.utils.roster_membership import eligible_roster_group_players


MANAGERS = [ROLE.ADMIN, ROLE.MEMBER]


class MembershipConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "A group changed after it was loaded. Refresh to see its current members."


def staff_members(project_id):
    return ProjectMember.objects.filter(
        project_id=project_id, is_active=True, member__is_active=True, role__in=[role.value for role in MANAGERS]
    )


class GroupDetails(serializers.ModelSerializer):
    color = serializers.RegexField(r"^#[0-9a-fA-F]{6}\Z", required=False)
    manager_id = serializers.UUIDField(required=False, allow_null=True)

    def validate_manager_id(self, value):
        if value and not staff_members(self.context["project_id"]).filter(member_id=value).exists():
            raise ValidationError("Choose a staff member from this program.")
        return value

    class Meta:
        model = RosterGroup
        fields = ("name", "description", "color", "manager_id")


class CreateGroup(GroupDetails):
    player_ids = serializers.ListField(child=serializers.UUIDField(), required=False)

    class Meta(GroupDetails.Meta):
        fields = (*GroupDetails.Meta.fields, "player_ids")


class MembershipChange(serializers.Serializer):
    group_id = serializers.UUIDField()
    player_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=False)
    expected_updated_at = serializers.DateTimeField(required=False)

    def validate_player_ids(self, value):
        return set(value)


class MembershipChanges(serializers.Serializer):
    add = MembershipChange(required=False)
    remove = MembershipChange(required=False)

    def validate(self, attrs):
        if not attrs:
            raise ValidationError("Choose a membership change.")
        if "add" in attrs and "remove" in attrs and attrs["add"]["group_id"] == attrs["remove"]["group_id"]:
            raise ValidationError("Choose different groups when moving players.")
        return attrs


class RosterGroupViewSet(BaseViewSet):
    model = RosterGroup
    permission_classes = [ProjectEntityPermission]

    def get_queryset(self):
        return (
            RosterGroup.objects.filter(project_id=self.project_id, project__workspace__slug=self.workspace_slug)
            .select_related("manager", "created_by")
            .prefetch_related(Prefetch("players", queryset=eligible_roster_group_players(self.project_id).only("id")))
        )

    def lock_project(self):
        return get_object_or_404(
            Project.objects.select_for_update(), pk=self.project_id, workspace__slug=self.workspace_slug
        )

    def group_data(self, group):
        return {
            "id": group.id,
            **GroupDetails(group).data,
            "manager_name": group.manager.display_name if group.manager else None,
            "created_by": group.created_by_id,
            "created_by_name": group.created_by.display_name if group.created_by else None,
            "player_ids": [player.pk for player in group.players.all()],
            "created_at": group.created_at,
            "updated_at": group.updated_at,
        }

    def group_response(self, group_id, status_code=status.HTTP_200_OK):
        group = get_object_or_404(self.get_queryset(), pk=group_id)
        return Response(self.group_data(group), status=status_code)

    def validate_players(self, player_ids):
        eligible = eligible_roster_group_players(self.project_id)
        valid = set(eligible.filter(pk__in=player_ids).values_list("pk", flat=True))
        if valid != player_ids:
            raise ValidationError(
                {"player_ids": ["Select linked players from this program. Refresh the roster and try again."]}
            )

    @allow_permission(MANAGERS)
    def list(self, request, slug, project_id):
        staff = staff_members(project_id).order_by("member__display_name", "member_id")
        return Response(
            {
                "groups": [self.group_data(group) for group in self.get_queryset()],
                "managers": [
                    {"id": user_id, "name": name}
                    for user_id, name in staff.values_list("member_id", "member__display_name")
                ],
            }
        )

    @allow_permission(MANAGERS)
    @transaction.atomic
    def create(self, request, slug, project_id):
        project = self.lock_project()
        form = CreateGroup(data=request.data, context={"project_id": project_id})
        form.is_valid(raise_exception=True)
        values = dict(form.validated_data)
        player_ids = set(values.pop("player_ids", []))
        self.validate_players(player_ids)
        group = RosterGroup(project=project, **values)
        group.save(force_insert=True, created_by_id=request.user.pk)
        group.players.add(*player_ids)
        return self.group_response(group.pk, status.HTTP_201_CREATED)

    @allow_permission(MANAGERS)
    @transaction.atomic
    def partial_update(self, request, slug, project_id, pk):
        project = self.lock_project()
        group = get_object_or_404(RosterGroup.objects, project=project, pk=pk)
        form = GroupDetails(group, data=request.data, partial=True, context={"project_id": project_id})
        form.is_valid(raise_exception=True)
        for field, value in form.validated_data.items():
            setattr(group, field, value)
        group.updated_by = request.user
        group.save(disable_auto_set_user=True)
        return self.group_response(group.pk)

    @allow_permission(MANAGERS)
    @transaction.atomic
    def duplicate(self, request, slug, project_id, pk):
        project = self.lock_project()
        source = get_object_or_404(RosterGroup.objects, project=project, pk=pk)
        group = RosterGroup(
            project=project,
            name=f"{source.name[:113]} (copy)",
            description=source.description,
            color=source.color,
            manager_id=source.manager_id,
        )
        group.save(force_insert=True, created_by_id=request.user.pk)
        group.players.add(*source.players.exclude(status=RosterPlayerStatus.REMOVED).values_list("pk", flat=True))
        return self.group_response(group.pk, status.HTTP_201_CREATED)

    @allow_permission(MANAGERS)
    @transaction.atomic
    def destroy(self, request, slug, project_id, pk):
        project = self.lock_project()
        group = get_object_or_404(RosterGroup.objects, project=project, pk=pk)
        group.deleted_at = timezone.now()
        group.save(update_fields=["deleted_at", "updated_at", "updated_by"])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @allow_permission(MANAGERS)
    @transaction.atomic
    def restore(self, request, slug, project_id, pk):
        project = self.lock_project()
        group = get_object_or_404(RosterGroup.all_objects, project=project, pk=pk, deleted_at__isnull=False)
        group.deleted_at = None
        group.save(update_fields=["deleted_at", "updated_at", "updated_by"])
        return self.group_response(group.pk)

    @allow_permission(MANAGERS)
    @transaction.atomic
    def change_memberships(self, request, slug, project_id):
        project = self.lock_project()
        form = MembershipChanges(data=request.data)
        form.is_valid(raise_exception=True)
        counts = {"added": 0, "removed": 0}
        undo = {}
        affected_groups = []
        for action, change in form.validated_data.items():
            group = get_object_or_404(RosterGroup.objects, project=project, pk=change["group_id"])
            affected_groups.append(group.id)
            if "expected_updated_at" in change and change["expected_updated_at"] != group.updated_at:
                raise MembershipConflict()
            player_ids = change["player_ids"]
            existing = set(group.players.filter(pk__in=player_ids).values_list("pk", flat=True))
            if action == "add":
                self.validate_players(player_ids)
                changed = player_ids - existing
                group.players.add(*changed)
                counts["added"] = len(changed)
                reverse = "remove"
            else:
                changed = existing
                group.players.remove(*changed)
                counts["removed"] = len(changed)
                reverse = "add"
            if changed:
                group.save(update_fields=["updated_at", "updated_by"])
                undo[reverse] = {
                    "group_id": group.id,
                    "player_ids": sorted(changed),
                    "expected_updated_at": group.updated_at,
                }
        groups = self.get_queryset().filter(pk__in=affected_groups)
        return Response({**counts, "undo": undo, "groups": [self.group_data(group) for group in groups]})
