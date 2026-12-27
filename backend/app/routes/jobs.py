import asyncio
import json
import logging
import os
import re
import shutil
import time
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request
from fastapi.responses import FileResponse

from ..config import settings
from ..models.job import Job, JobResponse, JobResult, JobStatus
from ..security import JobId, OperatorOnly, is_operator, resolve_inside
from ..services import engines
from ..services.inference_service import (
    InferenceService,
    JobCancelledError,
    THREEDGRUT_PYTHON,
    THREEDGRUT_REPO,
    _detect_vcvarsall,
)
from ..services.job_manager import JobManager, read_manifest
from ..services.log_buffer import current_job_id, log_buffer
from ..services.upload_service import (
    THUMBNAIL_NAME,
    check_images,
    open_form,
    parse_engine,
    parse_iterations,
    store_images,
)
from ..services.viser_manager import viser_manager
from ..utils.image_processing import make_thumbnail
from ..utils.ply_bounds import compute_scene_bounds

logger = logging.getLogger(__name__)

router = APIRouter()
files_router = APIRouter()

OUTPUTS_DIR = settings.outputs_dir
job_manager = JobManager(OUTPUTS_DIR)
inference_service = InferenceService()


async def process_job(
    job_id: str,
    image_paths: list[Path],
    training_iterations: int | None = None,
    camera_method: str = engines.SIFT,
    trainer: str | None = None,
):
    """Background task to process a reconstruction job."""
    job = job_manager.get_job(job_id)
    if not job:
        logger.error("Job %s not found", job_id)
        return

    t_start = time.monotonic()

    def _status_callback(stage: str, message: str) -> None:
        if job.status == JobStatus.CANCELLED:
            return
        status = JobStatus.POSING if stage == "posing" else JobStatus.TRAINING
        job_manager.update_status(job_id, status, message=message)

    token = current_job_id.set(job_id)
    try:
        if job.status == JobStatus.CANCELLED:
            raise JobCancelledError("cancelled before it started")
        logger.info("Processing job %s", job_id)
        job_manager.update_status(
            job_id,
            JobStatus.POSING,
            message="Preparing the workspace...",
        )
        result = await inference_service.run_inference(
            image_paths,
            job_manager.get_job_dir(job_id),
            training_iterations=training_iterations,
            status_callback=_status_callback,
            camera_method=camera_method,
            trainer=trainer,
        )

        files: dict[str, object] = {}
        for key, value in result["files"].items():
            if isinstance(value, list):
                # Each entry is an absolute path on disk; rebase against the
                # OUTPUTS_DIR root so the frontend can serve them via the
                # ``/outputs/<job_id>/...`` static mount.
                files[key] = [
                    Path(p).relative_to(OUTPUTS_DIR).as_posix() for p in value
                ]
            else:
                files[key] = Path(value).relative_to(OUTPUTS_DIR).as_posix()

        metrics = result["metrics"]
        job.metrics.processing_time_s = round(time.monotonic() - t_start, 2)
        job.metrics.registered_views = metrics.get("registered_views")
        job.metrics.iterations = metrics.get("iterations")
        job.metrics.artifact_format = metrics.get("artifact_format", "gaussian_ply")
        job.metrics.pipeline_mode = metrics.get("pipeline_mode", "3dgrut")
        job.metrics.camera_method = metrics.get("camera_method")
        job.metrics.device = metrics.get("device", inference_service.device or "cpu")

        job_manager.set_files(job_id, files)
        job_manager.update_status(
            job_id,
            JobStatus.READY,
            message="Ready for viewing and download.",
        )
        logger.info("Job %s completed in %.2fs", job_id, job.metrics.processing_time_s)
    except JobCancelledError as exc:
        logger.info("Job %s cancelled by user: %s", job_id, exc)
        job_manager.update_status(
            job_id,
            JobStatus.CANCELLED,
            message="Training job cancelled by user.",
        )
    except Exception as exc:
        logger.error("Job %s failed: %s", job_id, exc)
        partial_dir = job_manager.get_job_dir(job_id)
        job_manager.update_status(
            job_id,
            JobStatus.FAILED,
            error=str(exc),
            message=f"Processing failed: {exc}\nPartial outputs: {partial_dir}",
        )
    finally:
        inference_service.clear_cancel_request(job_id)
        current_job_id.reset(token)


