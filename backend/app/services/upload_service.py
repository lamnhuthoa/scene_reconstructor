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

from ..config import settings
from ..utils.image_processing import InvalidImageError, inspect_image, make_thumbnail
from .engines import Engine

logger = logging.getLogger(__name__)

ALLOWED_ITERATIONS = {7000, 15000, 30000, 50000}
DEFAULT_ITERATIONS = 30000
THUMBNAIL_NAME = "thumbnail.webp"
# Room for multipart headers on top of the image bytes.
_FORM_OVERHEAD = 1024 * 1024
_MB = 1024 * 1024


@dataclass(frozen=True)
class CheckedImage:
    upload: UploadFile
    extension: str


def _too_large() -> HTTPException:
    return HTTPException(
        status_code=413,
        detail=(
            f"The upload is larger than {settings.max_upload_bytes // _MB} MB. "
            "Use fewer or smaller images."
        ),
    )


def limit_body(request: Request, max_bytes: int) -> Request:
    """Return a request whose body fails with 413 once it passes the limit."""
    try:
        declared = int(request.headers.get("content-length", "0"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid Content-Length.") from None
    if declared > max_bytes:
        raise _too_large()

    received = 0

    async def receive():
        nonlocal received
        message = await request.receive()
        received += len(message.get("body", b""))
        if received > max_bytes:
            raise _too_large()
        return message

    return Request(request.scope, receive)


def open_form(request: Request):
    """Parse the multipart body within the configured limits."""
    limited = limit_body(request, settings.max_upload_bytes + _FORM_OVERHEAD)
    return limited.form(max_files=settings.max_images, max_fields=10)


def parse_iterations(form: FormData) -> int:
    raw = form.get("training_iterations", str(DEFAULT_ITERATIONS))
    try:
        value = int(str(raw))
    except ValueError:
        value = -1
    if value not in ALLOWED_ITERATIONS:
        raise HTTPException(
            status_code=400,
            detail=(
                "training_iterations must be one of: 7000 (Quick), "
                "15000 (Standard), 30000 (High Quality), 50000 (Ultra)."
            ),
        )
    return value


def parse_engine(form: FormData, field: str, choices: list[Engine]) -> str:
    """Return the chosen engine, or the first one that works."""
    chosen = str(form.get(field) or "")
    available = [engine.id for engine in choices if engine.available]
    if not chosen and available:
        return available[0]
    if chosen in available:
        return chosen
    raise HTTPException(
        status_code=400,
        detail=f"{field} must be one of: {', '.join(available) or 'none available'}.",
    )


def check_images(
    form: FormData, minimum: int | None = None, maximum: int | None = None
) -> list[CheckedImage]:
    """Validate every uploaded file without writing anything to the job store."""
    uploads = [
        item
        for item in form.getlist("files")
        if isinstance(item, UploadFile) and item.filename
    ]
    if not uploads:
        raise HTTPException(status_code=400, detail="No files provided")
    minimum = minimum or settings.min_images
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
    return checked


def store_images(images: list[CheckedImage], job_dir: Path) -> list[Path]:
    """Save checked images under names we choose, never the client's."""
    uploads_dir = job_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    saved = []
    for index, image in enumerate(images):
        target = uploads_dir / f"view_{index:03d}{image.extension}"
        image.upload.file.seek(0)
        with open(target, "wb") as handle:
            shutil.copyfileobj(image.upload.file, handle)
        saved.append(target)
    make_thumbnail(saved[0], job_dir / THUMBNAIL_NAME)
    return saved
