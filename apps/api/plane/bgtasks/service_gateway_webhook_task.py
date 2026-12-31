import logging
import time
from dataclasses import dataclass
from typing import Any, Dict, Optional

import requests
from plane.utils.diagnostic_logging import context, current, dependency_call, emit
from celery import shared_task
from django.conf import settings
from django.db import transaction
from rest_framework.exceptions import APIException

from plane.bgtasks import service_gateway_sync_helpers as sg
from plane.db.models import Issue
from plane.utils.coaching_card import is_coaching_card_event_data
from plane.utils.exception_logger import log_exception

logger = logging.getLogger("plane.worker")

SUPPORTED_EVENTS = {"issue"}
SUPPORTED_VERBS = {"created", "updated", "deleted"}


class ServiceGatewaySyncError(APIException):
    """A user-safe error returned when a synchronous gateway sync fails."""

    status_code = 502
    default_code = "service_gateway_sync_failed"

    def __init__(self, message: str):
        super().__init__(
            detail={
                "code": self.default_code,
                "error": message,
                "title": "Event service unavailable",
            }
        )


def _sync_error_message(exc: Exception) -> str:
    if isinstance(exc, requests.exceptions.SSLError):
        return (
            "We couldn't reach the event service. Please try again in a few minutes. "
            "If the problem continues, contact your administrator."
        )

    if isinstance(exc, requests.exceptions.Timeout):
        return "The event service took too long to respond. Please try again."

    if isinstance(exc, requests.exceptions.ConnectionError):
        return "The event service is temporarily unavailable. Please try again in a few minutes."

    if isinstance(exc, requests.exceptions.HTTPError):
        return "The event service couldn't complete your request. Please try again."

    return "We couldn't complete your request with the event service. Please try again."


@dataclass(frozen=True)
class _EventSyncContext:
    event_data: Dict[str, Any]
    contact: Any
    venue: Any
    event_date: Optional[str]
    event_time: Optional[int]


def _build_sync_context(event_data: Dict[str, Any]) -> _EventSyncContext:
    return _EventSyncContext(
        event_data=event_data,
        contact=sg._build_event_contact(event_data),
        venue=sg._build_event_venue(event_data),
        event_date=sg._extract_date(event_data),
        event_time=sg._extract_time(event_data),
    )


def _send_request(
    session: requests.Session,
    method: str,
    url: str,
    payload: Optional[Dict[str, Any]],
    timeout: int,
    params: Optional[Dict[str, str]] = None,
) -> tuple[requests.Response, Dict[str, Any]]:
    response = dependency_call(
        session.request,
        dependency="gateway",
        action=method,
        internal_headers=True,
        method=method,
        url=url,
        json=payload,
        params=params,
        timeout=timeout,
    )
    response.raise_for_status()

    response_json = sg._safe_response_json(response)
    error_message = sg._gateway_error_message(response_json)
    if error_message is not None:
        raise requests.HTTPError(f"Service-gateway returned error: {error_message}", response=response)

    return response, response_json


def _http_error_text(http_error: requests.HTTPError) -> str:
    response = getattr(http_error, "response", None)
    if response is None:
        return ""
    response_json = sg._safe_response_json(response)
    return sg._gateway_error_message(response_json) or response.text or ""


def _set_issue_sg_event_id(event_data: Dict[str, Any], sg_event_id: Optional[int]) -> bool:
    issue_id = event_data.get("id")
    if not issue_id:
        return False

    try:
        return Issue.all_objects.filter(pk=issue_id).update(sg_event_id=sg_event_id) == 1
    except Exception as exc:
        logger.warning(
            "Could not update sg_event_id for Plane work-item %s to %s: %s",
            issue_id,
            sg_event_id,
            exc,
        )
        return False


