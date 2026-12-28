"""What can be done with jobs: submit, cancel, list, delete, export."""

from __future__ import annotations

import asyncio
import logging
import shutil
import threading
import time
from pathlib import Path

from ..core.config import Settings
from ..core.logs import current_job_id
from ..core.security import resolve_inside
from ..domain.engine import CameraMethod, Detail, Engine, JobOptions, PhotoAngle
from ..domain.errors import (
    JobCancelledError,
    JobConflictError,
    JobNotFoundError,
    NotReadyError,
    ServerBusyError,
)
from ..domain.job import ACTIVE_STATUSES, Job, JobStatus
from ..pipeline import artifacts
from ..pipeline.builder import Builder, make_model
from ..pipeline.photos import make_thumbnail
from ..pipeline.toolbox import Toolbox
from ..storage.job_repository import JobRepository
from .uploads import THUMBNAIL_NAME, CheckedImage, store_images

logger = logging.getLogger(__name__)


class JobService:
    def __init__(
        self,
        settings: Settings,
        repository: JobRepository,
        toolbox: Toolbox,
        builder: Builder,
    ) -> None:
        self._settings = settings
        self._repository = repository
        self._tools = toolbox
        self._builder = builder
        # One graphics card: jobs wait here for their turn.
        self._turns = asyncio.Semaphore(settings.max_running_jobs)
        self._tasks: set[asyncio.Task] = set()
        self._mesh_lock = threading.Lock()

    # ------------------------------------------------------------------
    # Submitting
    # ------------------------------------------------------------------

    def require_ready(self) -> None:
        if not self._tools.ready:
            raise NotReadyError(self._tools.problem or "The server is still starting.")

    def require_free_slot(self) -> None:
        if self._repository.active_count() >= self._settings.max_active_jobs:
            raise ServerBusyError(
                "Too many jobs are running. Wait for one to finish or cancel it."
            )

    def resolve_options(
        self, *, engine: str, camera_method: str, iterations: int, cutout: bool, detail: Detail,
        photo_angle: PhotoAngle = PhotoAngle.LEVEL,
    ) -> JobOptions:
        """Fill in the best available engines; refuse those that cannot run."""
        models = [e.id for e in self._tools.photo_models]
        if engine in models:
            self._require(engine, self._tools.photo_models, "trainer")
            return JobOptions(
                engine=engine, detail=detail, photo_angle=photo_angle, one_photo=True
            )
        engine = engine or self._first(self._tools.trainers)
        self._require(engine, self._tools.trainers, "trainer")
        camera_method = camera_method or CameraMethod.SIFT.value
        self._require(camera_method, self._tools.camera_methods, "camera_method")
        if cutout and self._tools.segmenter is None:
            raise ValueError("cutout needs rembg on the server. See docs/setup.md.")
        return JobOptions(
            engine=engine,
            camera_method=camera_method,
            iterations=iterations,
            cutout=cutout,
            detail=detail,
        )

    @staticmethod
    def _first(engines: list[Engine]) -> str:
        return next((e.id for e in engines if e.available), "")

    @staticmethod
    def _require(engine: str, choices: list[Engine], field: str) -> None:
        available = [e.id for e in choices if e.available]
        if engine not in available:
            raise ValueError(
                f"{field} must be one of: {', '.join(available) or 'none available'}."
            )

    async def submit(self, images: list[CheckedImage], options: JobOptions) -> Job:
        """Store checked photos as a new job. Call ``start`` to process it."""
        self.require_free_slot()  # others may have started during the upload
        names = [image.upload.filename or "" for image in images]
        job = self._repository.create_job(names[0], filenames=names, options=options)
        try:
            await asyncio.to_thread(store_images, images, self._repository.get_job_dir(job.id))
        except OSError:
            logger.exception("Could not save the photos of job %s", job.id)
            self._repository.update_status(
                job.id, JobStatus.FAILED, error="The photos could not be saved."
            )
            raise
        return job

    # ------------------------------------------------------------------
    # Running
    # ------------------------------------------------------------------

    def start(self, job_id: str) -> None:
        """Process a job in the background.

        Not as a background task of the request: the server waits for those
        when it stops, so it would hang until the training is done.
        """
        task = asyncio.create_task(self.run(job_id))
        self._tasks.add(task)  # or it could be garbage collected
        task.add_done_callback(self._tasks.discard)

    async def stop(self) -> None:
        """Stop all jobs and their programs, because the server stops."""
        await asyncio.to_thread(self._tools.runner.close)
        if self._tasks:
            await asyncio.wait(set(self._tasks), timeout=5)

    async def run(self, job_id: str) -> None:
        """Process a submitted job from start to end. Never raises."""
        token = current_job_id.set(job_id)
        try:
            async with self._turns:
                await self._run(job_id)
        except JobCancelledError:
            logger.info("Job %s was cancelled", job_id)
            self._repository.update_status(
                job_id, JobStatus.CANCELLED, message="The job was cancelled."
            )
        except Exception as exc:  # noqa: BLE001 - reported to the user
            logger.error("Job %s failed: %s", job_id, exc)
            self._repository.update_status(
                job_id,
                JobStatus.FAILED,
                error=str(exc),
                message=f"{exc}\nFiles so far: {self._repository.get_job_dir(job_id)}",
            )
        finally:
            self._tools.runner.forget(job_id)
            current_job_id.reset(token)

    async def _run(self, job_id: str) -> None:
        job = self._repository.get_job(job_id)
        if job is None or job.options is None:
            logger.error("Job %s has nothing to run", job_id)
            return
        if job.status == JobStatus.CANCELLED:
            raise JobCancelledError

        def report(stage: str, message: str) -> None:
            if job.status != JobStatus.CANCELLED:
                self._repository.update_status(job_id, JobStatus(stage), message=message)

        started = time.monotonic()
        logger.info("Processing job %s", job_id)
        report(JobStatus.POSING.value, "Preparing the photos...")
        folder = self._repository.get_job_dir(job_id)
        photos = sorted((folder / "uploads").glob("view_*"))
        result = await self._builder.build(photos, folder, job.options, report)

        job.metrics.processing_time_s = round(time.monotonic() - started, 2)
        job.metrics.device = result.device
        job.metrics.artifact_format = result.artifact_format
        job.metrics.registered_views = result.registered_views
        job.metrics.camera_method = result.camera_method
        self._repository.refresh_files(job_id)
        self._repository.update_status(
            job_id, JobStatus.READY, message="Ready for viewing and download."
        )
        logger.info("Job %s finished in %.0f s", job_id, job.metrics.processing_time_s)

    def cancel(self, job_id: str) -> Job:
        job = self.get(job_id)
        if job.status in ACTIVE_STATUSES:
            self._repository.update_status(
                job_id, JobStatus.CANCELLED, message="Stopping the job..."
            )
            self._tools.runner.cancel(job_id)
        return job

    # ------------------------------------------------------------------
    # Finished jobs
    # ------------------------------------------------------------------

    def get(self, job_id: str) -> Job:
        job = self._repository.get_job(job_id)
        if job is None:
            raise JobNotFoundError("Job not found")
        return job

    def delete(self, job_id: str) -> None:
        if self.get(job_id).status != JobStatus.FAILED:
            raise JobConflictError("Only failed jobs can be deleted.")
        folder = resolve_inside(self._settings.outputs_dir, job_id)
        if folder is None:
            raise JobNotFoundError("Job not found")
        shutil.rmtree(folder, ignore_errors=True)
        self._repository.delete_job(job_id)

    def make_model(self, job_id: str, detail: Detail) -> Job:
        """Make the GLB of a finished scene again, for example with fewer triangles."""
        job = self.get(job_id)
        if job.status != JobStatus.READY or not job.files.gaussian_ply:
            raise JobConflictError("Only finished scenes can be turned into a GLB model.")
        if not self._mesh_lock.acquire(blocking=False):
            raise ServerBusyError("Another GLB model is being made. Try again in a minute.")
        try:
            make_model(self._repository.get_job_dir(job_id), detail)
        finally:
            self._mesh_lock.release()
        self._repository.refresh_files(job_id)
        return self.get(job_id)

    def list_summaries(self) -> list[dict]:
        found = [self._repository.get_job(i) for i in self._repository.list_job_ids()]
        summaries = [self._summary(job) for job in found if job is not None]
        return sorted(summaries, key=lambda s: s["created_at"], reverse=True)

    def _summary(self, job: Job) -> dict:
        folder = self._repository.get_job_dir(job.id)
        scene, model = (folder / "artifacts" / n for n in (artifacts.SCENE, artifacts.MODEL))
        if scene.exists():
            artifacts.backfill_scene_bounds(folder)
        result = next((path for path in (scene, model) if path.exists()), None)
        return {
            "job_id": job.id,
            "status": job.status,
            "created_at": job.created_at.isoformat(),
            "original_filename": job.original_filename,
            "input_count": job.metrics.input_count,
            "files": file_urls(job),
            "metrics": job.metrics.model_dump(),
            "error": job.error,
            "thumbnail": self._thumbnail_url(folder),
            "ply_bytes": result.stat().st_size if result else None,
            "has_artifact": result is not None,
        }

    @staticmethod
    def _thumbnail_url(folder: Path) -> str | None:
        thumbnail = folder / THUMBNAIL_NAME
        if not thumbnail.exists():
            # Jobs from before thumbnails existed: use the first photo.
            photos = sorted((folder / "uploads").glob("view_*"))
            if not photos or not make_thumbnail(photos[0], thumbnail):
                return None
        return f"/outputs/{folder.name}/{THUMBNAIL_NAME}"


def file_urls(job: Job) -> dict[str, object]:
    """Public URLs of the files a job has."""
    urls: dict[str, object] = {
        key: f"/outputs/{relative}"
        for key in ("gaussian_ply", "mesh_glb", "scene_manifest", "loss_curve")
        if (relative := getattr(job.files, key))
    }
    if job.files.renders:
        urls["renders"] = [f"/outputs/{relative}" for relative in job.files.renders]
    return urls
