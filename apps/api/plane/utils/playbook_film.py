"""Approved progressive film files only; never follow a remote or HLS source."""

from hashlib import sha256
from urllib.parse import urlsplit
import os
import stat

from rest_framework.exceptions import NotFound, ValidationError

from plane.db.models import PlaybookFilmApproval, ProjectMember
from plane.db.models.project import ROLE
from plane.utils.media_library import media_library_root, read_manifest, validate_segment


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


def local_play_video(project_id, package_id, artifact_id):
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
        if url.scheme or url.netloc or url.query or url.fragment:
            raise NotFound("Only local MP4 film can be approved.")
        path = (root / raw).resolve()
        if path.suffix.lower() != ".mp4" or not path.is_relative_to(folder):
            raise NotFound("Only local MP4 film can be approved.")
        asset = ApprovedVideo(path, file_version(path, path.lstat()))
        return asset, str(artifact.get("title") or artifact_id)[:255]
    except (AttributeError, OSError, RuntimeError, ValueError, ValidationError) as exc:
        raise NotFound("Film is unavailable.") from exc


def approved_video(approval):
    if approval.revoked_at is not None or approval.deleted_at is not None:
        raise NotFound("Film approval has been revoked.")
    asset, _ = local_play_video(approval.project_id, approval.package_id, approval.artifact_id)
    if asset.version != approval.asset_version:
        raise NotFound("Film has changed since approval.")
    return asset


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
