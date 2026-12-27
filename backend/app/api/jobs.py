"""Follow, manage and download jobs."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..core.security import JobId, OperatorOnly, is_operator, resolve_inside
from ..domain.engine import Detail
from ..domain.job import JobResponse, JobResult, JobStatus
from ..services.jobs import file_urls
from .deps import ContainerDep

router = APIRouter(prefix="/api", tags=["jobs"])

_DOWNLOADS = {
    "ply": ("gaussian_ply", "application/octet-stream", "ply"),
    "glb": ("mesh_glb", "model/gltf-binary", "glb"),
    "manifest": ("scene_manifest", "application/json", "json"),
}


class ModelRequest(BaseModel):
    detail: Detail = Detail.BALANCED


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
    error = job.error
    if error and not is_operator(request):
        error = "Processing failed."
    return JobResult(
        job_id=job.id,
        status=job.status,
        files=file_urls(job),
        metrics=job.metrics,
        error=error,
        created_at=job.created_at,
        original_filename=job.original_filename,
    )


@router.get("/download/{job_id}")
def download(
    job_id: JobId,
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
    return FileResponse(path, media_type=media_type, filename=f"{name}_{job_id[:8]}.{suffix}")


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
def make_model(job_id: JobId, body: ModelRequest, container: ContainerDep) -> dict:
    """Make the GLB of a finished scene, with the chosen number of triangles."""
    return {"files": file_urls(container.jobs.make_model(job_id, body.detail))}
