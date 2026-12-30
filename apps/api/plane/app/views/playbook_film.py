from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response

from plane.app.views.playbook import DraftPagination, DraftSerializer, FilmReference, PlaybookAPIView
from plane.db.models import PlaybookFilmApproval, Project
from plane.utils.playbook import can_author_playbook_drafts
from plane.utils.playbook_film import approved_video, can_manage_film, checked_film_playlist, local_play_video


class FilmApprovalRequest(FilmReference):
    confirms_player_sharing = serializers.BooleanField()
    approval_reference = serializers.CharField(max_length=240)

    def validate_confirms_player_sharing(self, value):
        if not value:
            raise serializers.ValidationError("Confirm this version is approved to share with Program players.")
        return value


class FilmApprovalStatus(DraftSerializer):
    items = FilmReference(many=True, max_length=24)


def film_summary(record):
    return {"id": record.pk, "package_id": record.package_id, "artifact_id": record.artifact_id, "title": record.title}


def lock_approval_project(view):
    project = Project.objects.select_for_update().get(pk=view.project.pk)
    if not can_author_playbook_drafts(view.request.user, project) or not can_manage_film(view.request.user, project):
        raise PermissionDenied("Film approval requires an active Program Admin with Playbook access.")
    return project


class PlaybookFilmApprovalEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id):
        query = (request.query_params.get("q") or "").strip()[:100]
        records = PlaybookFilmApproval.objects.filter(project=self.project)
        if ids := request.query_params.getlist("id"):
            keys = serializers.ListField(child=serializers.UUIDField(), max_length=8).run_validation(ids)
            records = records.filter(pk__in=keys)
        else:
            records = records.filter(revoked_at__isnull=True)
        if query:
            records = records.filter(title__icontains=query)
        paginator = DraftPagination()
        page = paginator.paginate_queryset(records, request)
        result = []
        for row in page:
            try:
                approved_video(row)
                available = True
            except NotFound:
                available = False
            result.append({**film_summary(row), "available": available})
        response = paginator.get_paginated_response(result)
        response.data["can_approve"] = can_manage_film(request.user, self.project)
        return response

    @transaction.atomic
    def post(self, request, slug, project_id):
        form = FilmApprovalRequest(data=request.data)
        form.is_valid(raise_exception=True)
        project = lock_approval_project(self)
        values = form.validated_data
        package_id, artifact_id = values["package_id"], values["artifact_id"]
        asset, title = local_play_video(project.id, package_id, artifact_id, allow_hls=True)
        if asset.is_hls:
            checked_film_playlist(asset)
        else:
            with asset.open() as handle:
                if handle.read(12)[4:8] != b"ftyp":
                    raise serializers.ValidationError({"film": "Choose a valid local MP4 export."})
        existing = PlaybookFilmApproval.objects.filter(
            project=project, package_id=package_id, artifact_id=artifact_id, revoked_at__isnull=True
        ).first()
        if existing and existing.asset_version == asset.version:
            return Response(film_summary(existing))
        if existing:
            existing.revoked_at = timezone.now()
            existing.revoked_by = request.user
            existing.save(update_fields=["revoked_at", "revoked_by", "updated_at"])
        approval = PlaybookFilmApproval(
            project=project,
            package_id=package_id,
            artifact_id=artifact_id,
            asset_version=asset.version,
            title=title,
            approval_reference=values["approval_reference"],
        )
        approval.save(created_by_id=request.user.pk)
        return Response(film_summary(approval), status=status.HTTP_201_CREATED)


class PlaybookFilmStatusEndpoint(PlaybookAPIView):
    def post(self, request, slug, project_id):
        form = FilmApprovalStatus(data=request.data)
        form.is_valid(raise_exception=True)
        items = form.validated_data["items"]
        versions = {
            (row.package_id, row.artifact_id): row
            for row in PlaybookFilmApproval.objects.filter(
                project=self.project,
                package_id__in={row["package_id"] for row in items},
                artifact_id__in={row["artifact_id"] for row in items},
                revoked_at__isnull=True,
            )
        }
        result = []
        for item in items:
            current = versions.get((item["package_id"], item["artifact_id"]))
            try:
                asset, title = local_play_video(project_id, **item, allow_hls=True)
            except NotFound:
                result.append({**item, "state": "unavailable", "id": None})
                continue
            approved = current is not None and current.asset_version == asset.version
            result.append(
                {
                    **item,
                    "title": title,
                    "state": "approved" if approved else "unapproved",
                    "id": current.pk if approved else None,
                }
            )
        return Response({"results": result, "can_approve": can_manage_film(request.user, self.project)})


class PlaybookRevokeFilmEndpoint(PlaybookAPIView):
    @transaction.atomic
    def post(self, request, slug, project_id, approval_id):
        project = lock_approval_project(self)
        approval = get_object_or_404(PlaybookFilmApproval, pk=approval_id, project=project)
        if approval.revoked_at is None:
            approval.revoked_at = timezone.now()
            approval.revoked_by = request.user
            approval.save(update_fields=["revoked_at", "revoked_by", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)
