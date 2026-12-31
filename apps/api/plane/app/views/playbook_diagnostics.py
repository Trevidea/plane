"""Account-local operational measurements for authorized player Play copies."""

import json
import math
import os
import re
import time
from datetime import datetime

from django.conf import settings
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from plane.app.views.player_activity import PlayerActivityBase
from plane.app.views.playbook_copies import player_published_card
from plane.app.views.workspace.diagnostics import diagnostics_workspace_allowed
from plane.utils.diagnostic_logging import logger

MOBILE_STEPS = {
    "playbook-mobile-review",
    "playbook-mobile-sync",
    "playbook-mobile-open",
    "playbook-mobile-film-prepare",
    "playbook-mobile-hls-first-frame",
    "playbook-mobile-mp4-first-frame",
    "playbook-mobile-buffering",
}


def player_playbook_measurement(body, scope, workspace_id):
    if not isinstance(body, dict) or set(body) != {
        "operation_id",
        "workflow_step",
        "occurred_at",
        "duration_ms",
        "outcome",
    }:
        raise ValueError("Invalid measurement")
    identity, step = body["operation_id"], body["workflow_step"]
    duration, outcome, occurred_at = body["duration_ms"], body["outcome"], body["occurred_at"]
    if (
        not isinstance(identity, str)
        or not re.fullmatch(r"player-[a-z0-9]{1,16}-[a-z0-9]{1,24}", identity)
        or not isinstance(step, str)
        or step not in MOBILE_STEPS
        or not isinstance(outcome, str)
        or outcome not in {"ok", "error", "unverified"}
        or isinstance(duration, bool)
        or not isinstance(duration, (int, float))
        or not math.isfinite(duration)
        or not 0 <= duration <= 3600000
        or not isinstance(occurred_at, str)
        or len(occurred_at) > 35
        or not occurred_at.endswith("Z")
        or abs(datetime.fromisoformat(occurred_at.replace("Z", "+00:00")).timestamp() - time.time()) > 86400
    ):
        raise ValueError("Invalid measurement")
    event = (
        "coaching-card." + {"ok": "acknowledged", "error": "failed", "unverified": "confirmation-unverified"}[outcome]
    )
    return {
        "schema_version": "1.0",
        "service": "plane-api",
        "environment": os.environ.get("KANAVIO_ENVIRONMENT", "production"),
        "kind": "coaching-card",
        "scope": scope,
        "operation_id": identity,
        "request_id": identity,
        "record_id": f"{identity}:{event}"
        + (f":{workspace_id.hex}" if settings.CUSTOMER_DIAGNOSTICS_WORKSPACE_DAILY_SUMMARIES else ""),
        "clock_id": f"player-mobile:{identity}",
        "timestamp": occurred_at,
        "operation_started_at": occurred_at,
        "offset_ms": 0,
        "duration_ms": duration,
        "event_name": event,
        "outcome": "cancelled" if outcome == "unverified" else outcome,
        "attributes": {"action": step},
    }


class PlaybookPlayerDiagnosticsThrottle(UserRateThrottle):
    rate = "30/min"
    scope = "playbook_player_diagnostics"


class PlaybookPlayerDiagnosticsEndpoint(PlayerActivityBase):
    throttle_classes = [PlaybookPlayerDiagnosticsThrottle]

    def post(self, request, slug, project_id, issue_id):
        if not settings.CUSTOMER_DIAGNOSTICS_ENABLED or not diagnostics_workspace_allowed(slug):
            return Response({"enabled": False})
        if not request.user.is_active or request.user.is_bot:
            return Response({"error": "Diagnostics unavailable."}, status=403)
        card = player_published_card(request.user, slug, project_id, issue_id)
        size = request.META.get("CONTENT_LENGTH") or "0"
        if not str(size).isdigit() or int(size) > 4096:
            return Response({"error": "Invalid measurement size."}, status=400)
        try:
            raw = request.stream.read(4097)
            if len(raw) > 4096:
                raise ValueError("Measurement too large")
            record = player_playbook_measurement(json.loads(raw), f"{slug}/{project_id}", card.publication.workspace_id)
        except (ValueError, TypeError, OverflowError, RecursionError):
            return Response({"error": "Invalid Playbook measurement."}, status=400)
        try:
            (logger.error if record["outcome"] == "error" else logger.info)(record["event_name"], extra=record)
        except Exception:
            return Response({"error": "Measurement unavailable."}, status=503)
        return Response({"accepted": True})