def _resolve_existing_gateway_rows(
    session: requests.Session,
    scheduled_event_api: str,
    event_data: Dict[str, Any],
    timeout: int,
) -> list[Dict[str, Optional[int]]]:
    issue_pin = sg._build_issue_pin(event_data)
    if not issue_pin or not scheduled_event_api:
        return []

    escaped_pin = issue_pin.replace("'", "''")
    _, response_json = _send_request(
        session=session,
        method="GET",
        url=scheduled_event_api,
        payload=None,
        params={"pin": f"'{escaped_pin}'"},
        timeout=timeout,
    )

    rows: list[Dict[str, Optional[int]]] = []
    seen: set[tuple[Optional[int], Optional[int]]] = set()

    for item in sg._extract_result_rows(response_json):
        scheduled_event_id = sg._int_field(item.get("id"))
        event_id = sg._int_field(item.get("event_id"))
        if event_id is None:
            pin_plus = item.get("pin_plus")
            if isinstance(pin_plus, dict):
                event_id = sg._int_field(pin_plus.get("service_gateway_event_id"))

        key = (scheduled_event_id, event_id)
        if key in seen:
            continue

        seen.add(key)
        rows.append({"scheduled_event_id": scheduled_event_id, "event_id": event_id})

    rows.sort(key=lambda row: row.get("scheduled_event_id") or 0, reverse=True)
    return rows


def _force_upcoming_status(
    session: requests.Session,
    event_api: str,
    service_gateway_event_id: int,
    timeout: int,
) -> None:
    try:
        _send_request(
            session=session,
            method="PUT",
            url=event_api,
            payload=sg._make_force_upcoming_payload(service_gateway_event_id),
            timeout=timeout,
        )
    except Exception as force_exc:
        logger.warning(
            "Could not force status=upcoming for service-gateway event id=%s: %s",
            service_gateway_event_id,
            force_exc,
        )


def _trigger_event_send(
    session: requests.Session,
    event_api: str,
    event_send_api: str,
    service_gateway_event_id: int,
    issue_id: Any,
    timeout: int,
) -> None:
    resolved_event_send_api = event_send_api or sg._derive_event_send_api(event_api)
    if not resolved_event_send_api:
        logger.warning(
            "SERVICE_GATEWAY_EVENT_SEND_API is empty, skipping event send for Plane work-item %s",
            issue_id,
        )
        return

    try:
        _send_request(
            session=session,
            method="POST",
            url=resolved_event_send_api,
            payload=sg._make_event_send_payload(service_gateway_event_id),
            timeout=timeout,
        )
        logger.info(
            "Triggered service-gateway /api/event/send for Plane work-item %s event id=%s",
            issue_id,
            service_gateway_event_id,
        )
    except Exception as exc:
        logger.warning(
            "Could not trigger service-gateway /api/event/send for Plane work-item %s event id=%s: %s",
            issue_id,
            service_gateway_event_id,
            exc,
        )


def _trigger_event_send_for_ids(
    session: requests.Session,
    event_api: str,
    event_send_api: str,
    service_gateway_event_ids: list[Optional[int]],
    issue_id: Any,
    timeout: int,
    defer_until_commit: bool = True,
) -> None:
    event_ids = tuple(sg._unique_positive_ints(service_gateway_event_ids))
    if not event_ids:
        return

    if defer_until_commit and transaction.get_connection().in_atomic_block:
        # The sync session closes before the caller's transaction commits. Only
        # the notification is deferred; gateway writes still fail synchronously.
        def notify_after_commit() -> None:
            try:
                with requests.Session() as notification_session:
                    notification_session.headers.update({"Content-Type": "application/json"})
                    for service_gateway_event_id in event_ids:
                        _trigger_event_send(
                            session=notification_session,
                            event_api=event_api,
                            event_send_api=event_send_api,
                            service_gateway_event_id=service_gateway_event_id,
                            issue_id=issue_id,
                            timeout=timeout,
                        )
            except Exception as exc:
                logger.warning(
                    "Could not trigger service-gateway notifications for Plane work-item %s: %s",
                    issue_id,
                    exc,
                )

        transaction.on_commit(notify_after_commit)
        return

    for service_gateway_event_id in event_ids:
        _trigger_event_send(
            session=session,
            event_api=event_api,
            event_send_api=event_send_api,
            service_gateway_event_id=service_gateway_event_id,
            issue_id=issue_id,
            timeout=timeout,
        )


