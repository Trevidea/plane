"""Short-lived, assignment-scoped media delivery for linked players."""

import hashlib
import json
import mimetypes
import math
import re
from datetime import timedelta
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

from django.core import signing
from django.conf import settings
from django.http import HttpResponse, StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from plane.app.views.base import BaseAPIView
from plane.app.views.player_archive_media import archive_transport_allowed, stream_archive
from plane.db.models import User
from plane.utils.coaching_card import COACHING_CARD_CATEGORY
from plane.utils.coaching_card_clips import normalize_card_clips
from plane.utils.media_library import manifest_path, media_library_root, package_root, read_manifest, validate_segment
from plane.utils.player_activity_access import clip_media_reference
from plane.utils.user_role_access import has_user_role

GRANT_SECONDS = 300
GRANT_SALT = "plane.player.card-media.v1"
HLS_EXTENSIONS = {".m3u8", ".ts", ".m4s", ".mp4", ".aac", ".key", ".vtt"}
GATEWAY_THUMBNAIL = re.compile(r"/sports/api/blobs/thumbnails/[A-Za-z0-9_-]{1,255}\.jpg")
THUMBNAIL_RESOURCE = "poster"


class PlaybackChanged(APIException):
    status_code = 409
    default_detail = "This card changed. Refresh it before playing this clip."


class MediaSourceUnavailable(APIException):
    status_code = 422
    default_detail = "This clip's video source is unavailable. Contact your coach."


def _archived_playlist_url(filename):
    base = getattr(settings, "PLAYER_ARCHIVED_HLS_BASE_URL", "").strip()
    if not base:
        # The existing event/coach viewer serves saved playlist filenames under /hls/.
        event_api = urlsplit(getattr(settings, "SERVICE_GATEWAY_EVENT_API", ""))
        if event_api.username or event_api.password:
            raise MediaSourceUnavailable()
        base = f"{event_api.scheme}://{event_api.netloc}/hls"
    parsed = urlsplit(base)
    if (
        not archive_transport_allowed(parsed)
        or not parsed.netloc
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or any(part in {".", ".."} for part in parsed.path.split("/"))
        or "%" in parsed.path
        or "\\" in parsed.path
    ):
        raise MediaSourceUnavailable()
    return base.rstrip("/") + "/" + filename


def _assigned(user, slug, project_id, card_id):
    from plane.utils.player_activity_access import player_activities

    return get_object_or_404(
        player_activities(user),
        pk=card_id,
        project_id=project_id,
        project__workspace__slug=slug,
        category=COACHING_CARD_CATEGORY,
    )


