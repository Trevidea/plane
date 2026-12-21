from rest_framework import serializers

from plane.db.models import Issue
from plane.utils.coaching_card import COACHING_CARD_CATEGORY


class WorkItemTypeField(serializers.ChoiceField):
    """Coaching cards can only be created by the coaching card endpoint."""

    def __init__(self):
        super().__init__(choices=[Issue.WorkItemType.TASK, Issue.WorkItemType.SCHEDULED_EVENT], required=False)


def validate_work_item_type(attrs, instance):
    if instance is not None:
        attrs.pop("work_item_type", None)
        kind = instance.work_item_type
    else:
        kind = attrs.get("work_item_type", Issue.WorkItemType.TASK)

    if attrs.get("category") == COACHING_CARD_CATEGORY and kind != Issue.WorkItemType.COACHING_CARD:
        raise serializers.ValidationError({"category": "Use the coaching card create API."})
    if kind == Issue.WorkItemType.TASK:
        attrs.pop("category", None)
        attrs.pop("opposition_team", None)
    return kind
