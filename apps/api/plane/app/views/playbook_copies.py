from bs4 import BeautifulSoup
from django.core import signing
from django.db.models import F
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from plane.app.views.playbook import PlaybookAPIView
from plane.app.views.player_activity import PlayerActivityBase
from plane.app.views.player_media import GRANT_SALT, _file_response
from plane.db.models import PlaybookPublishedCard, PlaybookPublishedFilm, PlaybookPublishedImage, User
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
        return player_published_card(request.user, slug, project_id, issue_id)

    def get(self, request, slug, project_id, issue_id, image_index=None, film_index=None):
        if request.query_params.get("view") != "mobile" or image_index is not None or film_index is not None:
            return super().get(request, slug, project_id, issue_id, image_index, film_index)
        card = self.published_card(request, slug, project_id, issue_id)
        copy = card.publication
        context = (request.user, slug, project_id, card)
        images = {
            index: _play_media_url(*context, "image", index) for index in copy.images.values_list("index", flat=True)
        }
        film = []
        for clip in copy.film.select_related("approval").filter(approval__project_id=project_id):
            try:
                approved_video(clip.approval)
            except NotFound:
                continue
            film.append(
                {
                    "index": clip.index,
                    "title": clip.approval.title,
                    "url": _play_media_url(*context, "film", clip.index),
                }
            )
        return Response(
            {"blocks": _mobile_blocks(copy.rendered_html, images), "film": film},
            headers={"Cache-Control": "private, no-store"},
        )


def player_published_card(user, slug, project_id, issue_id):
    return get_object_or_404(
        PlaybookPublishedCard.objects.select_related("publication"),
        issue_id=issue_id,
        issue__project_id=project_id,
        issue__workspace__slug=slug,
        issue__deleted_at__isnull=True,
        issue__is_draft=False,
        issue__roster_player_id=F("recipient_id"),
        recipient__user=user,
        recipient_user=user,
        recipient_id__in=player_card_roster_queryset(user).values("id"),
        publication__project_id=project_id,
        publication__deleted_at__isnull=True,
    )


def _mobile_blocks(html, images):
    blocks = []
    document = BeautifulSoup(html, "html.parser")
    section = ""
    for tag in document(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "tr", "img"]):
        if len(blocks) >= 250:
            break
        if tag.name == "img":
            index = tag.get("data-playbook-image", "")
            if index.isdecimal() and len(index) <= 4 and int(index) in images:
                blocks.append({"kind": "image", "text": tag.get("alt") or "Play diagram", "url": images[int(index)]})
        elif tag.name == "tr":
            if tag.find("td"):
                cells = [cell.get_text(" ", strip=True) for cell in tag.find_all(["th", "td"], recursive=False)]
                if any(cells):
                    text = " | ".join(value for value in cells if value)
                    block = {"kind": "text", "text": text}
                    if section == "Who does what" and cells[0] and len(cells[0]) <= 255:
                        block.update(position=cells[0], text="\n".join(value for value in cells[1:] if value))
                    blocks.append(block)
        elif not tag.find_parent(["li", "tr"]):
            value = tag.get_text(" ", strip=True)
            if value:
                kind = "heading" if tag.name.startswith("h") else "text"
                if kind == "heading":
                    section = value
                if tag.name == "li":
                    value = (
                        f"{len(tag.find_previous_siblings('li')) + 1}. {value}"
                        if tag.parent.name == "ol"
                        else f"- {value}"
                    )
                blocks.append({"kind": kind, "text": value})
    return blocks


_PLAY_RESOURCES = {"image": "diagram.webp", "film": "video.mp4"}


def _play_media_url(user, slug, project_id, card, kind, index):
    token = signing.dumps(
        {
            "user": str(user.pk),
            "slug": slug,
            "project": str(project_id),
            "card": str(card.issue_id),
            "publication": str(card.publication_id),
            "play_asset": kind,
            "index": index,
        },
        salt=GRANT_SALT,
    )
    return reverse("player-signed-media", kwargs={"token": token, "resource": _PLAY_RESOURCES[kind]})


def signed_play_media(request, grant, resource):
    kind = grant["play_asset"]
    if _PLAY_RESOURCES.get(kind) != resource:
        raise NotFound()
    user = get_object_or_404(User, pk=grant["user"])
    card = player_published_card(user, grant["slug"], grant["project"], grant["card"])
    if str(card.publication_id) != grant["publication"]:
        raise NotFound()
    if kind == "film":
        clip = get_object_or_404(
            PlaybookPublishedFilm.objects.select_related("approval"),
            publication=card.publication,
            index=grant["index"],
            approval__project_id=grant["project"],
        )
        response = _file_response(request, approved_video(clip.approval))
    else:
        image = get_object_or_404(PlaybookPublishedImage, publication=card.publication, index=grant["index"])
        response = HttpResponse(bytes(image.image), content_type="image/webp")
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    response["Referrer-Policy"] = "no-referrer"
    return response