def _sync_created_event(
    session: requests.Session,
    event_api: str,
    event_send_api: str,
    scheduled_event_api: str,
    timeout: int,
    default_team_id: int,
    sync_ctx: _EventSyncContext,
) -> Optional[str]:
    event_payload = sg._make_event_payload(
        sync_ctx.event_data,
        contact=sync_ctx.contact,
        venue=sync_ctx.venue,
        event_date=sync_ctx.event_date,
        event_time=sync_ctx.event_time,
    )
    event_response, event_response_json = _send_request(
        session=session,
        method="POST",
        url=event_api,
        payload=event_payload,
        timeout=timeout,
    )

    service_gateway_event_id = sg._extract_created_id(event_response_json)
    if not service_gateway_event_id:
        logger.error(
            "Failed to parse event id from service-gateway response status=%s",
            event_response.status_code,
        )
        return "missing_event_id"

    _force_upcoming_status(session, event_api, service_gateway_event_id, timeout)
    linked = _set_issue_sg_event_id(sync_ctx.event_data, service_gateway_event_id)

    if scheduled_event_api and sync_ctx.event_date is not None and sync_ctx.event_time is not None:
        scheduled_payload = sg._make_scheduled_event_payload(
            sync_ctx.event_data,
            service_gateway_event_id,
            default_team_id=default_team_id,
            contact=sync_ctx.contact,
        )
        _, scheduled_response_json = _send_request(
            session=session,
            method="POST",
            url=scheduled_event_api,
            payload=scheduled_payload,
            timeout=timeout,
        )

        scheduled_event_id = sg._extract_created_id(scheduled_response_json)
        logger.info(
            ("Synced Plane work-item %s to service-gateway /api/event id=%s and /api/scheduled-event id=%s"),
            sync_ctx.event_data.get("id"),
            service_gateway_event_id,
            scheduled_event_id,
        )
        _trigger_event_send_for_ids(
            session=session,
            event_api=event_api,
            event_send_api=event_send_api,
            service_gateway_event_ids=[service_gateway_event_id],
            issue_id=sync_ctx.event_data.get("id"),
            timeout=timeout,
        )
        return _schedule_confirmation(scheduled_event_id, linked)

    if scheduled_event_api:
        logger.warning(
            (
                "Synced Plane work-item %s to service-gateway /api/event id=%s, "
                "but skipped /api/scheduled-event because dt_event/tm_event is missing"
            ),
            sync_ctx.event_data.get("id"),
            service_gateway_event_id,
        )
        _trigger_event_send_for_ids(
            session=session,
            event_api=event_api,
            event_send_api=event_send_api,
            service_gateway_event_ids=[service_gateway_event_id],
            issue_id=sync_ctx.event_data.get("id"),
            timeout=timeout,
        )
        return "missing_event_time"

    logger.warning(
        (
            "Synced Plane work-item %s to service-gateway /api/event id=%s, "
            "but skipped /api/scheduled-event because endpoint is not configured"
        ),
        sync_ctx.event_data.get("id"),
        service_gateway_event_id,
    )
    _trigger_event_send_for_ids(
        session=session,
        event_api=event_api,
        event_send_api=event_send_api,
        service_gateway_event_ids=[service_gateway_event_id],
        issue_id=sync_ctx.event_data.get("id"),
        timeout=timeout,
    )
    return "missing_schedule_endpoint"


def _schedule_confirmation(scheduled_event_id, linked):
    if not scheduled_event_id:
        return "missing_schedule_id"
    if not linked:
        return "local_link_unverified"
    return None


