import json
import logging
import os
import re
import shutil
import time
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from ..models.job import JobMetrics, JobResponse, JobResult, JobStatus
from ..services.inference_service import (
    InferenceService,
    JobCancelledError,
    THREEDGRUT_PYTHON,
    THREEDGRUT_REPO,
    _detect_vcvarsall,
)
from ..services.job_manager import JobManager
from ..services.log_buffer import current_job_id, log_buffer
from ..services.viser_manager import viser_manager
from ..utils.image_processing import validate_image
from ..utils.ply_bounds import compute_scene_bounds

logger = logging.getLogger(__name__)

router = APIRouter()

OUTPUTS_DIR = Path(__file__).parent.parent.parent.parent / "outputs"
job_manager = JobManager(OUTPUTS_DIR)
inference_service = InferenceService()


async def process_job(
    job_id: str,
    image_paths: list[Path],
    training_iterations: int | None = None,
):
    """Background task to process a reconstruction job."""
    job = job_manager.get_job(job_id)
    if not job:
        logger.error("Job %s not found", job_id)
        return

    t_start = time.monotonic()

    def _status_callback(stage: str, message: str) -> None:
        status = JobStatus.POSING if stage == "posing" else JobStatus.TRAINING
        job_manager.update_status(job_id, status, message=message)

    token = current_job_id.set(job_id)
    try:
        logger.info("Processing 3dgrut job %s", job_id)
        job_manager.update_status(
            job_id,
            JobStatus.POSING,
            message="Preparing multi-view reconstruction workspace...",
        )
        result = await inference_service.run_inference(
            image_paths,
            job_manager.get_job_dir(job_id),
            training_iterations=training_iterations,
            status_callback=_status_callback,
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
        job.metrics.device = metrics.get("device", inference_service.device or "cpu")

        job_manager.set_files(job_id, files)
        job_manager.update_status(
            job_id,
            JobStatus.READY,
            message="Gaussian splat ready for viewing and download.",
        )
        logger.info("3DGRUT job %s completed in %.2fs", job_id, job.metrics.processing_time_s)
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


@router.post("/upload", response_model=JobResponse)
async def upload_image(
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(..., alias="files"),
    training_iterations: int = Form(default=30000),
):
    """Upload images for 3D reconstruction with 3DGRUT."""

    uploads = [upload for upload in files if upload.filename]
    if not uploads:
        raise HTTPException(status_code=400, detail="No files provided")

    if len(uploads) < 3:
        raise HTTPException(
            status_code=400,
            detail=(
                "3DGRUT requires at least 3 image(s). "
                f"You uploaded {len(uploads)}."
            ),
        )

    allowed_iterations = {7000, 15000, 30000, 50000}
    if training_iterations not in allowed_iterations:
        raise HTTPException(
            status_code=400,
            detail=(
                "training_iterations must be one of: 7000 (Quick), "
                "15000 (Standard), 30000 (High Quality), 50000 (Ultra)."
            ),
        )

    job = job_manager.create_job(original_filename=uploads[0].filename)
    job.input_filenames = [upload.filename or f"image_{idx}" for idx, upload in enumerate(uploads)]
    job.metrics.input_count = len(uploads)
    job.metrics.iterations = training_iterations
    job.metrics.pipeline_mode = "3dgrut"
    job_dir = job_manager.get_job_dir(job.id)
    uploads_dir = job_dir / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)

    saved_paths: list[Path] = []
    for idx, upload in enumerate(uploads):
        ext = Path(upload.filename or ".png").suffix.lower() or ".png"
        dest = uploads_dir / f"view_{idx:03d}{ext}"
        try:
            with open(dest, "wb") as buf:
                shutil.copyfileobj(upload.file, buf)
            saved_paths.append(dest)
        except Exception as exc:
            job_manager.update_status(job.id, JobStatus.FAILED, error=str(exc))
            raise HTTPException(status_code=500, detail="Failed to save uploaded file")

    for saved_path in saved_paths:
        is_valid, error = validate_image(saved_path)
        if not is_valid:
            job_manager.update_status(job.id, JobStatus.FAILED, error=error, message=error)
            raise HTTPException(status_code=400, detail=error)

    background_tasks.add_task(
        process_job, job.id, saved_paths, training_iterations,
    )

    msg = (
        f"{len(saved_paths)} views uploaded. "
        f"Starting COLMAP + 3DGRUT training "
        f"({training_iterations:,} iterations)."
    )

    return JobResponse(
        job_id=job.id,
        status=job.status,
        message=msg,
    )


