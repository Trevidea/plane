from datetime import timedelta

from celery import shared_task
from django.db import transaction
from django.utils import timezone

from plane.db.models import Issue, IssueActivity, PlaybookPublishedCard
from plane.utils.coaching_card import COACHING_CARD_CATEGORY
from plane.utils.coaching_card_lifecycle import advance_card_after_review


@shared_task
def advance_expired_coaching_card_reviews():
    due_ids = Issue.issue_objects.filter(
        category=COACHING_CARD_CATEGORY,
        coaching_card_data__schema_version=3,
        coaching_card_data__review__deadline_at__lte=timezone.now().isoformat(),
        coaching_card_data__review__completed_at__isnull=True,
    ).values_list("id", flat=True)
    for card_id in due_ids.iterator(chunk_size=200):
        with transaction.atomic():
            card = (
                Issue.issue_objects.select_for_update(of=("self",))
                .select_related("project")
                .filter(pk=card_id, archived_at__isnull=True)
                .first()
            )
            if card:
                advance_card_after_review(card, timezone.now())


@shared_task
def archive_finished_play_cards():
    now = timezone.now()
    archived = now.date()
    count = 0
    due = Issue.issue_objects.filter(
        category=COACHING_CARD_CATEGORY,
        state__lifecycle_role="verified",
        published_play__verified_at__lte=now - timedelta(days=14),
        published_play__auto_archived_at__isnull=True,
    ).order_by("published_play__verified_at", "pk")
    for _ in range(10):
        with transaction.atomic():
            cards = list(due.select_for_update(of=("self",), skip_locked=True)[:100])
            if not cards:
                break
            ids = [card.pk for card in cards]
            Issue.objects.filter(pk__in=ids).update(archived_at=archived)
            PlaybookPublishedCard.objects.filter(issue_id__in=ids).update(auto_archived_at=now)
            IssueActivity.objects.bulk_create(
                [
                    IssueActivity(
                        issue=card,
                        project_id=card.project_id,
                        workspace_id=card.workspace_id,
                        verb="updated",
                        field="archived_at",
                        new_value=archived.isoformat(),
                        comment="Play card auto-archived 14 days after verification.",
                        epoch=now.timestamp(),
                    )
                    for card in cards
                ]
            )
            count += len(cards)
    return count
