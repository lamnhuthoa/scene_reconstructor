"""Send photos: all at once, or in batches through a draft."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from starlette.datastructures import FormData

from ..core.security import JobId, OperatorOnly
from ..domain.engine import (
    ITERATIONS,
    CameraMethod,
    Detail,
    JobOptions,
    PhotoAngle,
    PhotoModel,
    Trainer,
)
from ..domain.job import JobResponse
from ..services.uploads import CheckedImage, check_images, open_form
from .deps import ContainerDep

router = APIRouter(prefix="/api", tags=["upload"], dependencies=[OperatorOnly])

_FILES = {"type": "array", "items": {"type": "string", "format": "binary"}}
_OPTIONS = {
    "training_iterations": {"type": "integer", "enum": list(ITERATIONS), "default": 30000},
    # Engines from the engines/ folder have ids of their own.
    "trainer": {"type": "string", "examples": [e.value for e in (*Trainer, *PhotoModel)]},
    "camera_method": {"type": "string", "enum": [m.value for m in CameraMethod]},
    "cutout": {"type": "boolean", "default": False},
    "detail": {"type": "string", "enum": [d.value for d in Detail], "default": "balanced"},
    "photo_angle": {"type": "string", "enum": [a.value for a in PhotoAngle], "default": "level"},
}


def _form_schema(properties: dict, required: list[str]) -> dict:
    schema = {"type": "object", "required": required, "properties": properties}
    return {
        "requestBody": {"required": True, "content": {"multipart/form-data": {"schema": schema}}}
    }


def _read_options(form: FormData, container: ContainerDep) -> JobOptions:
    def text(name: str, default: str = "") -> str:
        value = form.get(name)
        return value if isinstance(value, str) else default

    raw = text("training_iterations", "30000")
    iterations = int(raw) if raw.isascii() and raw.isdigit() else 0
    if iterations not in ITERATIONS:
        raise HTTPException(
            400,
            "training_iterations must be one of: 7000 (Quick), 15000 (Standard), "
            "30000 (High Quality), 50000 (Ultra).",
        )
    detail = text("detail", Detail.BALANCED.value)
    if detail not in {d.value for d in Detail}:
        raise HTTPException(400, "detail must be one of: light, balanced, detailed.")
    angle = text("photo_angle", PhotoAngle.LEVEL.value)
    if angle not in {a.value for a in PhotoAngle}:
        raise HTTPException(400, "photo_angle must be one of: level, above, high.")
    try:
        return container.jobs.resolve_options(
            engine=text("trainer"),
            camera_method=text("camera_method"),
            iterations=iterations,
            cutout=text("cutout").lower() in {"1", "true"},
            detail=Detail(detail),
            photo_angle=PhotoAngle(angle),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


def _bounds(options: JobOptions, container: ContainerDep) -> tuple[int, int | None]:
    return (1, 1) if options.one_photo else (container.settings.min_images, None)


async def _submit(
    images: list[CheckedImage],
    options: JobOptions,
    container: ContainerDep,
    tasks: BackgroundTasks,
) -> JobResponse:
    try:
        job = await container.jobs.submit(images, options)
    except OSError as exc:
        raise HTTPException(500, "The photos could not be saved.") from exc
    tasks.add_task(container.jobs.run, job.id)
    count = len(images)
    return JobResponse(
        job_id=job.id,
        status=job.status,
        message=(
            f"{count} {'photo' if count == 1 else 'photos'} uploaded. "
            f"Starting {container.toolbox.engine_name(options.engine)}."
        ),
        pipeline=options.engine,
    )


@router.post(
    "/upload",
    response_model=JobResponse,
    openapi_extra=_form_schema({"files": _FILES, **_OPTIONS}, ["files"]),
)
async def upload(request: Request, tasks: BackgroundTasks, container: ContainerDep):
    """Upload photos and start a job.

    The form is read here rather than declared as parameters: FastAPI would
    otherwise receive the whole body before it checks access and size.
    """
    container.jobs.require_ready()
    container.jobs.require_free_slot()
    async with open_form(request, container.settings) as form:
        options = _read_options(form, container)
        images = await asyncio.to_thread(
            check_images, form, container.settings, container.guard, *_bounds(options, container)
        )
        return await _submit(images, options, container, tasks)


@router.post("/drafts")
def create_draft(container: ContainerDep) -> dict:
    """Open an upload that arrives in several requests."""
    container.jobs.require_ready()
    container.jobs.require_free_slot()
    return {"draft_id": container.drafts.create()}


@router.post("/drafts/{job_id}/photos", openapi_extra=_form_schema({"files": _FILES}, ["files"]))
async def add_photos(job_id: JobId, request: Request, container: ContainerDep) -> dict:
    """Add a batch of photos to a draft."""
    async with open_form(request, container.settings) as form:
        images = await asyncio.to_thread(check_images, form, container.settings, container.guard, 1)
        count = await asyncio.to_thread(container.drafts.add, job_id, images)
    return {"photos": count}


@router.post(
    "/drafts/{job_id}/submit",
    response_model=JobResponse,
    openapi_extra=_form_schema(_OPTIONS, []),
)
async def submit_draft(
    job_id: JobId, request: Request, tasks: BackgroundTasks, container: ContainerDep
):
    """Start a job with the photos of a draft."""
    async with open_form(request, container.settings) as form:
        options = _read_options(form, container)
    draft = container.drafts.take(job_id)
    try:
        minimum, maximum = _bounds(options, container)
        if len(draft.images) < minimum or (maximum and len(draft.images) > maximum):
            raise HTTPException(400, f"Expected at least {minimum} photos.")
        return await _submit(draft.images, options, container, tasks)
    finally:
        await container.drafts.close(draft)