@router.get("/status/{job_id}", response_model=JobResponse)
async def get_status(job_id: str):
    """Get the status of a 3DGRUT job."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    messages = {
        JobStatus.UPLOADED: "Views uploaded. Waiting for background worker.",
        JobStatus.POSING: "Estimating camera poses for the uploaded views...",
        JobStatus.TRAINING: "Training 3DGRUT from the calibrated scene...",
        JobStatus.CANCELLED: "Job cancelled.",
        JobStatus.READY: "3DGRUT scene ready.",
        JobStatus.FAILED: f"Processing failed: {job.error or 'Unknown error'}",
    }

    return JobResponse(
        job_id=job.id,
        status=job.status,
        message=job.message or messages[job.status],
    )


@router.post("/cancel/{job_id}", response_model=JobResponse)
async def cancel_job(job_id: str):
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
async def get_result(job_id: str):
    """Get the result of a completed 3DGRUT job."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    files: dict[str, object] = {}
    if job.files.gaussian_ply:
        files["gaussian_ply"] = f"/outputs/{job.files.gaussian_ply}"
    if job.files.scene_manifest:
        files["scene_manifest"] = f"/outputs/{job.files.scene_manifest}"
    if job.files.renders:
        files["renders"] = [f"/outputs/{r}" for r in job.files.renders]
    if job.files.loss_curve:
        files["loss_curve"] = f"/outputs/{job.files.loss_curve}"

    return JobResult(
        job_id=job.id,
        status=job.status,
        files=files,
        metrics=job.metrics,
        error=job.error,
        created_at=job.created_at,
        original_filename=job.original_filename,
    )


@router.get("/jobs")
async def list_jobs():
    """List every job discoverable in the outputs directory + active jobs.

    Jobs whose output folder contains ``artifacts/scene.ply`` are treated as
    completed, even if they were produced before the server restarted (the
    in-memory JobManager does not persist across restarts).
    """
    live_jobs = {job.id: job for job in job_manager.list_jobs()}
    results: list[dict] = []
    seen: set[str] = set()

    if OUTPUTS_DIR.exists():
        for entry in sorted(
            OUTPUTS_DIR.iterdir(),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        ):
            if not entry.is_dir():
                continue
            job_id = entry.name
            seen.add(job_id)
            results.append(_build_job_summary(job_id, entry, live_jobs.get(job_id)))

    # Jobs that live only in memory (uploads in-flight, no output dir yet).
    for job_id, job in live_jobs.items():
        if job_id in seen:
            continue
        results.append(_build_job_summary(job_id, None, job))

    results.sort(key=lambda r: r.get("created_at") or "", reverse=True)
    return {"jobs": results}


@router.delete("/jobs/{job_id}")
async def delete_job(job_id: str):
    """Delete a failed job and its output directory."""
    live_job = job_manager.get_job(job_id)
    job_dir = OUTPUTS_DIR / job_id
    if live_job is None and not job_dir.exists():
        raise HTTPException(status_code=404, detail="Job not found")
    summary = _build_job_summary(job_id, job_dir if job_dir.exists() else None, live_job)

    if summary["status"] != JobStatus.FAILED:
        raise HTTPException(
            status_code=400,
            detail="Only failed jobs can be deleted.",
        )

    if job_dir.exists():
        shutil.rmtree(job_dir, ignore_errors=True)
    job_manager.delete_job(job_id)
    return {"deleted": True, "job_id": job_id}