_UPLOAD_SCHEMA = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["files"],
                    "properties": {
                        "files": {
                            "type": "array",
                            "items": {"type": "string", "format": "binary"},
                        },
                        "training_iterations": {
                            "type": "integer",
                            "enum": [7000, 15000, 30000, 50000],
                            "default": 30000,
                        },
                        "camera_method": {
                            "type": "string",
                            "enum": list(engines.CAMERA_METHODS),
                        },
                        "trainer": {
                            "type": "string",
                            "enum": [*engines.TRAINERS, *engines.OBJECT_ENGINES],
                        },
                    },
                }
            }
        },
    }
}


def _require_free_slot() -> None:
    if job_manager.active_count() >= settings.max_active_jobs:
        raise HTTPException(
            status_code=429,
            detail="Too many jobs are running. Wait for one to finish or cancel it.",
        )


@router.post(
    "/upload",
    response_model=JobResponse,
    dependencies=[OperatorOnly],
    openapi_extra=_UPLOAD_SCHEMA,
)
async def upload_image(request: Request, background_tasks: BackgroundTasks):
    """Upload images for 3D reconstruction with 3DGRUT.

    The form is read here rather than declared as parameters: FastAPI would
    otherwise receive the whole body before it checks access and size.
    """
    if not inference_service.is_initialized:
        raise HTTPException(
            status_code=503,
            detail=inference_service.runtime_error or "The server is still starting.",
        )
    _require_free_slot()

    async with open_form(request) as form:
        training_iterations = parse_iterations(form)
        # One photo makes an object; several overlapping photos make a scene.
        one_photo = form.get("trainer") in engines.OBJECT_ENGINES
        if one_photo:
            trainer = parse_engine(form, "trainer", inference_service.object_engines)
            camera_method = engines.SIFT
            images = await asyncio.to_thread(check_images, form, 1, 1)
        else:
            trainer = parse_engine(form, "trainer", inference_service.trainers)
            camera_method = parse_engine(
                form, "camera_method", inference_service.camera_methods
            )
            images = await asyncio.to_thread(check_images, form)
        filenames = [image.upload.filename or "" for image in images]

        # Checked again: other uploads may have started while this one arrived.
        _require_free_slot()
        job = job_manager.create_job(original_filename=filenames[0])
        job.input_filenames = filenames
        job.metrics.input_count = len(images)
        job.metrics.iterations = None if one_photo else training_iterations
        job.metrics.pipeline_mode = trainer
        job.metrics.camera_method = None if one_photo else camera_method
        job_manager.save(job)

        try:
            saved_paths = await asyncio.to_thread(
                store_images, images, job_manager.get_job_dir(job.id)
            )
        except Exception as exc:
            logger.exception("Could not save the upload of job %s", job.id)
            job_manager.update_status(job.id, JobStatus.FAILED, error=str(exc))
            raise HTTPException(
                status_code=500, detail="Failed to save uploaded files"
            ) from exc

    background_tasks.add_task(
        process_job, job.id, saved_paths, training_iterations, camera_method, trainer
    )

    return JobResponse(
        job_id=job.id,
        status=job.status,
        message=(
            f"Photo uploaded. Starting {engines.NAMES[trainer]}."
            if one_photo
            else f"{len(saved_paths)} views uploaded. "
            f"Starting COLMAP and {engines.NAMES[trainer]} "
            f"({training_iterations:,} iterations)."
        ),
    )


@router.get("/status/{job_id}", response_model=JobResponse)
async def get_status(job_id: JobId, request: Request):
    """Get the status of a 3DGRUT job."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if job.status == JobStatus.FAILED and not is_operator(request):
        # The full error can contain server paths and command lines.
        return JobResponse(
            job_id=job.id,
            status=job.status,
            message="Processing failed.",
            pipeline=job.metrics.pipeline_mode,
        )

    messages = {
        JobStatus.UPLOADED: "Views uploaded. Waiting for background worker.",
        JobStatus.POSING: "Estimating camera poses for the uploaded views...",
        JobStatus.TRAINING: "Training the scene...",
        JobStatus.CANCELLED: "Job cancelled.",
        JobStatus.READY: "Scene ready.",
        JobStatus.FAILED: f"Processing failed: {job.error or 'Unknown error'}",
    }

    return JobResponse(
        job_id=job.id,
        status=job.status,
        message=job.message or messages[job.status],
        pipeline=job.metrics.pipeline_mode,
    )


@router.post(
    "/cancel/{job_id}", response_model=JobResponse, dependencies=[OperatorOnly]
)
async def cancel_job(job_id: JobId):
    """Request cancellation of an in-progress 3DGRUT job."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if job.status in {JobStatus.READY, JobStatus.FAILED, JobStatus.CANCELLED}:
        return JobResponse(
            job_id=job.id,
            status=job.status,
            message=job.message or f"Job already {job.status}.",
        )

    inference_service.request_cancel(job_id)
    job_manager.update_status(
        job_id,
        JobStatus.CANCELLED,
        message="Cancellation requested. Stopping active pipeline process...",
    )
    return JobResponse(
        job_id=job.id,
        status=JobStatus.CANCELLED,
        message="Cancellation requested. Stopping active pipeline process...",
    )


