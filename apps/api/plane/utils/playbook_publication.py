from html import escape

from bs4 import BeautifulSoup
from django.urls import reverse
from django.utils import timezone

from plane.db.models import (
    Issue,
    PlaybookDiagram,
    PlaybookPublication,
    PlaybookPublishedCard,
    PlaybookPublishedFilm,
    PlaybookPublishedImage,
)
from plane.utils.coaching_card import COACHING_CARD_CATEGORY, COACHING_CARD_KIND, PLAY_CARD_TYPE
from plane.utils.playbook_document import set_play_document_defaults


def freeze_page(entry):
    project = entry.project
    diagram = reverse(
        "project-playbook-play-diagram",
        kwargs={"slug": project.workspace.slug, "project_id": project.pk, "page_id": entry.page_id},
    )
    assets = {
        diagram if slot == "main" else f"{diagram}?step={slot}": bytes(image)
        for slot, image in PlaybookDiagram.objects.filter(draft_id=entry.source_draft_id).values_list("slot", "image")
    }
    html = BeautifulSoup(entry.page.description_html, "html.parser")
    # Film links are coach-only; they must not grant access through the snapshot.
    for heading in html.find_all("h2"):
        if heading.get_text(strip=True) == "Film":
            for block in list(heading.find_next_siblings()):
                if block.name == "h2":
                    break
                block.decompose()
            heading.decompose()
    for link in html.find_all("a"):
        link.unwrap()
    images = []
    image_indices = {}
    for element in html.find_all("img"):
        source = element.attrs.pop("src", None)
        if source not in assets:
            element.decompose()
            continue
        if source not in image_indices:
            images.append(assets[source])
            image_indices[source] = len(images)
        element["data-playbook-image"] = str(image_indices[source])
    return str(html), images


def bind_snapshot_images(html, image_route, **route_kwargs):
    document = BeautifulSoup(html, "html.parser")
    set_play_document_defaults(document)
    for image in document.find_all("img"):
        index = int(image.attrs.pop("data-playbook-image"))
        image["src"] = reverse(image_route, kwargs={**route_kwargs, "image_index": index})
    return str(document)


def write_play_publication(entry, actor, values, fingerprint, state, recipients, film):
    rendered_html, images = freeze_page(entry)
    project = entry.project
    batch = PlaybookPublication.objects.create(
        project=project,
        request_id=values["request_id"],
        request_fingerprint=fingerprint,
        source_page_id=entry.page_id,
        source_revision=entry.revision,
        name=entry.page.name,
        unit=entry.unit,
        category=entry.category,
        labels=entry.labels,
        rendered_html=rendered_html,
        created_by_id=actor.pk,
    )
    PlaybookPublishedImage.objects.bulk_create(
        [PlaybookPublishedImage(publication=batch, index=index, image=image) for index, image in enumerate(images, 1)]
    )
    PlaybookPublishedFilm.objects.bulk_create(
        [
            PlaybookPublishedFilm(publication=batch, approval=approval, index=index)
            for index, approval in enumerate(film, 1)
        ]
    )

    cards = []
    now = timezone.now().isoformat()
    for player, recipient in recipients:
        card = Issue(
            work_item_type=Issue.WorkItemType.COACHING_CARD,
            project=project,
            state=state,
            name=values["title"],
            description_html=f"<p>{escape(values['note'])}</p>",
            program=project.event_program or project.name,
            level=project.event_level,
            year=project.event_season,
            target_date=values.get("due_date"),
            category=COACHING_CARD_CATEGORY,
            roster_player=player,
            coaching_card_data={
                "schema_version": 3,
                "kind": COACHING_CARD_KIND,
                "stage_id": str(state.pk),
                "title": values["title"],
                "card_type": PLAY_CARD_TYPE,
                "priority": "Standard",
                "feedback": values["note"],
                "sport": project.sport or "",
                "player": recipient,
                "recipients": [recipient],
                "recipient_ids": [recipient["id"]],
                "review": {"assigned_at": now, "deadline_at": None, "viewed_by": {}},
                "playlists": [],
                "primary_clip": None,
                "summary": {"playlist_count": 0, "clip_count": 0},
                "metadata": {
                    "author": {"id": str(actor.pk), "name": actor.display_name or actor.email},
                    "sport": project.sport or "",
                    "created_at": now,
                },
            },
        )
        card.save(created_by_id=actor.pk)
        PlaybookPublishedCard.objects.create(
            publication=batch, issue=card, recipient=player, recipient_user_id=player.user_id
        )
        cards.append(card)
    return batch, cards