def _build_job_summary(
    job_id: str, job_dir: Path | None, live_job
) -> dict:
    """Merge on-disk artifacts with in-memory job state into a UI-ready dict."""
    artifacts_dir = job_dir / "artifacts" if job_dir else None
    ply_path = artifacts_dir / "scene.ply" if artifacts_dir else None
    manifest_path = artifacts_dir / "scene_manifest.json" if artifacts_dir else None
    uploads_dir = job_dir / "uploads" if job_dir else None

    has_artifact = ply_path is not None and ply_path.exists()

    if live_job is not None:
        status = live_job.status
        created_at = live_job.created_at.isoformat()
        original_filename = live_job.original_filename
        error = live_job.error
        metrics = live_job.metrics.model_dump() if live_job.metrics else None
        input_count = live_job.metrics.input_count if live_job.metrics else 0
    else:
        # Only on-disk info available.
        status = JobStatus.READY if has_artifact else JobStatus.FAILED
        mtime = job_dir.stat().st_mtime if job_dir else 0
        created_at = datetime.fromtimestamp(mtime).isoformat()
        original_filename = None
        error = None if has_artifact else "No artifacts found (job aborted before export)."
        metrics = None
        input_count = 0
        if uploads_dir and uploads_dir.exists():
            input_count = sum(1 for _ in uploads_dir.iterdir())

    # Pull richer numbers from the exported manifest whenever available.
    manifest_data: dict | None = None
    if manifest_path and manifest_path.exists():
        try:
            manifest_data = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            manifest_data = None

    # Older jobs were exported before we wrote ``sceneBounds`` into the
    # manifest. Compute them on the fly (and persist the upgraded manifest)
    # so those jobs get the same auto-framed viewer as fresh runs.
    if (
        has_artifact
        and manifest_data is not None
        and manifest_path is not None
        and ply_path is not None
    ):
        viewer_block = manifest_data.get("viewer") or {}
        if not isinstance(viewer_block.get("sceneBounds"), dict):
            bounds = compute_scene_bounds(ply_path)
            if bounds is not None:
                viewer_block["sceneBounds"] = bounds
                viewer_block.setdefault("cameraUp", [0.0, 1.0, 0.0])
                manifest_data["viewer"] = viewer_block
                manifest_data["schema_version"] = max(
                    int(manifest_data.get("schema_version", 1)), 2
                )
                try:
                    manifest_path.write_text(
                        json.dumps(manifest_data, indent=2), encoding="utf-8"
                    )
                except OSError as exc:  # noqa: BLE001
                    logger.warning(
                        "Failed to backfill sceneBounds into %s: %s",
                        manifest_path,
                        exc,
                    )

    if manifest_data and not metrics:
        training = manifest_data.get("training", {}) or {}
        metrics = JobMetrics(
            input_count=input_count,
            registered_views=training.get("registeredViews"),
            iterations=training.get("iterations"),
            pipeline_mode=training.get("pipeline", "3dgrut"),
            device=training.get("device", "unknown"),
        ).model_dump()

    files: dict[str, object] = {}
    if has_artifact:
        rel_ply = ply_path.relative_to(OUTPUTS_DIR).as_posix()
        files["gaussian_ply"] = f"/outputs/{rel_ply}"
    if manifest_path and manifest_path.exists():
        rel_manifest = manifest_path.relative_to(OUTPUTS_DIR).as_posix()
        files["scene_manifest"] = f"/outputs/{rel_manifest}"

    renders_dir = artifacts_dir / "renders" if artifacts_dir else None
    if renders_dir and renders_dir.exists():
        render_urls = [
            f"/outputs/{p.relative_to(OUTPUTS_DIR).as_posix()}"
            for p in sorted(renders_dir.glob("*.png"))
        ]
        if render_urls:
            files["renders"] = render_urls

    loss_curve_path = artifacts_dir / "loss_curve.json" if artifacts_dir else None
    if loss_curve_path and loss_curve_path.exists():
        rel_loss = loss_curve_path.relative_to(OUTPUTS_DIR).as_posix()
        files["loss_curve"] = f"/outputs/{rel_loss}"

    # Pick a thumbnail from uploads.
    thumbnail: str | None = None
    if uploads_dir and uploads_dir.exists():
        imgs = sorted(
            p for p in uploads_dir.iterdir()
            if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        )
        if imgs:
            rel = imgs[0].relative_to(OUTPUTS_DIR).as_posix()
            thumbnail = f"/outputs/{rel}"

    ply_bytes = ply_path.stat().st_size if has_artifact else None

    return {
        "job_id": job_id,
        "status": status,
        "created_at": created_at,
        "original_filename": original_filename,
        "input_count": input_count,
        "files": files,
        "metrics": metrics,
        "error": error,
        "thumbnail": thumbnail,
        "ply_bytes": ply_bytes,
        "has_artifact": has_artifact,
    }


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


@router.post("/viser/{job_id}/start")
async def start_viser(job_id: str):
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


@router.post("/viser/stop")
async def stop_viser():
    stopped = viser_manager.stop()
    return {"stopped": stopped}


@router.get("/viser/status")
async def viser_status():
    payload = viser_manager.status()
    return payload or {"status": "idle"}


@router.get("/viser/log")
async def viser_log(lines: int = Query(default=200, ge=1, le=2000)):
    """Tail of the current viser session log file.

    The frontend uses this to surface why the GUI did not come up
    (CUDA/MSVC compile error, missing checkpoint, port conflict, etc.) in
    cases where the iframe just shows ``ERR_CONNECTION_REFUSED``.
    """
    return {"log": viser_manager.tail_log(lines)}


@router.get("/logs")
async def get_logs(
    since: int = Query(default=-1, description="Return log records with id > since"),
    job_id: str | None = Query(default=None),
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
    job_id: str,
    format: str = Query(default="ply", description="File format: ply or manifest"),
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
