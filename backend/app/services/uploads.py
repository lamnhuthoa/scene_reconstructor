"""Read, check and store an image upload.

The body is limited while it streams in, and every file is checked before a job
folder is created, so a rejected upload leaves nothing behind.
"""

from __future__ import annotations

import logging
import shutil
from dataclasses import dataclass
from pathlib import Path

from fastapi import HTTPException, Request
from starlette.datastructures import FormData, UploadFile

from ..core.config import Settings
from ..pipeline.photo_guard import GuardUnavailableError, PhotoGuard
from ..pipeline.photos import InvalidImageError, inspect_image, make_thumbnail
from ..pipeline.reuse import link_or_copy

logger = logging.getLogger(__name__)

THUMBNAIL_NAME = "thumbnail.webp"
# Room for multipart headers on top of the image bytes.
_FORM_OVERHEAD = 1024 * 1024
_MB = 1024 * 1024


@dataclass(frozen=True)
class CheckedImage:
    upload: UploadFile
    extension: str


def limit_body(request: Request, max_bytes: int, problem: str) -> Request:
    """Return a request whose body fails with 413 once it passes the limit."""
    try:
        declared = int(request.headers.get("content-length", "0"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid Content-Length.") from None
    if declared > max_bytes:
        raise HTTPException(status_code=413, detail=problem)

    received = 0

    async def receive():
        nonlocal received
        message = await request.receive()
        received += len(message.get("body", b""))
        if received > max_bytes:
            raise HTTPException(status_code=413, detail=problem)
        return message

    return Request(request.scope, receive)


def open_form(request: Request, settings: Settings):
    """Parse the multipart body within the configured limits."""
    limited = limit_body(
        request,
        settings.max_upload_bytes + _FORM_OVERHEAD,
        f"The upload is larger than {settings.max_upload_bytes // _MB} MB. "
        "Use fewer or smaller images.",
    )
    return limited.form(max_files=settings.max_images, max_fields=10)


def check_images(
    form: FormData,
    settings: Settings,
    guard: PhotoGuard | None,
    minimum: int,
    maximum: int | None = None,
) -> list[CheckedImage]:
    """Validate every uploaded file without writing anything to the job store."""
    uploads = [
        item
        for item in form.getlist("files")
        if isinstance(item, UploadFile) and item.filename
    ]
    if not uploads:
        raise HTTPException(status_code=400, detail="No files provided")
    if len(uploads) < minimum:
        raise HTTPException(
            status_code=400,
            detail=f"At least {minimum} photos are needed. You uploaded {len(uploads)}.",
        )
    if maximum and len(uploads) > maximum:
        raise HTTPException(
            status_code=400,
            detail=f"This option uses {maximum} photo. You uploaded {len(uploads)}.",
        )

    checked = []
    for upload in uploads:
        if (upload.size or 0) > settings.max_image_bytes:
            raise HTTPException(
                status_code=413,
                detail=(
                    f"{upload.filename} is larger than "
                    f"{settings.max_image_bytes // _MB} MB."
                ),
            )
        try:
            extension = inspect_image(upload.file)
        except InvalidImageError as exc:
            raise HTTPException(
                status_code=400, detail=f"{upload.filename}: {exc}"
            ) from exc
        checked.append(CheckedImage(upload, extension))
    if guard:
        _refuse_sexual_photos(checked, guard)
    return checked


def _refuse_sexual_photos(images: list[CheckedImage], guard: PhotoGuard) -> None:
    for image in images:
        try:
            refused = guard.refuses(image.upload.file)
        except GuardUnavailableError as exc:
            raise HTTPException(
                status_code=503,
                detail="The photo check is not ready, so photos cannot be accepted. Try again later.",
            ) from exc
        if refused:
            logger.warning("The photo check refused an upload.")  # never the file name
            raise HTTPException(
                status_code=422,
                detail=(
                    f"{image.upload.filename} looks like nudity or sexual content, which this "
                    "server does not accept. None of these photos were kept."
                ),
            )


def store_images(
    images: list[CheckedImage], job_dir: Path, first_index: int = 0
) -> list[Path]:
    """Save checked images under names we choose, never the client's."""
    uploads_dir = job_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    saved = []
    for index, image in enumerate(images, first_index):
        target = uploads_dir / f"view_{index:03d}{image.extension}"
        image.upload.file.seek(0)
        with open(target, "wb") as handle:
            shutil.copyfileobj(image.upload.file, handle)
        saved.append(target)
    if first_index == 0:
        make_thumbnail(saved[0], job_dir / THUMBNAIL_NAME)
    return saved


def reuse_images(photos: list[Path], job_dir: Path) -> None:
    """Give a job the stored photos of another one, under the same names."""
    uploads_dir = job_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    for photo in photos:
        link_or_copy(photo, uploads_dir / photo.name)
    make_thumbnail(photos[0], job_dir / THUMBNAIL_NAME)