def _sync_updated_event(
    session: requests.Session,
    event_api: str,
    event_send_api: str,
    scheduled_event_api: str,
    timeout: int,
    default_team_id: int,
    sync_ctx: _EventSyncContext,
) -> Optional[str]:
    linked_rows = _resolve_existing_gateway_rows(
        session=session,
        scheduled_event_api=scheduled_event_api,
        event_data=sync_ctx.event_data,
        timeout=timeout,
    )
    event_ids = sg._unique_positive_ints([row.get("event_id") for row in linked_rows])

    if not event_ids:
        if not scheduled_event_api:
            logger.warning(
                (
                    "Skipped update sync for Plane work-item %s because "
                    "SERVICE_GATEWAY_SCHEDULED_EVENT_API is not configured and no existing mapping was found."
                ),
                sync_ctx.event_data.get("id"),
            )
            return "missing_mapping"

        logger.warning(
            "No existing service-gateway mapping found for Plane work-item %s. Falling back to create flow.",
            sync_ctx.event_data.get("id"),
        )
        return _sync_created_event(
            session=session,
            event_api=event_api,
            event_send_api=event_send_api,
            scheduled_event_api=scheduled_event_api,
            timeout=timeout,
            default_team_id=default_team_id,
            sync_ctx=sync_ctx,
        )

    base_event_payload = sg._make_event_payload(
        sync_ctx.event_data,
        contact=sync_ctx.contact,
        venue=sync_ctx.venue,
        event_date=sync_ctx.event_date,
        event_time=sync_ctx.event_time,
    )

    for service_gateway_event_id in event_ids:
        _send_request(
            session=session,
            method="PUT",
            url=event_api,
            payload=sg._with_row_id_criteria(base_event_payload, service_gateway_event_id),
            timeout=timeout,
        )
        _force_upcoming_status(session, event_api, service_gateway_event_id, timeout)
    linked = _set_issue_sg_event_id(sync_ctx.event_data, event_ids[0])

    if not scheduled_event_api:
        logger.warning(
            "Updated service-gateway /api/event rows for work-item %s but skipped scheduled-event (endpoint missing)",
            sync_ctx.event_data.get("id"),
        )
        _trigger_event_send_for_ids(
            session=session,
            event_api=event_api,
            event_send_api=event_send_api,
            service_gateway_event_ids=event_ids,
            issue_id=sync_ctx.event_data.get("id"),
            timeout=timeout,
        )
        return "missing_schedule_endpoint"

    scheduled_event_ids = sg._unique_positive_ints([row.get("scheduled_event_id") for row in linked_rows])

    if sync_ctx.event_date is None or sync_ctx.event_time is None:
        removed_scheduled_count = 0
        if scheduled_event_ids:
            removed_scheduled_count = _delete_scheduled_rows_if_supported(
                session=session,
                scheduled_event_api=scheduled_event_api,
                timeout=timeout,
                scheduled_event_ids=scheduled_event_ids,
            )

        logger.info(
            (
                "Updated service-gateway /api/event rows for work-item %s, "
                "and removed /api/scheduled-event rows=%s because dt_event/tm_event is missing"
            ),
            sync_ctx.event_data.get("id"),
            removed_scheduled_count,
        )
        _trigger_event_send_for_ids(
            session=session,
            event_api=event_api,
            event_send_api=event_send_api,
            service_gateway_event_ids=event_ids,
            issue_id=sync_ctx.event_data.get("id"),
            timeout=timeout,
        )
        return "partial_delete" if removed_scheduled_count != len(scheduled_event_ids) else None

    scheduled_to_event = {
        row.get("scheduled_event_id"): row.get("event_id")
        for row in linked_rows
        if row.get("scheduled_event_id") is not None and row.get("event_id") in event_ids
    }

    updated_scheduled_count = 0
    for scheduled_event_id in scheduled_event_ids:
        target_event_id = scheduled_to_event.get(scheduled_event_id) or event_ids[0]
        scheduled_payload = sg._make_scheduled_event_payload(
            sync_ctx.event_data,
            target_event_id,
            default_team_id=default_team_id,
            contact=sync_ctx.contact,
        )
        _send_request(
            session=session,
            method="PUT",
            url=scheduled_event_api,
            payload=sg._with_row_id_criteria(scheduled_payload, scheduled_event_id),
            timeout=timeout,
        )
        updated_scheduled_count += 1

    if updated_scheduled_count > 0:
        logger.info(
            ("Updated service-gateway rows for Plane work-item %s (event rows=%s, scheduled-event rows=%s)"),
            sync_ctx.event_data.get("id"),
            len(event_ids),
            updated_scheduled_count,
        )
        _trigger_event_send_for_ids(
            session=session,
            event_api=event_api,
            event_send_api=event_send_api,
            service_gateway_event_ids=event_ids,
            issue_id=sync_ctx.event_data.get("id"),
            timeout=timeout,
        )
        return None if linked else "local_link_unverified"

    scheduled_payload = sg._make_scheduled_event_payload(
        sync_ctx.event_data,
        event_ids[0],
        default_team_id=default_team_id,
        contact=sync_ctx.contact,
    )
    _, scheduled_response_json = _send_request(
        session=session,
        method="POST",
        url=scheduled_event_api,
        payload=scheduled_payload,
        timeout=timeout,
    )

    scheduled_event_id = sg._extract_created_id(scheduled_response_json)
    logger.info(
        ("Updated service-gateway /api/event rows for Plane work-item %s and created /api/scheduled-event id=%s"),
        sync_ctx.event_data.get("id"),
        scheduled_event_id,
    )
    _trigger_event_send_for_ids(
        session=session,
        event_api=event_api,
        event_send_api=event_send_api,
        service_gateway_event_ids=event_ids,
        issue_id=sync_ctx.event_data.get("id"),
        timeout=timeout,
    )
    return _schedule_confirmation(scheduled_event_id, linked)


