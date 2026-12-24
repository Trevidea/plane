from django.db import transaction
from django.db.models import Count, Min, Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from plane.app.views.playbook import DraftPagination, PlaybookAPIView
from plane.app.views.playbook_pages import plays
from plane.db.models import Issue, PlaybookAssignmentDraft, PlaybookPublication, PlaybookPublishedCard, State
from plane.utils.coaching_card import COACHING_CARD_CATEGORY, PLAY_CARD_TYPE
from plane.utils.coaching_card_lifecycle import transition_coaching_card
from plane.utils.playbook import PLAY_STAGES, play_stage
from plane.utils.playbook_film import local_play_video


class PlaybookTrackingBoardEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id):
        status = serializers.ChoiceField(choices=["active", "archived"]).run_validation(
            request.query_params.get("status", "active")
        )
        cards = PlaybookPublishedCard.objects.filter(
            publication__project=self.project,
            publication__deleted_at__isnull=True,
            issue__project=self.project,
            issue__deleted_at__isnull=True,
            issue__archived_at__isnull=status == "active",
        )
        publication = None
        if "assignment_id" in request.query_params:
            publication_id = serializers.UUIDField().run_validation(request.query_params["assignment_id"])
            publication = get_object_or_404(assignments(self.project), pk=publication_id)
            cards = cards.filter(publication=publication)
        if "play_id" in request.query_params:
            play_id = serializers.UUIDField().run_validation(request.query_params["play_id"])
            cards = cards.filter(publication__source_page_id=play_id)

        counts = {stage: 0 for stage in (*PLAY_STAGES.values(), "legacy_verified", "unavailable")}
        for role, count, evidence_count in (
            cards.order_by()
            .values("issue__state__lifecycle_role")
            .annotate(count=Count("pk"), evidence_count=Count("competition_film"))
            .values_list("issue__state__lifecycle_role", "count", "evidence_count")
        ):
            if role == "verified":
                counts["competition"] += evidence_count
                counts["legacy_verified"] += count - evidence_count
            else:
                counts[play_stage(role, False)] += count

        paginator = DraftPagination()
        page = paginator.paginate_queryset(
            cards.select_related("issue__state").order_by("-issue__created_at", "-issue_id"), request, view=self
        )
        results = []
        for card in page:
            issue = card.issue
            results.append(
                {
                    "id": card.issue_id,
                    "publication_id": card.publication_id,
                    "stage": play_stage(
                        issue.state.lifecycle_role if issue.state else None, bool(card.competition_film)
                    ),
                    "competition_film": card.competition_film,
                    "due_date": issue.target_date,
                    "issue": {
                        "project_id": issue.project_id,
                        "state_id": issue.state_id,
                        "sequence_id": issue.sequence_id,
                        "created_at": issue.created_at,
                        "name": issue.name,
                        "coaching_card_data": issue.coaching_card_data,
                    },
                }
            )
        response = paginator.get_paginated_response(results)
        response.data.update({"counts": counts, "assignment": summary(publication) if publication else None})
        return response


def assignments(project):
    visible = Q(cards__issue__deleted_at__isnull=True, cards__issue__project=project)
    aggregates = {
        "recipient_count": Count("cards", filter=visible),
        "active_count": Count("cards", filter=visible & Q(cards__issue__archived_at__isnull=True)),
        "due_date": Min("cards__issue__target_date", filter=visible),
        "assignment_title": Min("cards__issue__name", filter=visible),
        **{
            stage: Count("cards", filter=visible & Q(cards__issue__state__lifecycle_role=role))
            for role, stage in PLAY_STAGES.items()
            if role != "verified"
        },
        "competition": Count(
            "cards",
            filter=visible & Q(cards__issue__state__lifecycle_role="verified", cards__competition_film__isnull=False),
        ),
        "legacy_verified": Count(
            "cards",
            filter=visible & Q(cards__issue__state__lifecycle_role="verified", cards__competition_film__isnull=True),
        ),
    }
    return (
        PlaybookPublication.objects.filter(project=project)
        .defer("rendered_html")
        .annotate(**aggregates)
        .filter(recipient_count__gt=0)
    )


def summary(batch):
    counts = {stage: getattr(batch, stage) for stage in (*PLAY_STAGES.values(), "legacy_verified")}
    return {
        "id": batch.pk,
        "play_name": batch.name,
        "title": batch.assignment_title,
        "revision": batch.source_revision,
        "sent_at": batch.created_at,
        "due_date": batch.due_date,
        "recipient_count": batch.recipient_count,
        "archived_count": batch.recipient_count - batch.active_count,
        "counts": {**counts, "unavailable": batch.recipient_count - sum(counts.values())},
    }


class PlaybookTrackingListEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id):
        tab = serializers.ChoiceField(choices=["active", "drafts", "archived"]).run_validation(
            request.query_params.get("status", "active")
        )
        play_id = (
            serializers.UUIDField().run_validation(request.query_params["play_id"])
            if "play_id" in request.query_params
            else None
        )
        paginator = DraftPagination()
        if tab == "drafts":
            drafts = (
                PlaybookAssignmentDraft.objects.filter(
                    project=self.project, author=request.user, play_id__in=plays(self.project).values("id")
                )
                .select_related("play__page")
                .order_by("-updated_at", "-pk")
            )
            if play_id:
                drafts = drafts.filter(play__page_id=play_id)
            return paginator.get_paginated_response(
                [
                    {
                        "id": draft.pk,
                        "play_id": draft.play.page_id,
                        "play_name": draft.play.page.name,
                        "title": draft.content.get("title") or draft.play.page.name,
                        "due_date": draft.content.get("due_date"),
                        "selected_player_count": len(draft.content.get("player_ids") or []),
                        "selected_group_count": len(draft.content.get("recipient_groups") or []),
                        "updated_at": draft.updated_at,
                    }
                    for draft in paginator.paginate_queryset(drafts, request, view=self)
                ]
            )
        batches = assignments(self.project).order_by("-created_at", "-pk")
        if play_id:
            batches = batches.filter(source_page_id=play_id)
        batches = batches.filter(active_count=0) if tab == "archived" else batches.filter(active_count__gt=0)
        return paginator.get_paginated_response(
            [summary(batch) for batch in paginator.paginate_queryset(batches, request, view=self)]
        )


class PlaybookTrackingDetailEndpoint(PlaybookAPIView):
    def get(self, request, slug, project_id, publication_id):
        batch = get_object_or_404(assignments(self.project), pk=publication_id)
        cards = (
            batch.cards.filter(issue__project=self.project, issue__deleted_at__isnull=True)
            .select_related("issue__state")
            .order_by("issue__sequence_id")
        )
        recipients = []
        for card in cards:
            issue = card.issue
            player = (issue.coaching_card_data or {}).get("player") or {}
            stage = play_stage(issue.state.lifecycle_role if issue.state else None, bool(card.competition_film))
            recipients.append(
                {
                    "id": card.issue_id,
                    "name": player.get("name") or "Unavailable player",
                    "stage": stage,
                    "archived": bool(issue.archived_at),
                    "competition_film": card.competition_film,
                }
            )
        return Response(
            {
                **summary(batch),
                "play_id": batch.source_page_id
                if plays(self.project).filter(page_id=batch.source_page_id).exists()
                else None,
                "recipients": recipients,
            }
        )


class CompetitionFilm(serializers.Serializer):
    package_id = serializers.CharField(max_length=200)
    artifact_id = serializers.CharField(max_length=255)


class AdvancePlayAssignment(serializers.Serializer):
    stage = serializers.ChoiceField(choices=["practiced", "competition"])
    film = CompetitionFilm(required=False)

    def validate(self, attrs):
        if attrs["stage"] == "competition" and "film" not in attrs:
            raise serializers.ValidationError({"film": "Choose competition film to verify this play."})
        return attrs


class PlaybookTrackingStageEndpoint(PlaybookAPIView):
    @transaction.atomic
    def post(self, request, slug, project_id, publication_id, card_id):
        form = AdvancePlayAssignment(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        card = get_object_or_404(
            Issue.issue_objects.select_for_update(of=("self",)).select_related("project"),
            pk=card_id,
            project=self.project,
            category=COACHING_CARD_CATEGORY,
            coaching_card_data__card_type=PLAY_CARD_TYPE,
            published_play__publication_id=publication_id,
            published_play__publication__project=self.project,
            published_play__publication__deleted_at__isnull=True,
        )
        role = "practice" if data["stage"] == "practiced" else "verified"
        target = State.objects.filter(project=self.project, lifecycle_role=role, is_triage=False).first()
        if not target:
            raise serializers.ValidationError({"stage": "Configure the program's coaching stages first."})
        evidence = None
        if role == "verified":
            film = data["film"]
            try:
                _, title = local_play_video(self.project.pk, film["package_id"], film["artifact_id"])
            except NotFound as exc:
                raise serializers.ValidationError({"film": "Choose an available MP4 from this program."}) from exc
            evidence = {**film, "title": title}
        reason = "Coach confirmed practice." if role == "practice" else "Coach verified the play on competition film."
        transition_coaching_card(card, target.pk, request.user, reason, competition_film=evidence)
        return Response({"id": card.pk, "stage": data["stage"], "competition_film": evidence})
