"""Approve local MP4 files and program-owned managed HLS output."""

from hashlib import sha256
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit
import os
import re
import stat

from django.conf import settings
from rest_framework.exceptions import NotFound, ValidationError

from plane.db.models import PlaybookFilmApproval, ProjectMember
from plane.db.models.project import ROLE
from plane.utils.media_library import media_library_root, read_manifest, transcode_asset_id, validate_segment


HLS_MASTER = "master.m3u8"
MAX_PLAYLIST_BYTES = 2 * 1024 * 1024
_HLS_EXTENSIONS = {".m3u8", ".ts", ".m4s", ".mp4", ".aac", ".key", ".vtt"}
_HLS_RESOURCE = re.compile(r"(?:[A-Za-z0-9_@+-][A-Za-z0-9_.@+-]*/)*[A-Za-z0-9_@+-][A-Za-z0-9_.@+-]*")
_PLAYLIST_URI = re.compile(r'\b(?:SERVER-)?URI\s*=\s*("[^"]*"|[^,\s]*)')


def can_manage_film(user, project):
    # Call after the Playbook access check. Workspace administration alone is insufficient.
    return ProjectMember.objects.filter(project=project, member=user, is_active=True, role=ROLE.ADMIN.value).exists()


def file_version(path, info):
    if not stat.S_ISREG(info.st_mode) or info.st_size < 12:
        raise NotFound("Film is unavailable.")
    # Bind approval to the local file instance. A rewrite, replacement or storage
    # move requires a fresh approval, including moves that preserve modified time.
    identity = (str(path), info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
    return sha256(repr(identity).encode()).hexdigest()


class ApprovedVideo:
    def __init__(self, path, version):
        self.path = path
        self.version = version
        self.suffix = path.suffix

    def __fspath__(self):
        return str(self.path)

    @property
    def is_hls(self):
        return self.suffix.lower() == ".m3u8"

    def stat(self):
        try:
            info = self.path.lstat()
        except OSError as exc:
            raise NotFound("Film is unavailable.") from exc
        if file_version(self.path, info) != self.version:
            raise NotFound("Film has changed since approval.")
        return info

    def open(self, mode="rb"):
        self.stat()
        try:
            descriptor = os.open(self.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            handle = os.fdopen(descriptor, mode)
        except OSError as exc:
            raise NotFound("Film is unavailable.") from exc
        try:
            if file_version(self.path, os.fstat(handle.fileno())) != self.version:
                raise NotFound("Film has changed since approval.")
            return handle
        except BaseException:
            handle.close()
            raise


def _managed_hls_path(project_id, package_id, artifact_id, raw):
    prefix = urlsplit(getattr(settings, "MEDIA_TRANSCODE_OUTPUT_BASE_URL", "") or "").path.rstrip("/")
    storage = getattr(settings, "MEDIA_TRANSCODE_OUTPUT_ROOT", "")
    if not prefix or not storage:
        return None
    asset_id = transcode_asset_id(project_id, package_id, artifact_id)
    # A managed URL must identify the output for this exact Program artifact.
    if raw != f"{prefix}/{asset_id}/{HLS_MASTER}":
        return None
    path = Path(storage).resolve() / asset_id / HLS_MASTER
    if path.resolve() != path:
        raise NotFound("Film is unavailable.")
    return path


def local_play_video(project_id, package_id, artifact_id, *, allow_hls=False):
    try:
        validate_segment(package_id, "package_id")
        root = media_library_root().resolve()
        package = root / "projects" / str(project_id) / "packages" / package_id
        folder = package / "artifacts"
        manifest_path = package / "manifest.json"
        if folder.resolve() != folder or manifest_path.resolve() != manifest_path:
            raise NotFound("Film is unavailable.")
        manifest = read_manifest(manifest_path)
        artifact = next(
            (row for row in manifest.get("artifacts", []) if isinstance(row, dict) and row.get("name") == artifact_id),
            {},
        )
        raw = artifact.get("path")
        if not isinstance(raw, str) or not raw:
            raise NotFound("Film is unavailable.")
        url = urlsplit(raw)
        path = _managed_hls_path(project_id, package_id, artifact_id, raw) if allow_hls else None
        if path is None:
            if url.scheme or url.netloc or url.query or url.fragment:
                raise NotFound("This film is not in supported Program storage.")
            path = (root / raw).resolve()
            if path.suffix.lower() != ".mp4" or not path.is_relative_to(folder):
                raise NotFound("This film is not in supported Program storage.")
        asset = ApprovedVideo(path, file_version(path, path.lstat()))
        return asset, str(artifact.get("title") or artifact_id)[:255]
    except (AttributeError, OSError, RuntimeError, ValueError, ValidationError) as exc:
        raise NotFound("Film is unavailable.") from exc


def approved_video(approval):
    if approval.revoked_at is not None or approval.deleted_at is not None:
        raise NotFound("Film approval has been revoked.")
    asset, _ = local_play_video(approval.project_id, approval.package_id, approval.artifact_id, allow_hls=True)
    if asset.version != approval.asset_version:
        raise NotFound("Film has changed since approval.")
    return asset


def _validate_hls_resource(resource):
    if (
        len(resource) > 512
        or not _HLS_RESOURCE.fullmatch(resource)
        or PurePosixPath(resource).suffix.lower() not in _HLS_EXTENSIONS
    ):
        raise NotFound("Film resource is unavailable.")


def hls_film_resource(asset, resource):
    if not asset.is_hls:
        raise NotFound()
    _validate_hls_resource(resource)
    asset.stat()
    if resource == HLS_MASTER:
        return asset
    try:
        path = asset.path.parent / resource
        if path.resolve() != path:
            raise NotFound("Film resource is unavailable.")
        return ApprovedVideo(path, file_version(path, path.lstat()))
    except (OSError, RuntimeError) as exc:
        raise NotFound("Film resource is unavailable.") from exc


def checked_film_playlist(asset):
    with asset.open() as handle:
        data = handle.read(MAX_PLAYLIST_BYTES + 1)
    if len(data) > MAX_PLAYLIST_BYTES:
        raise NotFound("Film playlist is unavailable.")
    try:
        playlist = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise NotFound("Film playlist is unavailable.") from exc
    lines = playlist.splitlines()
    if not lines or lines[0] != "#EXTM3U":
        raise NotFound("Film playlist is unavailable.")
    # The decoder may only follow relative resources under this authorized asset.
    for line in lines[1:]:
        line = line.strip()
        if line.startswith("#"):
            for uri in _PLAYLIST_URI.findall(line):
                if not uri.startswith('"') or not uri.endswith('"'):
                    raise NotFound("Film playlist is unavailable.")
                _validate_hls_resource(uri[1:-1])
        elif line:
            _validate_hls_resource(line)
    return data


def resolve_approved_films(project, ids):
    by_id = {entry.pk: entry for entry in PlaybookFilmApproval.objects.filter(project=project, pk__in=ids)}
    if len(by_id) != len(ids):
        raise ValidationError({"film_approval_ids": "Every selected clip needs approval in this Program."})
    result = [by_id[pk] for pk in ids]
    for approval in result:
        try:
            approved_video(approval)
        except NotFound as exc:
            raise ValidationError(
                {"film_approval_ids": "A selected clip changed or lost approval. Refresh the film selection."}
            ) from exc
    return result