def _delete_scheduled_rows_if_supported(
    session: requests.Session,
    scheduled_event_api: str,
    timeout: int,
    scheduled_event_ids: list[int],
) -> int:
    deleted_count = 0
    direct_delete_supported = True

    for scheduled_event_id in scheduled_event_ids:
        if direct_delete_supported:
            try:
                _send_request(
                    session=session,
                    method="DELETE",
                    url=scheduled_event_api,
                    payload=sg._make_delete_payload("scheduled_event", scheduled_event_id),
                    timeout=timeout,
                )
                deleted_count += 1
                continue
            except requests.HTTPError as http_error:
                error_text = _http_error_text(http_error)

                if "Handler not found" not in error_text:
                    logger.warning(
                        "Failed deleting /api/scheduled-event id=%s: %s",
                        scheduled_event_id,
                        error_text or http_error,
                    )
                    continue

                direct_delete_supported = False
                logger.warning(
                    (
                        "DELETE /api/scheduled-event is unavailable in service-gateway. "
                        "Falling back to soft-delete via PUT."
                    )
                )

        try:
            _send_request(
                session=session,
                method="PUT",
                url=scheduled_event_api,
                payload=sg._make_scheduled_event_soft_delete_payload(scheduled_event_id),
                timeout=timeout,
            )
            deleted_count += 1
        except requests.HTTPError as http_error:
            logger.warning(
                "Failed soft-deleting /api/scheduled-event id=%s: %s",
                scheduled_event_id,
                _http_error_text(http_error) or http_error,
            )

    return deleted_count


