from collections.abc import Mapping
from uuid import UUID

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.db.models import PlaybookDiagram, PlaybookDraft, PlaybookEntry, Project
from plane.utils.playbook import can_author_playbook_drafts, playbook_form_config


class DraftSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unknown = data.keys() - self.fields.keys()
            if unknown:
                raise serializers.ValidationError({key: ["Unexpected field."] for key in sorted(unknown)})
        return super().to_internal_value(data)


class Basics(DraftSerializer):
    name = serializers.CharField(max_length=255, allow_blank=True, required=False)
    unit = serializers.CharField(max_length=80, allow_blank=True, required=False)
    category = serializers.CharField(max_length=80, allow_blank=True, required=False)
    labels = serializers.ListField(child=serializers.CharField(max_length=80), max_length=20, required=False)
    call = serializers.CharField(max_length=240, allow_blank=True, required=False)
    hand_signal = serializers.CharField(max_length=240, allow_blank=True, required=False)
    entry = serializers.CharField(max_length=500, allow_blank=True, required=False)


class Assignment(DraftSerializer):
    position = serializers.CharField(max_length=80, allow_blank=True, required=False)
    job = serializers.CharField(max_length=500, allow_blank=True, required=False)
    key_point = serializers.CharField(max_length=300, allow_blank=True, required=False)
    not_in_play = serializers.BooleanField(required=False)


class Counter(DraftSerializer):
    if_they = serializers.CharField(max_length=300, allow_blank=True, required=False)
    we = serializers.CharField(max_length=300, allow_blank=True, required=False)


class FilmReference(DraftSerializer):
    package_id = serializers.RegexField(r"^[A-Za-z0-9_-]+\Z", max_length=200)
    artifact_id = serializers.RegexField(r"^[A-Za-z0-9_.-]+\Z", max_length=255)


class SequenceStep(DraftSerializer):
    id = serializers.UUIDField()
    text = serializers.CharField(max_length=500, allow_blank=True)

    def to_internal_value(self, data):
        if isinstance(data, str):
            return self.fields["text"].run_validation(data)
        value = super().to_internal_value(data)
        return {**value, "id": str(value["id"])}


def sequence_slots(content):
    return [step["id"] for step in content.get("sequence", []) if isinstance(step, dict)]


def diagram_slot(request):
    key = request.query_params.get("step")
    if key is None:
        return "main"
    try:
        return str(UUID(key))
    except ValueError as exc:
        raise NotFound("Diagram not found.") from exc


class PlaybookDraftContent(DraftSerializer):
    basics = Basics(required=False)
    assignments = Assignment(many=True, max_length=40, required=False)
    sequence = serializers.ListField(child=SequenceStep(), max_length=24, required=False)
    counters = Counter(many=True, max_length=24, required=False)
    coaching_points = serializers.ListField(
        child=serializers.CharField(max_length=400, allow_blank=True), max_length=24, required=False
    )
    use_when = serializers.ListField(
        child=serializers.CharField(max_length=400, allow_blank=True), max_length=24, required=False
    )
    diagram_caption = serializers.CharField(max_length=400, allow_blank=True, required=False)
    film = FilmReference(many=True, max_length=8, required=False)

    def validate_sequence(self, steps):
        slots = sequence_slots({"sequence": steps})
        if len(set(slots)) != len(slots):
            raise serializers.ValidationError("Each sequence step needs a unique ID.")
        return steps


class CreateDraft(DraftSerializer):
    content = PlaybookDraftContent(required=False)


class Revision(DraftSerializer):
    expected_revision = serializers.IntegerField(min_value=1, max_value=2**31 - 1)


class SaveDraft(Revision):
    content = PlaybookDraftContent()


class DraftSummary(serializers.ModelSerializer):
    name = serializers.CharField(source="content.basics.name", default="")

    class Meta:
        model = PlaybookDraft
        fields = ("id", "name", "revision", "created_at", "updated_at")


class DraftDetails(DraftSummary):
    has_diagram = serializers.SerializerMethodField()
    illustrated_steps = serializers.SerializerMethodField()

    def get_has_diagram(self, draft):
        return PlaybookDiagram.objects.filter(draft=draft, slot="main").exists()

    def get_illustrated_steps(self, draft):
        return list(PlaybookDiagram.objects.filter(draft=draft).exclude(slot="main").values_list("slot", flat=True))

    class Meta(DraftSummary.Meta):
        fields = (*DraftSummary.Meta.fields, "content", "has_diagram", "illustrated_steps")


class DraftPagination(PageNumberPagination):
    page_size = 25


class PlaybookAPIView(BaseAPIView):
    authentication_classes = [SessionAuthentication]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        self.project = get_object_or_404(
            Project, pk=kwargs["project_id"], workspace__slug=kwargs["slug"], workspace__deleted_at__isnull=True
        )
        if not can_author_playbook_drafts(request.user, self.project):
            raise PermissionDenied(
                "Playbook access requires active Admin or Member roles in this workspace and program."
            )

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response

    def drafts(self):
        return PlaybookDraft.objects.filter(
            project=self.project, workspace_id=self.project.workspace_id, author=self.request.user
        )

    def open_draft(self, draft_id, *, lock=False):
        drafts = self.drafts()
        draft = get_object_or_404(drafts.select_for_update() if lock else drafts, pk=draft_id)
        if PlaybookEntry.objects.filter(source_draft=draft).exists():
            raise NotFound("This draft has already been created as a play.")
        return draft


def revision_conflict():
    return Response(
        {"code": "draft_conflict", "detail": "This item changed. Reload it before saving again."},
        status=status.HTTP_409_CONFLICT,
    )


def advance_draft(draft, user, *, fields=()):
    draft.revision += 1
    draft.updated_by = user
    draft.updated_at = timezone.now()
    draft.save(update_fields=[*fields, "revision", "updated_by", "updated_at"], disable_auto_set_user=True)


class PlaybookConfigEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id):
        return Response(playbook_form_config(self.project.sport))


class PlaybookDraftsEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id):
        paginator = DraftPagination()
        page = paginator.paginate_queryset(self.drafts().filter(entry__isnull=True), request)
        return paginator.get_paginated_response(DraftSummary(page, many=True).data)

    def post(self, request, slug, project_id):
        form = CreateDraft(data=request.data)
        form.is_valid(raise_exception=True)
        draft = PlaybookDraft(project=self.project, author=request.user, content=form.validated_data.get("content", {}))
        draft.save(created_by_id=request.user.pk)
        return Response(DraftDetails(draft).data, status=status.HTTP_201_CREATED)


class PlaybookDraftEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id, draft_id):
        return Response(DraftDetails(self.open_draft(draft_id)).data)

    @transaction.atomic
    def patch(self, request, slug, project_id, draft_id):
        draft = self.open_draft(draft_id, lock=True)
        form = SaveDraft(data=request.data)
        form.is_valid(raise_exception=True)
        if draft.revision != form.validated_data["expected_revision"]:
            return revision_conflict()
        draft.content = form.validated_data["content"]
        PlaybookDiagram.objects.filter(draft=draft).exclude(slot__in=["main", *sequence_slots(draft.content)]).delete()
        advance_draft(draft, request.user, fields=["content"])
        return Response(DraftDetails(draft).data)

    @transaction.atomic
    def delete(self, request, slug, project_id, draft_id):
        draft = self.open_draft(draft_id, lock=True)
        PlaybookDiagram.objects.filter(draft_id=draft.id).delete()
        self.drafts().filter(pk=draft.id).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
