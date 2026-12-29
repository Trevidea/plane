from bs4 import BeautifulSoup
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response

from plane.app.views.playbook import (
    DraftDetails,
    DraftPagination,
    PlaybookAPIView,
    Revision,
    advance_draft,
    diagram_slot,
    revision_conflict,
    sequence_slots,
)
from plane.db.models import Page, PlaybookDiagram, PlaybookEntry, ProjectPage
from plane.utils.playbook import can_edit_saved_play, playbook_form_config
from plane.utils.playbook_document import (
    draft_html,
    normalize_diagram,
    play_document,
    resolve_film,
    saved_play_document,
    separate_film,
)


class DiagramUpload(Revision):
    image = serializers.FileField()


class UpdatePlay(Revision):
    name = serializers.CharField(max_length=255)
    description_html = serializers.CharField(max_length=120_000, allow_blank=True, trim_whitespace=False)
    preserve_film = serializers.BooleanField(default=False)


class PlaySummary(serializers.ModelSerializer):
    id = serializers.UUIDField(source="page_id")
    name = serializers.CharField(source="page.name")

    class Meta:
        model = PlaybookEntry
        fields = ("id", "name", "unit", "category", "labels", "revision", "updated_at")


def play_details(entry, user):
    return {
        **PlaySummary(entry).data,
        "description_html": entry.page.description_html,
        **saved_play_document(entry.project, entry.page.description_html),
        "can_edit": can_edit_saved_play(user, entry),
    }


def plays(project):
    return PlaybookEntry.objects.filter(
        project=project, page__archived_at__isnull=True, page__deleted_at__isnull=True
    ).select_related("project", "page")


def diagram_path(slug, project_id, page_id):
    return reverse("project-playbook-play-diagram", kwargs={"slug": slug, "project_id": project_id, "page_id": page_id})


def sequence_urls(draft, main_url):
    return {
        slot: f"{main_url}?step={slot}"
        for slot in PlaybookDiagram.objects.filter(draft=draft, slot__in=sequence_slots(draft.content)).values_list(
            "slot", flat=True
        )
    }


def serve_diagram(draft_id, slot):
    diagram = get_object_or_404(PlaybookDiagram, draft_id=draft_id, slot=slot)
    response = HttpResponse(bytes(diagram.image), content_type="image/webp")
    response["X-Content-Type-Options"] = "nosniff"
    return response


class PlaybookDraftDiagramEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id, draft_id):
        return serve_diagram(self.open_draft(draft_id).id, diagram_slot(request))

    @transaction.atomic
    def put(self, request, slug, project_id, draft_id):
        draft = self.open_draft(draft_id, lock=True)
        form = DiagramUpload(data=request.data)
        form.is_valid(raise_exception=True)
        if draft.revision != form.validated_data["expected_revision"]:
            return revision_conflict()
        slot = diagram_slot(request)
        if slot != "main":
            if slot not in sequence_slots(draft.content):
                raise NotFound("Sequence step not found.")
            others = PlaybookDiagram.objects.filter(draft=draft).exclude(slot__in=["main", slot])
            if others.count() >= 8:
                raise serializers.ValidationError({"image": "A play can have up to eight sequence diagrams."})
        image = normalize_diagram(form.validated_data["image"])
        PlaybookDiagram.objects.update_or_create(draft=draft, slot=slot, defaults={"image": image})
        advance_draft(draft, request.user)
        return Response(DraftDetails(draft).data)

    @transaction.atomic
    def delete(self, request, slug, project_id, draft_id):
        draft = self.open_draft(draft_id, lock=True)
        form = Revision(data=request.data)
        form.is_valid(raise_exception=True)
        if draft.revision != form.validated_data["expected_revision"]:
            return revision_conflict()
        PlaybookDiagram.objects.filter(draft=draft, slot=diagram_slot(request)).delete()
        advance_draft(draft, request.user)
        return Response(DraftDetails(draft).data)


def validate_for_creation(draft, config):
    basics = draft.content.get("basics", {})
    units = {unit["id"]: unit for unit in config["units"]}
    unit = units.get(basics.get("unit"))
    if not basics.get("name") or not basics.get("unit"):
        raise serializers.ValidationError({"basics": "Enter a play name and unit."})
    if units and not unit:
        raise serializers.ValidationError({"basics": "Choose a unit from the sport preset."})
    if unit and unit["categories"] and basics.get("category") not in unit["categories"]:
        raise serializers.ValidationError({"basics": "Choose a category for the selected unit."})
    if not PlaybookDiagram.objects.filter(draft=draft, slot="main").exists():
        raise serializers.ValidationError({"diagram": "Add a diagram before creating the play."})
    assignments = draft.content.get("assignments", [])
    positions = [row.get("position", "") for row in assignments]
    expected = {position["id"] for position in config["positions"]}
    if (
        not all(positions)
        or len({position.casefold() for position in positions}) != len(positions)
        or (expected and set(positions) != expected)
        or any(not row.get("not_in_play") and not row.get("job") for row in assignments)
        or not any(not row.get("not_in_play") for row in assignments)
    ):
        raise serializers.ValidationError(
            {"assignments": "Give each position a job or mark it Not in this play. At least one position needs a job."}
        )
    for index, counter in enumerate(draft.content.get("counters", []), 1):
        if bool(counter.get("if_they", "").strip()) != bool(counter.get("we", "").strip()):
            raise serializers.ValidationError({"counters": f"Complete both fields for counter {index} or remove it."})
    blank_steps = {
        step["id"]: index
        for index, step in enumerate(draft.content.get("sequence", []), 1)
        if isinstance(step, dict) and not step["text"].strip()
    }
    illustrated = PlaybookDiagram.objects.filter(draft=draft, slot__in=blank_steps).values_list("slot", flat=True)
    first = min((blank_steps[slot] for slot in illustrated), default=None)
    if first is not None:
        raise serializers.ValidationError({"sequence": f"Describe sequence step {first} or remove its diagram."})