def _sync_deleted_event(
    session: requests.Session,
    event_api: str,
    event_send_api: str,
    scheduled_event_api: str,
    timeout: int,
    event_data: Dict[str, Any],
) -> Optional[str]:
    linked_rows = _resolve_existing_gateway_rows(
        session=session,
        scheduled_event_api=scheduled_event_api,
        event_data=event_data,
        timeout=timeout,
    )
    event_ids = sg._unique_positive_ints(
        [sg._int_field(event_data.get("sg_event_id"))] + [row.get("event_id") for row in linked_rows]
    )
    if not event_ids:
        _set_issue_sg_event_id(event_data, None)
        logger.warning(
            "No service-gateway mapping found for deleted Plane work-item %s; nothing to delete.",
            event_data.get("id"),
        )
        return "missing_mapping"

    _trigger_event_send_for_ids(
        session=session,
        event_api=event_api,
        event_send_api=event_send_api,
        service_gateway_event_ids=event_ids,
        issue_id=event_data.get("id"),
        timeout=timeout,
        # The gateway must load the event to build its notification before DELETE.
        defer_until_commit=False,
    )

    for service_gateway_event_id in event_ids:
        _send_request(
            session=session,
            method="DELETE",
            url=event_api,
            payload=sg._make_delete_payload("event", service_gateway_event_id),
            timeout=timeout,
        )

    scheduled_event_ids = sg._unique_positive_ints([row.get("scheduled_event_id") for row in linked_rows])
    deleted_scheduled_count = 0
    if scheduled_event_api and scheduled_event_ids:
        deleted_scheduled_count = _delete_scheduled_rows_if_supported(
            session=session,
            scheduled_event_api=scheduled_event_api,
            timeout=timeout,
            scheduled_event_ids=scheduled_event_ids,
        )

    logger.info(
        ("Deleted service-gateway rows for Plane work-item %s (event rows=%s, scheduled-event rows=%s)"),
        event_data.get("id"),
        len(event_ids),
        deleted_scheduled_count,
    )
    _set_issue_sg_event_id(event_data, None)
    if not scheduled_event_api:
        return "missing_schedule_endpoint"
    if deleted_scheduled_count != len(scheduled_event_ids):
        return "partial_delete"
    return None


SYNC_STEPS = {
    "created": "team-activity-stream-create",
    "updated": "team-activity-stream-update",
    "deleted": "team-activity-stream-cancel",
}


def _observe_sync(scope, verb, started, result, reason=None):
    if not scope or not settings.CUSTOMER_DIAGNOSTICS_ENABLED:
        return
    try:
        from plane.app.views.workspace.diagnostics import diagnostics_workspace_allowed

        if not diagnostics_workspace_allowed(scope[0]):
            return
        emit(
            "team-activity.stream-sync",
            duration_ms=(time.perf_counter() - started) * 1000,
            outcome={"confirmed": "ok", "failed": "error"}.get(result, "unknown"),
            fields={"action": SYNC_STEPS[verb], "dependency": "gateway", "result": result, "error_code": reason},
            context_override={**(current.get() or context()), "scope": f"{scope[0]}/{scope[1]}"},
        )
    except Exception:
        pass  # The measurement must never change the scheduling result.