@router.get("/result/{job_id}", response_model=JobResult)
async def get_result(job_id: JobId, request: Request):
    """Get the result of a completed 3DGRUT job."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    error = job.error
    if error and not is_operator(request):
        error = "Processing failed."

    return JobResult(
        job_id=job.id,
        status=job.status,
        files=_file_urls(job),
        metrics=job.metrics,
        error=error,
        created_at=job.created_at,
        original_filename=job.original_filename,
    )


@router.get("/jobs", dependencies=[OperatorOnly])
def list_jobs():
    """List running jobs and every job found in the outputs directory."""
    results = []
    for job_id in job_manager.list_job_ids():
        job = job_manager.get_job(job_id)
        if job is not None:
            results.append(_build_job_summary(job))
    results.sort(key=lambda summary: summary["created_at"], reverse=True)
    return {"jobs": results}


@router.delete("/jobs/{job_id}", dependencies=[OperatorOnly])
def delete_job(job_id: JobId):
    """Delete a failed job and its output directory."""
    job = job_manager.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status != JobStatus.FAILED:
        raise HTTPException(
            status_code=400,
            detail="Only failed jobs can be deleted.",
        )

    job_dir = resolve_inside(OUTPUTS_DIR, job_id)
    if job_dir is None:
        raise HTTPException(status_code=404, detail="Job not found")
    if job_dir.exists():
        shutil.rmtree(job_dir, ignore_errors=True)
    job_manager.delete_job(job_id)
    return {"deleted": True, "job_id": job_id}


def _file_urls(job: Job) -> dict[str, object]:
    """Public URLs of the artifacts a job has."""
    files: dict[str, object] = {}
    for key in ("gaussian_ply", "mesh_glb", "scene_manifest", "loss_curve"):
        relative = getattr(job.files, key)
        if relative:
            files[key] = f"/outputs/{relative}"
    if job.files.renders:
        files["renders"] = [f"/outputs/{relative}" for relative in job.files.renders]
    return files


def _backfill_scene_bounds(job_dir: Path) -> None:
    """Add ``sceneBounds`` to manifests exported before it existed.

    Without it the viewer cannot frame the scene by itself.
    """
    manifest = read_manifest(job_dir)
    if manifest is None:
        return
    viewer = manifest.get("viewer") or {}
    if isinstance(viewer.get("sceneBounds"), dict):
        return
    bounds = compute_scene_bounds(job_dir / "artifacts" / "scene.ply")
    if bounds is None:
        return
    viewer["sceneBounds"] = bounds
    viewer.setdefault("cameraUp", [0.0, 1.0, 0.0])
    manifest["viewer"] = viewer
    manifest["schema_version"] = max(int(manifest.get("schema_version", 1)), 2)
    path = job_dir / "artifacts" / "scene_manifest.json"
    try:
        path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    except OSError as exc:
        logger.warning("Failed to backfill sceneBounds into %s: %s", path, exc)


def _thumbnail_url(job_dir: Path) -> str | None:
    thumbnail = job_dir / THUMBNAIL_NAME
    if not thumbnail.exists():
        # Jobs from before thumbnails existed: make one from the first photo.
        uploads = sorted((job_dir / "uploads").glob("view_*"))
        if not uploads or not make_thumbnail(uploads[0], thumbnail):
            return None
    return f"/outputs/{job_dir.name}/{THUMBNAIL_NAME}"


def _build_job_summary(job: Job) -> dict:
    """Describe a job for the job list."""
    job_dir = job_manager.get_job_dir(job.id)
    ply_path = job_dir / "artifacts" / "scene.ply"
    result_path = next(
        (p for p in (ply_path, job_dir / "artifacts" / "model.glb") if p.exists()), None
    )
    if result_path == ply_path:
        _backfill_scene_bounds(job_dir)

    return {
        "job_id": job.id,
        "status": job.status,
        "created_at": job.created_at.isoformat(),
        "original_filename": job.original_filename,
        "input_count": job.metrics.input_count,
        "files": _file_urls(job),
        "metrics": job.metrics.model_dump(),
        "error": job.error,
        "thumbnail": _thumbnail_url(job_dir),
        "ply_bytes": result_path.stat().st_size if result_path else None,
        "has_artifact": result_path is not None,
    }


# The only files the viewer needs. Photos, checkpoints and logs stay private.
_PUBLIC_FILE_RE = re.compile(
    r"thumbnail\.webp"
    r"|artifacts/(scene\.ply|model\.glb|scene_manifest\.json|loss_curve\.json)"
    r"|artifacts/renders/[A-Za-z0-9_-]+\.png"
)


@files_router.api_route("/outputs/{job_id}/{file_path:path}", methods=["GET", "HEAD"])
def get_output_file(job_id: JobId, file_path: str, request: Request):
    """Serve a job file: viewer files to anyone with the id, the rest to the operator."""
    if not _PUBLIC_FILE_RE.fullmatch(file_path) and not is_operator(request):
        raise HTTPException(status_code=404, detail="File not found")
    target = resolve_inside(OUTPUTS_DIR / job_id, file_path)
    if target is None or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(target, headers={"X-Content-Type-Options": "nosniff"})


def _locate_job_checkpoint(job_id: str) -> tuple[Path, Path]:
    """Return (dataset_dir, ckpt_path) for a completed job or raise 404."""
    job_dir = OUTPUTS_DIR / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Job not found")

    dataset_dir = job_dir / "workspace" / "dataset"
    if not dataset_dir.exists():
        raise HTTPException(
            status_code=400,
            detail="Job has no COLMAP dataset on disk; cannot launch viser.",
        )

    model_dir = job_dir / "workspace" / "model"
    ckpt_candidates = (
        list(model_dir.rglob("ckpt_last.pt")) if model_dir.exists() else []
    )
    if not ckpt_candidates:
        ckpt_candidates = (
            list(model_dir.rglob("ckpt_*.pt")) if model_dir.exists() else []
        )
    if not ckpt_candidates:
        raise HTTPException(
            status_code=400,
            detail="No training checkpoint (ckpt_last.pt) found for this job.",
        )
    ckpt_candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return dataset_dir, ckpt_candidates[0]


def _infer_checkpoint_iterations(job_id: str, ckpt_path: Path) -> int:
    """Infer the checkpoint step to keep viser in visualize-only mode."""
    # Prefer in-memory job metrics when available.
    live_job = job_manager.get_job(job_id)
    if live_job and live_job.metrics and live_job.metrics.iterations:
        return int(live_job.metrics.iterations)

    # Try explicit checkpoint filename first: ckpt_15000.pt
    m = re.search(r"ckpt_(\d+)\.pt$", ckpt_path.name)
    if m:
        return int(m.group(1))

    # Then try parent folder convention: ours_15000
    for part in ckpt_path.parts[::-1]:
        m = re.search(r"_(\d+)$", part)
        if m:
            return int(m.group(1))

    return int(inference_service.TRAIN_ITERATIONS)


@router.post("/viser/{job_id}/start", dependencies=[OperatorOnly])
def start_viser(job_id: JobId):
    """Launch an NVIDIA viser GUI for this job's trained checkpoint.

    Only one viser session can run at a time (upstream hard-codes port 8080).
    Starting a new one stops any existing session.
    """
    dataset_dir, ckpt_path = _locate_job_checkpoint(job_id)
    model_dir = OUTPUTS_DIR / job_id / "workspace" / "model_viser"

    env = inference_service._build_training_env()
    vcvarsall = _detect_vcvarsall()

    # Match ``n_iterations`` to the checkpoint's global step so the training
    # loop is a no-op and we're effectively in "visualize only" mode.
    iters = _infer_checkpoint_iterations(job_id, ckpt_path)
    logger.info(
        "Launching viser for job %s with checkpoint %s at n_iterations=%d",
        job_id,
        ckpt_path,
        iters,
    )

    hydra_overrides = [
        f"path={dataset_dir}",
        f"out_dir={model_dir}",
        "experiment_name=viewer",
        f"n_iterations={iters}",
        f"scheduler.positions.max_steps={iters}",
        f"resume={ckpt_path}",
        "with_viser_gui=True",
        "test_last=false",
        "validate_first=false",
        "export_ply.enabled=false",
        "export_usd.enabled=false",
        "num_workers=0",
        "compute_extra_metrics=false",
    ]

    if os.name == "nt" and vcvarsall:
        quoted = " ".join(
            f'"{o}"' if " " in o or "\\" in o else o for o in hydra_overrides
        )
        shell_cmd = (
            f'call "{vcvarsall}" x64 >NUL && '
            f'"{THREEDGRUT_PYTHON}" train.py '
            f'--config-name apps/colmap_3dgut_mcmc.yaml {quoted}'
        )
        payload = viser_manager.start(
            job_id=job_id,
            command=shell_cmd,
            cwd=THREEDGRUT_REPO,
            env=env,
            shell=True,
        )
    else:
        command = [
            str(THREEDGRUT_PYTHON),
            "train.py",
            "--config-name",
            "apps/colmap_3dgut_mcmc.yaml",
            *hydra_overrides,
        ]
        payload = viser_manager.start(
            job_id=job_id,
            command=command,
            cwd=THREEDGRUT_REPO,
            env=env,
            shell=False,
        )

    return payload


@router.post("/viser/stop", dependencies=[OperatorOnly])
async def stop_viser():
    stopped = viser_manager.stop()
    return {"stopped": stopped}


@router.get("/viser/status", dependencies=[OperatorOnly])
async def viser_status():
    payload = viser_manager.status()
    return payload or {"status": "idle"}


@router.get("/viser/log", dependencies=[OperatorOnly])
async def viser_log(lines: int = Query(default=200, ge=1, le=2000)):
    """Tail of the current viser session log file.

    The frontend uses this to surface why the GUI did not come up
    (CUDA/MSVC compile error, missing checkpoint, port conflict, etc.) in
    cases where the iframe just shows ``ERR_CONNECTION_REFUSED``.
    """
    return {"log": viser_manager.tail_log(lines)}


@router.get("/logs", dependencies=[OperatorOnly])
async def get_logs(
    since: int = Query(default=-1, description="Return log records with id > since"),
    job_id: str | None = Query(default=None, max_length=128),
    limit: int = Query(default=500, ge=1, le=2000),
):
    """Tail recent backend log records.

    Clients poll this endpoint and pass back the last ``id`` they saw in
    ``since`` to fetch only new records. If ``job_id`` is provided, only logs
    emitted while processing that job are returned.
    """
    records = log_buffer.since(since, job_id=job_id)
    if len(records) > limit:
        records = records[-limit:]
    return {
        "cursor": log_buffer.next_id,
        "records": records,
    }


@router.get("/download/{job_id}")
async def download_file(
    job_id: JobId,
    format: str = Query(default="ply", description="File format: ply, glb or manifest"),
):
    """Download the trained 3DGRUT scene artifact."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status != JobStatus.READY:
        raise HTTPException(status_code=400, detail="Job not completed")

    format = format.lower()
    file_path: Path | None = None
    media_type = "application/octet-stream"
    suffix = format

    if format == "ply":
        if job.files.gaussian_ply:
            file_path = OUTPUTS_DIR / job.files.gaussian_ply
        media_type = "application/octet-stream"
    elif format == "glb":
        if job.files.mesh_glb:
            file_path = OUTPUTS_DIR / job.files.mesh_glb
        media_type = "model/gltf-binary"
    elif format == "manifest":
        if job.files.scene_manifest:
            file_path = OUTPUTS_DIR / job.files.scene_manifest
        media_type = "application/json"
        suffix = "json"
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported format: {format}")

    if not file_path or not file_path.exists():
        raise HTTPException(status_code=404, detail=f"File not found for format: {format}")

    filename = f"{job.original_filename or 'scene'}_{job_id[:8]}.{suffix}"
    return FileResponse(path=file_path, media_type=media_type, filename=filename)