def _playback_revision(clip, source, clip_id, association_id):
    clip_source = clip.get("source_media") or {}

    def clock(value):
        return None if value is None else math.floor(value * 1_000_000 + 0.5)

    identity = [
        clip_id,
        association_id or None,
        clip.get("source_url") or None,
        clip_source.get("package_id") or None,
        clip_source.get("artifact_id") or None,
        clock(clip.get("start_seconds")),
        clock(clip.get("end_seconds")),
        clock(clip.get("source_start_seconds")),
        clock(clip.get("duration_seconds")),
        clip.get("playback_mode") or None,
        source.get("package_id") or None,
        source.get("artifact_id") or None,
    ]
    return hashlib.sha256(json.dumps(identity, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def _player_revision(card, user, clip_index):
    from plane.utils.player_activity_access import activity_data

    clips = activity_data(card, user)["clips"]
    if clip_index < 0 or clip_index >= len(clips):
        raise NotFound("Video not found.")
    visible = clips[clip_index]
    clip = {
        "source_url": visible["sourceUrl"],
        "start_seconds": visible["startSeconds"],
        "end_seconds": visible["endSeconds"],
        "source_start_seconds": visible.get("sourceStartSeconds"),
        "duration_seconds": visible["durationSeconds"],
        "playback_mode": visible.get("playbackMode"),
    }
    return _playback_revision(clip, {}, visible["key"], None)


def _transcoded_file(raw_path):
    prefix = urlsplit(getattr(settings, "MEDIA_TRANSCODE_OUTPUT_BASE_URL", "")).path.rstrip("/")
    root = getattr(settings, "MEDIA_TRANSCODE_OUTPUT_ROOT", "")
    if not prefix or not root or not raw_path.startswith(prefix + "/"):
        return None
    relative = raw_path[len(prefix) + 1 :]
    if any(char in relative for char in ("%", "\\", "?", "#")):
        raise MediaSourceUnavailable()
    parts = relative.split("/")
    if len(parts) < 2 or any(part in {"", ".", ".."} for part in parts):
        raise MediaSourceUnavailable()
    root = Path(root).resolve()
    asset = (root / parts[0]).resolve()
    main = (root / relative).resolve()
    if asset == root or not asset.is_relative_to(root) or not main.is_relative_to(asset) or not main.is_file():
        raise MediaSourceUnavailable()
    return main


def _same_site_thumbnail_path(value):
    if not isinstance(value, str) or len(value) > 2048 or re.search(r"[\x00-\x20\x7f\\?#]", value):
        return None
    try:
        parsed = urlsplit(value)
        if value.startswith("/") and not value.startswith("//"):
            return parsed.path
        configured = urlsplit(getattr(settings, "WEB_URL", "") or "")
    except ValueError:
        return None
    if parsed.scheme == configured.scheme == "https" and parsed.netloc and parsed.netloc == configured.netloc:
        if not parsed.username and not parsed.password:
            return parsed.path
    return None


def _library_thumbnail_reference(card, path, media):
    if path is None or not isinstance(media, dict):
        return None
    prefix = f"/api/workspaces/{card.project.workspace.slug}/projects/{card.project_id}/media-library/packages/"
    if not path.startswith(prefix):
        return None
    match = re.fullmatch(r"([A-Za-z0-9_-]{1,255})/artifacts/([A-Za-z0-9_-]{1,255})/file/", path[len(prefix) :])
    source_id = media.get("artifact_id")
    if (
        not match
        or match[1] != media.get("package_id")
        or not isinstance(source_id, str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{1,255}", source_id)
    ):
        return None
    return [match[1], source_id, match[2]]


def player_clip_thumbnail_url(card, user, clip, media):
    path = _same_site_thumbnail_path(clip.get("thumbnail"))
    if path and GATEWAY_THUMBNAIL.fullmatch(path):
        return path
    reference = _library_thumbnail_reference(card, path, media)
    if reference is None:
        return None
    token = signing.dumps(
        {
            "user": str(user.pk),
            "slug": card.project.workspace.slug,
            "project": str(card.project_id),
            "card": str(card.pk),
            "thumbnail": reference,
        },
        salt=GRANT_SALT,
        compress=True,
    )
    return reverse("player-signed-media", kwargs={"token": token, "resource": THUMBNAIL_RESOURCE})


def _thumbnail_file(card, reference):
    data = card.coaching_card_data or {}
    clips = [clip for playlist in data.get("playlists") or [] for clip in playlist.get("clips") or []]
    if not data.get("playlists") and data.get("primary_clip"):
        primary = data["primary_clip"]
        clips = [{**primary, "id": primary.get("clip_id")}]
    if not any(
        _library_thumbnail_reference(
            card, _same_site_thumbnail_path(clip.get("thumbnail")), clip_media_reference(data, clip)
        )
        == reference
        for clip in clips
    ):
        raise NotFound("Thumbnail not found.")

    package_id, source_id, poster_id = reference
    try:
        package = package_root(str(card.project_id), package_id)
        artifacts = read_manifest(package / "manifest.json")["artifacts"]
        poster = next((item for item in artifacts if item.get("name") == poster_id), {})
        source = next((item for item in artifacts if item.get("name") == source_id), {})
        raw_path = poster.get("path")
        if (
            not source
            or not isinstance(raw_path, str)
            or (poster.get("format") != "thumbnail" and poster.get("action") != "preview")
            or poster.get("link") != source_id
        ):
            raise NotFound("Thumbnail not found.")
        delivery = urlsplit(raw_path)
        if delivery.scheme or delivery.netloc or delivery.query or delivery.fragment:
            raise NotFound("Thumbnail not found.")

        path = _transcoded_file(raw_path)
        if path is not None:
            # Worker output for the poster must belong to the clip's own video asset.
            source_path = source.get("path")
            video = _transcoded_file(source_path) if isinstance(source_path, str) else None
            if video is None or not path.is_relative_to(video.parent):
                raise NotFound("Thumbnail not found.")
        else:
            path = (media_library_root() / raw_path).resolve()
            if not path.is_relative_to(package) or not path.is_file():
                raise NotFound("Thumbnail not found.")

        with path.open("rb") as image:
            header = image.read(12)
    except (OSError, ValueError, ValidationError, MediaSourceUnavailable) as exc:
        raise NotFound("Thumbnail not found.") from exc
    suffix = path.suffix.lower()
    if (
        (suffix in {".jpg", ".jpeg"} and header.startswith(b"\xff\xd8\xff"))
        or (suffix == ".png" and header.startswith(b"\x89PNG\r\n\x1a\n"))
        or (suffix == ".webp" and header.startswith(b"RIFF") and header[8:12] == b"WEBP")
    ):
        return path
    raise NotFound("Thumbnail not found.")


def _source(card, clip_index, slug, origin, expected=None, player_revision=None):
    original = card.coaching_card_data or {}
    data = normalize_card_clips(original)
    clips = [clip for playlist in data.get("playlists", []) for clip in playlist.get("clips", [])]
    if clip_index < 0 or clip_index >= len(clips):
        raise NotFound("Video not found.")
    clip = clips[clip_index]
    original_clips = [item for playlist in original.get("playlists", []) for item in playlist.get("clips", [])]
    wire = original_clips[clip_index] if original_clips else original.get("primary_clip") or {}
    source = data.get("source_media") or {}
    client_revision = _playback_revision(
        clip,
        source,
        clip.get("id") if original_clips else wire.get("clip_id") or "primary",
        wire.get("association_id"),
    )
    # Both representations are server-derived; never relax stale-source checks.
    if expected is not None and expected not in {client_revision, player_revision}:
        raise PlaybackChanged()
    saved = clip.get("source_media") or {}
    if not saved and clip.get("id") == source.get("artifact_id"):
        saved = source
    # A persisted relative library URL can identify a saved upload, but never grants library-wide access.
    source_url = clip.get("source_url") or ""
    if source_url:
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,511}\.m3u8", source_url, re.IGNORECASE):
            return _archived_playlist_url(source_url), True, client_revision, "archive"
        parsed = urlsplit(source_url)
        pattern = (
            rf"/api/workspaces/{re.escape(slug)}/projects/{card.project_id}/"
            r"media-library/packages/([^/]+)/artifacts/([^/]+)/file/"
        )
        match = re.fullmatch(pattern, parsed.path)
        authority = f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme or parsed.netloc else origin
        if not match or parsed.query or parsed.fragment or authority != origin:
            raise MediaSourceUnavailable()
        saved = {"package_id": unquote(match[1]), "artifact_id": unquote(match[2])}
    if not saved:
        raise MediaSourceUnavailable()
    package_id = validate_segment(saved.get("package_id", ""), "package_id")
    artifact_id = validate_segment(saved.get("artifact_id", ""), "artifact_id")
    manifest_file = manifest_path(str(card.project_id), package_id)
    if not manifest_file.is_file():
        raise MediaSourceUnavailable()
    manifest = read_manifest(manifest_file)
    artifact = next((item for item in manifest.get("artifacts", []) if item.get("name") == artifact_id), None)
    if not artifact or not isinstance(artifact.get("path"), str):
        raise MediaSourceUnavailable()
    delivery = urlsplit(artifact["path"])
    if delivery.scheme or delivery.netloc:
        if (
            delivery.scheme != "https"
            or not delivery.netloc
            or delivery.username
            or delivery.password
            or delivery.fragment
            or f"{delivery.scheme}://{delivery.netloc}" == origin
        ):
            raise MediaSourceUnavailable()
        is_hls = delivery.path.lower().endswith(".m3u8")
        return artifact["path"], is_hls, client_revision, "external"
    transcoded = _transcoded_file(artifact["path"])
    raw = Path(artifact["path"])
    main = transcoded or (raw if raw.is_absolute() else media_library_root() / raw).resolve()
    artifacts = (package_root(str(card.project_id), package_id) / "artifacts").resolve()
    if not transcoded and (
        not artifacts.is_relative_to(media_library_root()) or not main.is_relative_to(artifacts) or not main.is_file()
    ):
        raise MediaSourceUnavailable()
    is_hls = main.suffix.lower() == ".m3u8"
    if is_hls and not transcoded and main.parent != (artifacts / artifact_id).resolve():
        raise MediaSourceUnavailable()
    if not is_hls and main.suffix.lower() not in {".mp4", ".m4v", ".mov", ".webm"}:
        raise MediaSourceUnavailable()
    # Include source metadata and clip clocks so a replaced file/association invalidates old grants.
    revision = hashlib.sha256(
        json.dumps(
            [clip, saved, str(main), main.stat().st_size, main.stat().st_mtime_ns],
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()
    return main, is_hls, revision, "signed"


def _chunks(path, start, length):
    with path.open("rb") as handle:
        handle.seek(start)
        while length:
            chunk = handle.read(min(length, 64 * 1024))
            if not chunk:
                break
            length -= len(chunk)
            yield chunk


def _file_response(request, path):
    size = path.stat().st_size
    start, end, status = 0, size - 1, 200
    requested = request.headers.get("Range")
    if requested:
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", requested) if len(requested) <= 80 else None
        if match and size and any(match.groups()):
            first, last = match.groups()
            start = int(first) if first else max(0, size - int(last))
            end = min(size - 1, int(last)) if first and last else size - 1
        else:
            start, end = 1, 0
        if start > end or start >= size:
            return HttpResponse(status=416, headers={"Content-Range": f"bytes */{size}"})
        status = 206
    length = max(0, end - start + 1)
    content_type = {
        ".m3u8": "application/vnd.apple.mpegurl",
        ".key": "application/octet-stream",
    }.get(path.suffix.lower()) or mimetypes.guess_type(path)[0]
    headers = {"Content-Length": str(length), "Accept-Ranges": "bytes"}
    if status == 206:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    if request.method == "HEAD":
        return HttpResponse(status=status, content_type=content_type or "application/octet-stream", headers=headers)
    return StreamingHttpResponse(
        _chunks(path, start, length),
        status=status,
        content_type=content_type or "application/octet-stream",
        headers=headers,
    )


class PlayerCardPlaybackEndpoint(BaseAPIView):
    user_role_access = True

    def get(self, request, slug, project_id, card_id, clip_index):
        card = _assigned(request.user, slug, project_id, card_id)
        origin = request.build_absolute_uri("/").rstrip("/")
        expected = request.query_params.get("revision")
        player_revision = (
            _player_revision(card, request.user, clip_index)
            if expected is not None and has_user_role(request, self)
            else None
        )
        main, is_hls, revision, delivery = _source(card, clip_index, slug, origin, expected, player_revision)
        if isinstance(main, str) and delivery != "archive":
            return Response(
                {
                    "source_url": main,
                    "content_type": "hls" if is_hls else "progressive",
                    "delivery": delivery,
                    "expires_at": (timezone.now() + timedelta(seconds=GRANT_SECONDS)).isoformat(),
                },
                headers={"Cache-Control": "private, no-store"},
            )
        token = signing.dumps(
            {
                "user": str(request.user.pk),
                "slug": slug,
                "project": str(project_id),
                "card": str(card_id),
                "clip": clip_index,
                "revision": revision,
                "origin": origin,
                "archive": main if delivery == "archive" else None,
            },
            salt=GRANT_SALT,
            compress=True,
        )
        resource = "playlist.m3u8" if delivery == "archive" else main.name if is_hls else "video" + main.suffix.lower()
        return Response(
            {
                "source_url": reverse("player-signed-media", kwargs={"token": token, "resource": resource}),
                "content_type": "hls" if is_hls else "progressive",
                "delivery": "signed",
                "expires_at": (timezone.now() + timedelta(seconds=GRANT_SECONDS)).isoformat(),
            },
            headers={"Cache-Control": "private, no-store"},
        )


class PlayerSignedMediaEndpoint(BaseAPIView):
    user_role_access = True
    authentication_classes = []
    permission_classes = [AllowAny]
    http_method_names = ["get", "head", "options"]

    def get(self, request, token, resource):
        try:
            grant = signing.loads(token, salt=GRANT_SALT, max_age=GRANT_SECONDS)
        except signing.BadSignature:
            raise PermissionDenied("Playback link expired or invalid. Retry the video.")
        if "attachment" in grant:
            from .private_card_attachments import signed_attachment_media

            return signed_attachment_media(request, grant, token, resource)
        if "play_asset" in grant:
            from .playbook_copies import signed_play_media

            return signed_play_media(request, grant, resource)
        user = get_object_or_404(User, pk=grant["user"])
        card = _assigned(user, grant["slug"], grant["project"], grant["card"])
        if "thumbnail" in grant:
            if resource != THUMBNAIL_RESOURCE:
                raise NotFound("Thumbnail not found.")
            response = _file_response(request, _thumbnail_file(card, grant["thumbnail"]))
            response["Cache-Control"] = "private, no-store"
            response["X-Content-Type-Options"] = "nosniff"
            response["Referrer-Policy"] = "no-referrer"
            return response
        main, is_hls, revision, delivery = _source(card, grant["clip"], grant["slug"], grant["origin"])
        if delivery not in {"signed", "archive"} or (delivery == "archive" and grant.get("archive") != main):
            raise PermissionDenied("The video source changed. Retry the video.")
        if revision != grant["revision"]:
            raise PermissionDenied("The video source changed. Retry the video.")
        if delivery == "archive":
            response = stream_archive(request, main, token, resource)
            response["Cache-Control"] = "private, no-store"
            response["X-Content-Type-Options"] = "nosniff"
            response["Referrer-Policy"] = "no-referrer"
            return response
        parts = PurePosixPath(resource).parts
        if not parts or any(part in {".", ".."} for part in resource.split("/")) or "\\" in resource:
            raise NotFound("Video not found.")
        if is_hls:
            path = (main.parent / resource).resolve()
            if not path.is_relative_to(main.parent) or path.suffix.lower() not in HLS_EXTENSIONS:
                raise NotFound("Video not found.")
        else:
            if resource != "video" + main.suffix.lower():
                raise NotFound("Video not found.")
            path = main
        if not path.is_file():
            raise NotFound("Video not found.")
        response = _file_response(request, path)
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        response["Referrer-Policy"] = "no-referrer"
        return response