@shared_task
def service_gateway_event_sync(
    event: str, verb: str, event_data: Optional[Dict[str, Any]], *, diagnostic_scope=None
) -> None:
    if event not in SUPPORTED_EVENTS or verb not in SUPPORTED_VERBS:
        return

    if not isinstance(event_data, dict):
        logger.warning("Skipping service-gateway sync because event_data is invalid")
        return

    if event_data.get("work_item_type") != Issue.WorkItemType.SCHEDULED_EVENT:
        return

    if is_coaching_card_event_data(event_data):
        logger.info(
            "Skipping service-gateway sync for coaching card issue %s",
            event_data.get("id"),
        )
        return

    started = time.perf_counter()
    if not getattr(settings, "SERVICE_GATEWAY_WEBHOOK_ENABLED", False):
        _observe_sync(diagnostic_scope, verb, started, "skipped", "gateway_sync_disabled")
        return

    if verb == "created":
        existing_sg_event_id = sg._int_field(event_data.get("sg_event_id"))
        if existing_sg_event_id is not None and existing_sg_event_id > 0:
            logger.info(
                "Skipping service-gateway create sync for work-item %s because sg_event_id=%s already exists",
                event_data.get("id"),
                existing_sg_event_id,
            )
            _observe_sync(diagnostic_scope, verb, started, "skipped", "already_linked")
            return

    event_api = getattr(settings, "SERVICE_GATEWAY_EVENT_API", "")
    if not event_api:
        logger.warning("SERVICE_GATEWAY_EVENT_API is empty, skipping service-gateway sync")
        _observe_sync(diagnostic_scope, verb, started, "unverified", "gateway_endpoint_missing")
        return

    event_send_api = getattr(settings, "SERVICE_GATEWAY_EVENT_SEND_API", "")
    scheduled_event_api = getattr(settings, "SERVICE_GATEWAY_SCHEDULED_EVENT_API", "")
    if not scheduled_event_api:
        scheduled_event_api = sg._derive_scheduled_event_api(event_api)

    timeout = int(getattr(settings, "SERVICE_GATEWAY_WEBHOOK_TIMEOUT", 30))
    default_team_id = sg._int_field(getattr(settings, "SERVICE_GATEWAY_DEFAULT_TEAM_ID", 0)) or 0

    try:
        sync_ctx = _build_sync_context(event_data)

        if verb in {"created", "updated"} and (sync_ctx.event_date is None or sync_ctx.event_time is None):
            _set_issue_sg_event_id(sync_ctx.event_data, None)
            logger.info(
                (
                    "Skipping service-gateway %s sync for Plane work-item %s "
                    "because date/time is missing. Keeping work-item in Plane only."
                ),
                verb,
                sync_ctx.event_data.get("id"),
            )
            _observe_sync(diagnostic_scope, verb, started, "skipped", "missing_event_time")
            return

        with requests.Session() as session:
            session.headers.update({"Content-Type": "application/json"})
            handlers = {
                "created": lambda: _sync_created_event(
                    session=session,
                    event_api=event_api,
                    event_send_api=event_send_api,
                    scheduled_event_api=scheduled_event_api,
                    timeout=timeout,
                    default_team_id=default_team_id,
                    sync_ctx=sync_ctx,
                ),
                "updated": lambda: _sync_updated_event(
                    session=session,
                    event_api=event_api,
                    event_send_api=event_send_api,
                    scheduled_event_api=scheduled_event_api,
                    timeout=timeout,
                    default_team_id=default_team_id,
                    sync_ctx=sync_ctx,
                ),
                "deleted": lambda: _sync_deleted_event(
                    session=session,
                    event_api=event_api,
                    event_send_api=event_send_api,
                    scheduled_event_api=scheduled_event_api,
                    timeout=timeout,
                    event_data=sync_ctx.event_data,
                ),
            }
            reason = handlers[verb]()
            _observe_sync(diagnostic_scope, verb, started, "unverified" if reason else "confirmed", reason)

    except ServiceGatewaySyncError:
        _observe_sync(diagnostic_scope, verb, started, "failed", "gateway_sync_failed")
        raise
    except requests.HTTPError as http_error:
        response = getattr(http_error, "response", None)
        if response is not None:
            logger.error(
                "Service-gateway webhook sync failed with HTTP %s",
                response.status_code,
            )
        else:
            logger.error("Service-gateway webhook sync failed with HTTP error: %s", http_error)
        log_exception(http_error)
        _observe_sync(diagnostic_scope, verb, started, "failed", "gateway_http_error")
        raise ServiceGatewaySyncError(_sync_error_message(http_error)) from http_error
    except Exception as exc:
        log_exception(exc)
        logger.error("Service-gateway webhook sync failed: %s", exc)
        if isinstance(exc, requests.exceptions.Timeout):
            _observe_sync(diagnostic_scope, verb, started, "unverified", "gateway_timeout")
        else:
            _observe_sync(diagnostic_scope, verb, started, "failed", "gateway_sync_failed")
        raise ServiceGatewaySyncError(_sync_error_message(exc)) from exc