@transaction.atomic
def create_play_from_draft(draft):
    project, author = draft.project, draft.author
    config = playbook_form_config(project.sport)
    validate_for_creation(draft, config)
    basics = draft.content["basics"]
    page = Page(workspace_id=project.workspace_id, owned_by=author, access=Page.PRIVATE_ACCESS, name=basics["name"])
    image_url = diagram_path(project.workspace.slug, project.id, page.id)
    steps = sequence_urls(draft, image_url)
    film = resolve_film(project, draft.content.get("film", []))
    positions = {item["id"]: item["label"] for item in config["positions"]}
    page.description_html, page.description = play_document(
        draft_html(draft.content, image_url, positions, film, steps), {image_url, *steps.values()}
    )
    page.save(force_insert=True, created_by_id=author.pk)
    ProjectPage.objects.create(page=page, project=project, workspace_id=project.workspace_id)
    entry = PlaybookEntry(
        page=page,
        source_draft=draft,
        project=project,
        unit=next((unit["label"] for unit in config["units"] if unit["id"] == basics["unit"]), basics["unit"]),
        category=basics.get("category", ""),
        labels=basics.get("labels", []),
    )
    entry.save(force_insert=True, created_by_id=author.pk)
    return entry


class PlaybookCreatePageEndpoint(PlaybookAPIView):
    @transaction.atomic
    def post(self, request, slug, project_id, draft_id):
        draft = get_object_or_404(self.drafts().select_for_update(), pk=draft_id)
        existing = plays(self.project).filter(source_draft=draft).first()
        if existing:
            return Response(play_details(existing, request.user))
        if PlaybookEntry.objects.filter(source_draft=draft).exists():
            raise NotFound("This draft can no longer create a play.")
        form = Revision(data=request.data)
        form.is_valid(raise_exception=True)
        if draft.revision != form.validated_data["expected_revision"]:
            return revision_conflict()
        entry = create_play_from_draft(draft)
        return Response(play_details(entry, request.user), status=status.HTTP_201_CREATED)


class PlaybookPlaysEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id):
        paginator = DraftPagination()
        entries = plays(self.project)
        search = request.query_params.get("q", "").strip()[:120]
        if search:
            entries = entries.filter(page__name__icontains=search)
        page = paginator.paginate_queryset(entries, request)
        return paginator.get_paginated_response(PlaySummary(page, many=True).data)


class PlaybookPlayEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id, page_id):
        return Response(play_details(get_object_or_404(plays(self.project), page_id=page_id), request.user))

    @transaction.atomic
    def patch(self, request, slug, project_id, page_id):
        entry = get_object_or_404(plays(self.project).select_for_update(of=("self",)), page_id=page_id)
        if not can_edit_saved_play(request.user, entry):
            raise PermissionDenied("Only the play's author or a Program Admin can edit it.")
        form = UpdatePlay(data=request.data)
        form.is_valid(raise_exception=True)
        if entry.revision != form.validated_data["expected_revision"]:
            return revision_conflict()
        entry.page.name = form.validated_data["name"]
        url = diagram_path(slug, project_id, page_id)
        allowed = {url, *sequence_urls(entry.source_draft, url).values()}
        description = form.validated_data["description_html"]
        if form.validated_data["preserve_film"]:
            film_html, _ = separate_film(entry.project, BeautifulSoup(entry.page.description_html, "html.parser"))
            description += film_html
        entry.page.description_html, entry.page.description = play_document(description, allowed)
        entry.page.updated_by = request.user
        entry.page.save(disable_auto_set_user=True)
        entry.revision += 1
        entry.updated_by = request.user
        entry.save(update_fields=["revision", "updated_at", "updated_by"], disable_auto_set_user=True)
        return Response(play_details(entry, request.user))


class PlaybookPlayDiagramEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id, page_id):
        draft_id = get_object_or_404(plays(self.project), page_id=page_id).source_draft_id
        return serve_diagram(draft_id, diagram_slot(request))
