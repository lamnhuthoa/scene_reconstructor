"""Send photos: all at once, or in batches through a draft."""

from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, HTTPException, Request
from starlette.datastructures import FormData

from ..core.security import JobId, OperatorOnly
from ..domain.device import AUTO
from ..domain.engine import (
    ITERATIONS,
    CameraMethod,
    Detail,
    JobOptions,
    PhotoAngle,
    PhotoModel,
    Trainer,
)
from ..domain.errors import BadOptionsError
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
    # Keeps every eighth photo out of the training, and compares it with the scene. For scenes.
    "measure": {"type": "boolean", "default": False},
    "detail": {"type": "string", "enum": [d.value for d in Detail], "default": "balanced"},
    "photo_angle": {"type": "string", "enum": [a.value for a in PhotoAngle], "default": "level"},
    # One that the engine lists in /health.
    "device": {"type": "string", "default": AUTO, "examples": [AUTO, "cuda:0", "gpu:0", "cpu"]},
    # A JSON object with values for the options that the engine lists in /health.
    "engine_options": {"type": "string", "default": "{}", "examples": ['{"sh_degree": 2}']},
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
    return container.jobs.resolve_options(
        engine=text("trainer"),
        camera_method=text("camera_method"),
        # Zero is refused like any other wrong number.
        iterations=int(raw) if raw.isascii() and raw.isdigit() else 0,
        cutout=text("cutout").lower() in {"1", "true"},
        measure=text("measure").lower() in {"1", "true"},
        detail=text("detail", Detail.BALANCED.value),
        photo_angle=text("photo_angle", PhotoAngle.LEVEL.value),
        device=text("device") or AUTO,
        engine_options=_read_engine_options(text("engine_options")),
    )


def _read_engine_options(raw: str) -> dict:
    try:
        values = json.loads(raw or "{}")
    except (ValueError, RecursionError):
        values = None
    if not isinstance(values, dict):
        raise BadOptionsError("engine_options must be a JSON object.")
    return values


async def _submit(
    images: list[CheckedImage],
    options: JobOptions,
    container: ContainerDep,
) -> JobResponse:
    job = await container.jobs.submit(images, options)
    container.jobs.start(job.id)
    count = len(images)
    return JobResponse(
        job_id=job.id,
        status=job.status,
        message=(
            f"{count} {'photo' if count == 1 else 'photos'} uploaded. "
            f"Starting {container.toolbox.current.engine_name(options.engine)}."
        ),
        pipeline=options.engine,
        one_photo=options.one_photo,
    )


@router.post(
    "/upload",
    response_model=JobResponse,
    openapi_extra=_form_schema({"files": _FILES, **_OPTIONS}, ["files"]),
)
async def upload(request: Request, container: ContainerDep):
    """Upload photos and start a job.

    The form is read here rather than declared as parameters: FastAPI would
    otherwise receive the whole body before it checks access and size.
    """
    container.jobs.require_ready()
    container.jobs.require_free_slot()
    async with open_form(request, container.settings) as form:
        options = _read_options(form, container)
        images = await asyncio.to_thread(
            check_images, form, container.settings, container.guard, *container.jobs.photo_limits(options)
        )
        return await _submit(images, options, container)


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
async def submit_draft(job_id: JobId, request: Request, container: ContainerDep):
    """Start a job with the photos of a draft."""
    async with open_form(request, container.settings) as form:
        options = _read_options(form, container)
    draft = container.drafts.take(job_id)
    try:
        minimum, maximum = container.jobs.photo_limits(options)
        if len(draft.images) < minimum or (maximum and len(draft.images) > maximum):
            raise HTTPException(400, f"Expected at least {minimum} photos.")
        return await _submit(draft.images, options, container)
    finally:
        await container.drafts.close(draft)
