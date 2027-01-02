"""Follow, manage and download jobs."""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict

from ..core.security import JobId, OperatorOnly, is_operator, resolve_inside
from ..domain.engine import Detail
from ..domain.job import JobResponse, JobResult, JobStatus
from ..services.jobs import file_urls
from ..services.uploads import limit_body
from .deps import ContainerDep
from .files import send_file

_MAX_BODY_BYTES = 64 * 1024


class SmallBodyRoute(APIRoute):
    """Refuses large bodies. FastAPI reads the whole body before it checks access."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def limited(request: Request):
            return await handler(limit_body(request, _MAX_BODY_BYTES, "The request is too large."))

        return limited


router = APIRouter(prefix="/api", tags=["jobs"], route_class=SmallBodyRoute)

_DOWNLOADS = {
    "ply": ("gaussian_ply", "application/octet-stream", "ply"),
    "glb": ("mesh_glb", "model/gltf-binary", "glb"),
    "manifest": ("scene_manifest", "application/json", "json"),
}


class ModelRequest(BaseModel):
    detail: Detail = Detail.BALANCED


class RebuildRequest(BaseModel):
    """What to change. The rest is taken from the old job."""

    # A misspelt option would otherwise cost hours with the wrong engine.
    model_config = ConfigDict(extra="forbid")

    engine: Optional[str] = None
    camera_method: Optional[str] = None
    iterations: Optional[int] = None
    cutout: Optional[bool] = None
    measure: Optional[bool] = None
    detail: Optional[str] = None
    photo_angle: Optional[str] = None
    device: Optional[str] = None
    # Changes to the options of an added engine, by their names.
    engine_options: Optional[dict[str, Any]] = None


@router.get("/status/{job_id}", response_model=JobResponse)
def get_status(job_id: JobId, request: Request, container: ContainerDep):
    job = container.jobs.get(job_id)
    message = job.message or job.error or ""
    if job.status == JobStatus.FAILED and not is_operator(request):
        # The full error can contain server paths and command lines.
        message = "Processing failed."
    return JobResponse(
        job_id=job.id, status=job.status, message=message, pipeline=job.metrics.pipeline_mode,
        one_photo=bool(job.options and job.options.one_photo),
    )


@router.get("/result/{job_id}", response_model=JobResult)
def get_result(job_id: JobId, request: Request, container: ContainerDep):
    job = container.jobs.get(job_id)
    operator = is_operator(request)
    error = job.error
    if error and not operator:
        error = "Processing failed."
    return JobResult(
        job_id=job.id,
        status=job.status,
        files=file_urls(job),
        metrics=job.metrics,
        error=error,
        created_at=job.created_at,
        original_filename=job.original_filename,
        options=job.options,
        # An id opens a scene, so a visitor learns only the one they were given.
        source_id=job.source_id if operator else None,
        cameras_from=job.cameras_from if operator else None,
    )


@router.get("/download/{job_id}")
def download(
    job_id: JobId,
    request: Request,
    container: ContainerDep,
    format: str = Query(default="ply", description="File format: ply, glb or manifest"),
):
    job = container.jobs.get(job_id)
    if job.status != JobStatus.READY:
        raise HTTPException(400, "Job not completed")
    if format.lower() not in _DOWNLOADS:
        raise HTTPException(400, "format must be ply, glb or manifest.")
    key, media_type, suffix = _DOWNLOADS[format.lower()]
    relative = getattr(job.files, key)
    path = resolve_inside(container.settings.outputs_dir, relative) if relative else None
    if path is None or not path.is_file():
        raise HTTPException(404, f"File not found for format: {format}")
    name = (job.original_filename or "scene").rsplit(".", 1)[0]
    filename = f"{name}_{job_id[:8]}.{suffix}"
    return send_file(path, request, media_type=media_type, filename=filename)


@router.post("/cancel/{job_id}", response_model=JobResponse, dependencies=[OperatorOnly])
def cancel(job_id: JobId, container: ContainerDep):
    job = container.jobs.cancel(job_id)
    return JobResponse(job_id=job.id, status=job.status, message=job.message or "")


@router.get("/jobs", dependencies=[OperatorOnly])
def list_jobs(container: ContainerDep) -> dict:
    return {"jobs": container.jobs.list_summaries()}


@router.delete("/jobs/{job_id}", dependencies=[OperatorOnly])
def delete(job_id: JobId, container: ContainerDep) -> dict:
    container.jobs.delete(job_id)
    return {"deleted": True, "job_id": job_id}


@router.post("/jobs/{job_id}/model", dependencies=[OperatorOnly])
async def make_model(job_id: JobId, body: ModelRequest, container: ContainerDep) -> dict:
    """Make the GLB of a finished scene, with the chosen number of triangles."""
    return {"files": file_urls(await container.jobs.make_model(job_id, body.detail))}


@router.post("/jobs/{job_id}/rebuild", response_model=JobResponse, dependencies=[OperatorOnly])
async def rebuild(job_id: JobId, container: ContainerDep, body: Optional[RebuildRequest] = None):
    """Build the photos of a job again as a new job, for example with another engine."""
    chosen = body.model_dump() if body else {}
    # Forms send an empty text for "as before".
    changes = {name: value for name, value in chosen.items() if value not in (None, "")}
    job = await container.jobs.rebuild(job_id, changes)
    container.jobs.start(job.id)
    count, engine = job.metrics.input_count, job.options.engine
    return JobResponse(
        job_id=job.id,
        status=job.status,
        message=(
            f"Building the same {'photo' if count == 1 else f'{count} photos'} again "
            f"with {container.toolbox.current.engine_name(engine)}."
        ),
        pipeline=engine,
        one_photo=job.options.one_photo,
    )
