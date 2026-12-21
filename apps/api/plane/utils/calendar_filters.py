"""Filters for scheduled events and dated tasks in the program calendar."""

import json
from datetime import date
from urllib.parse import urlsplit
from uuid import UUID

import requests
from django.conf import settings
from django.db.models import F, Q
from rest_framework.exceptions import ValidationError

from plane.bgtasks.service_gateway_sync_helpers import _extract_result_rows
from plane.db.models import Issue, IssueAssignee
from plane.db.models.project import ROLE
from plane.utils.diagnostic_logging import dependency_call
from plane.utils.opposition_team import normalize_opposition_team

GATEWAY_STATUSES = {
    "upcoming": "Scheduled",
    "scheduled": "Scheduled",
    "on-going": "Live",
    "ongoing": "Live",
    "live": "Live",
    "past": "Completed",
    "done": "Completed",
    "completed": "Completed",
    "cancelled": "Cancelled",
    "canceled": "Cancelled",
}


def calendar_activities():
    return Q(work_item_type=Issue.WorkItemType.SCHEDULED_EVENT) | Q(
        work_item_type=Issue.WorkItemType.TASK, start_date__isnull=False
    )


def gateway_statuses(event_ids):
    """Read statuses in one request, retaining only events visible to this member."""
    if not event_ids or not settings.SERVICE_GATEWAY_EVENT_API:
        return {}
    url = urlsplit(settings.SERVICE_GATEWAY_EVENT_API)
    path = url.path.rstrip("/")
    if not path.endswith("/event"):
        return {}
    try:
        response = dependency_call(
            requests.get,
            dependency="gateway",
            action="GET",
            internal_headers=True,
            url=url._replace(path=path + "s").geturl(),
            # The gateway parses the comma in the raw query string.
            params="columns=id,status",
            timeout=3,
        )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            return {}
        rows = _extract_result_rows(payload)
    except (requests.RequestException, ValueError):
        return {}
    return {
        int(row["id"]): str(row.get("status", "")).strip().lower()
        for row in rows
        if str(row.get("id")).isdigit() and int(row["id"]) in event_ids
    }


def event_status(gateway_status, state_group, completed_at):
    if state_group == "cancelled":
        return "Cancelled"
    if completed_at or state_group == "completed":
        return "Completed"
    return GATEWAY_STATUSES.get(gateway_status, "Live" if state_group == "started" else "Scheduled")


def opponent_name(value):
    try:
        team = normalize_opposition_team(value)
    except ValueError:
        return None
    return team["name"] if team else None


def coach_assignments():
    return IssueAssignee.objects.filter(
        assignee__member_project__project_id=F("project_id"),
        assignee__member_project__is_active=True,
        assignee__member_project__deleted_at__isnull=True,
        assignee__member_project__role__in=[ROLE.ADMIN.value, ROLE.MEMBER.value],
    ).order_by()


def calendar_filter_options(queryset):
    types, opponents = set(), set()
    for category, team in queryset.order_by().values_list("category", "opposition_team").distinct():
        if category:
            types.add(category)
        name = opponent_name(team)
        if name:
            opponents.add(name)
    coaches = (
        coach_assignments()
        .filter(issue_id__in=queryset.order_by().values("pk"))
        .values_list("assignee_id", "assignee__display_name")
        .distinct()
    )
    return {
        "types": sorted(types, key=str.casefold),
        "opponents": sorted(opponents, key=str.casefold),
        "coaches": [
            {"id": str(user_id), "name": name}
            for user_id, name in sorted(coaches, key=lambda row: (row[1].casefold(), row[0]))
        ],
    }


def filter_calendar_events(queryset, raw_filters):
    try:
        filters = json.loads(raw_filters)
    except ValueError:
        raise ValidationError({"calendar_filters": "Invalid event filters."})
    if not isinstance(filters, dict):
        raise ValidationError({"calendar_filters": "Invalid event filters."})
    try:
        start = date.fromisoformat(filters.pop("date_from")) if "date_from" in filters else None
        end = date.fromisoformat(filters.pop("date_to")) if "date_to" in filters else None
    except (TypeError, ValueError):
        raise ValidationError({"calendar_filters": "Use dates in YYYY-MM-DD format."})
    if start and end and start > end:
        raise ValidationError({"calendar_filters": "The end date must be on or after the start date."})
    if any(
        key not in {"activity_types", "types", "statuses", "opponents", "coaches"}
        or not isinstance(values, list)
        or not all(isinstance(value, str) for value in values)
        for key, values in filters.items()
    ):
        raise ValidationError(
            {"calendar_filters": "Use lists of activity types, event types, statuses, opponents and coaches."}
        )
    activity_types = filters.get("activity_types", [])
    if set(activity_types) - {Issue.WorkItemType.TASK, Issue.WorkItemType.SCHEDULED_EVENT}:
        raise ValidationError({"calendar_filters": "Unknown activity type."})
    if activity_types:
        queryset = queryset.filter(work_item_type__in=activity_types)
    statuses = filters.get("statuses", [])
    if set(statuses) - set(GATEWAY_STATUSES.values()):
        raise ValidationError({"calendar_filters": "Unknown event status."})

    if start:
        queryset = queryset.filter(start_date__gte=start)
    if end:
        queryset = queryset.filter(start_date__lte=end)
    if filters.get("coaches"):
        try:
            coach_ids = [UUID(value) for value in filters["coaches"]]
        except ValueError:
            raise ValidationError({"calendar_filters": "Invalid coach ID."})
        assignments = coach_assignments().filter(assignee_id__in=coach_ids)
        queryset = queryset.filter(pk__in=assignments.values("issue_id"))
    if filters.get("types"):
        queryset = queryset.filter(category__in=filters["types"])
    if filters.get("opponents"):
        # Older events can store the opponent as a JSON string instead of an object.
        opponents = set(filters["opponents"])
        teams = queryset.order_by().values_list("opposition_team", flat=True).distinct()
        queryset = queryset.filter(opposition_team__in=[team for team in teams if opponent_name(team) in opponents])
    if statuses:
        events = list(queryset.order_by().values_list("sg_event_id", "state__group", "completed_at", "pk"))
        event_ids = {event_id for event_id, _, _, _ in events if event_id is not None}
        remote = gateway_statuses(event_ids) if event_ids else {}
        matches = [
            pk
            for event_id, group, completed_at, pk in events
            if event_status(remote.get(event_id), group, completed_at) in statuses
        ]
        queryset = queryset.filter(pk__in=matches)
    return queryset
