from django.db.models import F
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from plane.app.views.playbook import PlaybookAPIView
from plane.app.views.player_activity import PlayerActivityBase
from plane.app.views.player_media import _file_response
from plane.db.models import PlaybookPublishedCard, PlaybookPublishedFilm, PlaybookPublishedImage
from plane.utils.player_access import player_card_roster_queryset
from plane.utils.playbook_film import approved_video
from plane.utils.playbook_publication import bind_snapshot_images


class PlaybookCopyResponse:
    def get(self, request, slug, project_id, issue_id, image_index=None, film_index=None):
        published_card = self.published_card(request, slug, project_id, issue_id)
        copy = published_card.publication
        if film_index is not None:
            clip = get_object_or_404(
                PlaybookPublishedFilm.objects.select_related("approval"),
                publication=copy,
                index=film_index,
                approval__project_id=project_id,
            )
            response = _file_response(request, approved_video(clip.approval))
            response["X-Content-Type-Options"] = "nosniff"
            response["Referrer-Policy"] = "no-referrer"
            return response
        if image_index is not None:
            image = get_object_or_404(PlaybookPublishedImage, publication=copy, index=image_index)
            response = HttpResponse(bytes(image.image), content_type="image/webp")
            response["X-Content-Type-Options"] = "nosniff"
            return response
        film = []
        for clip in copy.film.select_related("approval").filter(approval__project_id=project_id):
            try:
                approved_video(clip.approval)
                url = reverse(
                    self.film_route,
                    kwargs={"slug": slug, "project_id": project_id, "issue_id": issue_id, "film_index": clip.index},
                )
            except NotFound:
                url = None
            film.append({"index": clip.index, "title": clip.approval.title, "playback_url": url})
        return Response(
            {
                "id": copy.pk,
                "revision": copy.source_revision,
                "name": copy.name,
                "unit": copy.unit,
                "category": copy.category,
                "labels": copy.labels,
                "film": film,
                "rendered_html": bind_snapshot_images(
                    copy.rendered_html, self.image_route, slug=slug, project_id=project_id, issue_id=issue_id
                ),
            }
        )


class CoachPlaybookCopyEndpoint(PlaybookCopyResponse, PlaybookAPIView):
    image_route = "project-playbook-copy-image"
    film_route = "project-playbook-copy-film"

    def published_card(self, request, slug, project_id, issue_id):
        return get_object_or_404(
            PlaybookPublishedCard.objects.select_related("publication"),
            issue_id=issue_id,
            issue__project=self.project,
            issue__deleted_at__isnull=True,
            publication__project=self.project,
            publication__deleted_at__isnull=True,
        )


class PlayerPlaybookCopyEndpoint(PlaybookCopyResponse, PlayerActivityBase):
    image_route = "player-playbook-copy-image"
    film_route = "player-playbook-copy-film"

    def published_card(self, request, slug, project_id, issue_id):
        return get_object_or_404(
            PlaybookPublishedCard.objects.select_related("publication"),
            issue_id=issue_id,
            issue__project_id=project_id,
            issue__workspace__slug=slug,
            issue__deleted_at__isnull=True,
            issue__is_draft=False,
            issue__roster_player_id=F("recipient_id"),
            recipient__user=request.user,
            recipient_user=request.user,
            recipient_id__in=player_card_roster_queryset(request.user).values("id"),
            publication__project_id=project_id,
            publication__deleted_at__isnull=True,
        )
