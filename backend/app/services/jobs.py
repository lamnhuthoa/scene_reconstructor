"""What can be done with jobs: submit, cancel, list, delete, export."""

from __future__ import annotations

import asyncio
import logging
import shutil
import threading
import time
from pathlib import Path
from typing import Any, Callable, Optional

from ..core.config import Settings
from ..core.logs import current_job_id
from ..core.security import resolve_inside
from ..domain.device import AUTO
from ..domain.engine import (
    ITERATIONS,
    CameraMethod,
    Detail,
    Engine,
    JobOptions,
    PhotoAngle,
    refusal,
)
from ..domain.engine_option import EngineOption, keep_valid, resolve
from ..domain.errors import (
    BadOptionsError,
    JobCancelledError,
    JobConflictError,
    JobNotFoundError,
    NotReadyError,
    PhotosGoneError,
    PipelineError,
    ServerBusyError,
    StorageError,
)
from ..domain.job import ACTIVE_STATUSES, Job, JobStatus
from ..domain.ports import Report
from ..pipeline import artifacts
from ..pipeline.builder import Builder, export_model
from ..pipeline.hold_out import FEWEST
from ..pipeline.photos import make_thumbnail
from ..pipeline.reuse import read_camera_method, reuse_cameras
from ..pipeline.toolbox import Toolbox
from ..storage.job_repository import JobRepository
from .uploads import THUMBNAIL_NAME, CheckedImage, reuse_images, store_images
from .viser import ViserManager

logger = logging.getLogger(__name__)


class JobService:
    def __init__(
        self,
        settings: Settings,
        repository: JobRepository,
        toolbox: Toolbox,
        builder: Builder,
        viser: ViserManager,
    ) -> None:
        self._settings = settings
        self._repository = repository
        self._toolbox = toolbox
        self._builder = builder
        self._viser = viser
        # One graphics card: jobs wait here for their turn.
        self._turns = asyncio.Semaphore(settings.max_running_jobs)
        self._tasks: set[asyncio.Task] = set()
        # Jobs that have their turn. A cancelled one stays here until its programs ended.
        self._running: set[str] = set()
        self._mesh_lock = threading.Lock()
        # The scene whose GLB is being made.
        self._modelling: Optional[str] = None
        # Rebuilds for which nobody chose how to find the cameras.
        self._any_method: set[str] = set()

    # ------------------------------------------------------------------
    # Submitting
    # ------------------------------------------------------------------

    def require_ready(self) -> None:
        tools = self._toolbox.current
        if not tools.ready:
            raise NotReadyError(tools.problem)

    def require_free_slot(self) -> None:
        if self._repository.active_count() >= self._settings.max_active_jobs:
            raise ServerBusyError(
                "Too many jobs are running. Wait for one to finish or cancel it."
            )

    def resolve_options(
        self,
        *,
        engine: str = "",
        camera_method: str = "",
        iterations: int = 30000,
        cutout: bool = False,
        measure: bool = False,
        detail: str = Detail.BALANCED.value,
        photo_angle: str = PhotoAngle.LEVEL.value,
        device: str = AUTO,
        engine_options: Optional[dict[str, Any]] = None,
    ) -> JobOptions:
        """Fill in the best available engines; refuse what cannot run.

        Every job goes through here, however it was started.
        """
        if iterations not in ITERATIONS:
            raise BadOptionsError(
                "The number of training steps must be 7000 (Quick), 15000 (Standard), "
                "30000 (High Quality) or 50000 (Ultra)."
            )
        if detail not in {d.value for d in Detail}:
            raise BadOptionsError("detail must be one of: light, balanced, detailed.")
        if photo_angle not in {a.value for a in PhotoAngle}:
            raise BadOptionsError("photo_angle must be one of: level, above, high.")
        tools = self._toolbox.current
        engine = engine or next((e.id for e in tools.trainers if e.available), "")
        if not engine:
            raise BadOptionsError("No engine for many photos is ready on this server.")
        self._require(engine, tools.engines)
        try:
            tools.chosen_device(engine, device)
        except PipelineError as exc:
            raise BadOptionsError(str(exc)) from exc
        try:
            own = resolve(self._options_of(engine), engine_options or {})
        except ValueError as exc:
            raise BadOptionsError(f"{tools.engine_name(engine)}: {exc}") from exc
        if engine in {e.id for e in tools.photo_models}:
            return JobOptions(
                engine=engine, detail=Detail(detail), photo_angle=PhotoAngle(photo_angle),
                device=device, engine_options=own, one_photo=True,
            )
        camera_method = camera_method or CameraMethod.SIFT.value
        self._require(camera_method, tools.camera_methods, "camera method")
        if cutout and tools.segmenter is None:
            raise BadOptionsError("cutout needs rembg on the server. See docs/setup.md.")
        return JobOptions(
            engine=engine,
            camera_method=camera_method,
            iterations=iterations,
            cutout=cutout,
            measure=measure,
            detail=Detail(detail),
            device=device,
            engine_options=own,
        )

    def _options_of(self, engine: str) -> tuple[EngineOption, ...]:
        return next((e.options for e in self._toolbox.current.engines if e.id == engine), ())

    @staticmethod
    def _require(engine: str, choices: list[Engine], kind: str = "engine") -> None:
        if problem := refusal(engine, choices, kind):
            raise BadOptionsError(problem)

    def photo_limits(self, options: JobOptions) -> tuple[int, Optional[int]]:
        """The fewest and most photos the chosen engine takes."""
        if options.one_photo:
            return 1, 1
        return max(self._settings.min_images, FEWEST if options.measure else 0), None

    async def submit(self, images: list[CheckedImage], options: JobOptions) -> Job:
        """Store checked photos as a new job. Call ``start`` to process it."""
        names = [image.upload.filename or "" for image in images]
        return await self._create(
            lambda folder: store_images(images, folder), options, names[0], names
        )

    async def rebuild(self, job_id: str, changes: dict[str, Any]) -> Job:
        """Make a new job from the photos of an old one. Call ``start`` to process it.

        ``changes`` are arguments of ``resolve_options``. What they leave out
        is taken from the old job.
        """
        old = self.get(job_id)
        folder = resolve_inside(self._settings.outputs_dir, job_id)
        if folder is None:
            raise JobNotFoundError("Job not found")
        self.require_ready()
        self.require_free_slot()
        photos = sorted((folder / "uploads").glob("view_*"))
        if not photos:
            raise PhotosGoneError(
                "The photos of this build are no longer on the server. Upload them again."
            )
        if len(photos) < len(old.input_filenames):
            raise PhotosGoneError(
                f"Only {len(photos)} of the {len(old.input_filenames)} photos of this build are "
                "still on the server. Upload them again."
            )
        wanted = {**self._chosen(old), **changes}
        if "device" not in changes and not self._can_use(wanted):
            wanted["device"] = AUTO  # the card is gone, or the new engine cannot use it
        # The settings of one engine mean nothing to another one.
        same = old.options is not None and wanted.get("engine") == old.options.engine
        before = keep_valid(self._options_of(old.options.engine), old.options.engine_options) if same else {}
        wanted["engine_options"] = {**before, **(changes.get("engine_options") or {})}
        options = self.resolve_options(**wanted)
        self._require_photo_count(options, len(photos))
        names, source_id = old.input_filenames, old.source_id
        if len(names) != len(photos):
            if names:  # added by hand, so the cameras found earlier do not cover them
                source_id = None
            names = [photo.name for photo in photos]
        job = await self._create(
            lambda target: reuse_images(photos, target),
            options,
            old.original_filename,
            names,
            source_id=source_id,
        )
        if "camera_method" not in changes:
            self._any_method.add(job.id)
        return job

    def _chosen(self, job: Job) -> dict[str, Any]:
        """The options of an old job, as arguments of ``resolve_options``."""
        if job.options is None:
            return {}
        chosen = job.options.model_dump(mode="json", exclude={"one_photo"})
        # The method that worked, which differs from the chosen one when that failed.
        method = self._cameras_of(job) or job.options.camera_method
        known = {m.value for m in CameraMethod}  # old jobs can name one that was removed
        return {**chosen, "camera_method": method if method in known else ""}

    def _can_use(self, wanted: dict[str, Any]) -> bool:
        choices = self._toolbox.current.engines
        engine = next((e for e in choices if e.id == wanted.get("engine")), None)
        return engine is not None and wanted.get("device") in engine.devices

    def _require_photo_count(self, options: JobOptions, count: int) -> None:
        name = self._toolbox.current.engine_name(options.engine)
        has = f"This build has {count} {'photo' if count == 1 else 'photos'}."
        minimum, maximum = self.photo_limits(options)
        if maximum and count > maximum:
            raise BadOptionsError(f"{name} builds from one photo. {has}")
        if count < minimum:
            who = "Measuring" if options.measure and count >= self._settings.min_images else name
            raise BadOptionsError(f"{who} needs at least {minimum} photos. {has}")

    async def _create(
        self,
        store: Callable[[Path], object],
        options: JobOptions,
        name: Optional[str],
        filenames: list[str],
        source_id: Optional[str] = None,
    ) -> Job:
        self.require_free_slot()  # others may have started during the upload
        job = self._repository.create_job(
            name, filenames=filenames, options=options, source_id=source_id
        )
        try:
            await asyncio.to_thread(store, self._repository.get_job_dir(job.id))
        except OSError as exc:
            logger.exception("Could not save the photos of job %s", job.id)
            problem = "The photos could not be saved."
            self._repository.update_status(job.id, JobStatus.FAILED, error=problem)
            raise StorageError(problem) from exc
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
        await asyncio.to_thread(self._toolbox.runner.close)
        if self._tasks:
            await asyncio.wait(set(self._tasks), timeout=5)

    async def run(self, job_id: str) -> None:
        """Process a submitted job from start to end. Never raises."""
        token = current_job_id.set(job_id)
        try:
            async with self._turns:
                self._running.add(job_id)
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
            self._running.discard(job_id)
            self._any_method.discard(job_id)
            self._toolbox.runner.forget(job_id)
            current_job_id.reset(token)

    async def _run(self, job_id: str) -> None:
        job = self._repository.get_job(job_id)
        if job is None:
            logger.info("Job %s was deleted before its turn", job_id)
            return
        if job.options is None:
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
        if not job.options.one_photo:
            try:
                await asyncio.to_thread(self._reuse_cameras, job, report)
            except Exception as exc:  # noqa: BLE001 - it only saves time
                logger.warning("The cameras of earlier builds were not used: %s", exc)
        result = await self._builder.build(photos, folder, job.options, report)

        job.metrics.processing_time_s = round(time.monotonic() - started, 2)
        job.metrics.device = result.device
        job.metrics.device_name = result.device_name
        job.metrics.artifact_format = result.artifact_format
        job.metrics.registered_views = result.registered_views
        job.metrics.camera_method = result.camera_method
        if result.score:
            job.metrics.psnr, job.metrics.ssim = result.score.psnr, result.score.ssim
            job.metrics.measured_photos = result.score.photos
        self._repository.refresh_files(job_id)
        self._repository.update_status(
            job_id, JobStatus.READY, message="Ready for viewing and download."
        )
        logger.info("Job %s finished in %.0f s", job_id, job.metrics.processing_time_s)

    def _reuse_cameras(self, job: Job, report: Report) -> None:
        """Take the cameras of an earlier build of the same photos, if there is one.

        This saves time, and both scenes then share one coordinate frame.
        Without them the builder finds the cameras itself.
        """
        wish = job.options.camera_method
        builds = [(earlier, self._cameras_of(earlier)) for earlier in self._earlier_builds(job)]
        usable = [(earlier, method) for earlier, method in builds if method == wish]
        if job.id in self._any_method:
            # The same wish led to another method there, as it would here. Nobody
            # knew that yet when this job was queued behind the first one.
            usable += [
                (earlier, method)
                for earlier, method in builds
                if method not in (None, wish)
                and earlier.options
                and earlier.options.camera_method == wish
            ]
        for earlier, method in usable:
            report(JobStatus.POSING.value, "Using the cameras of the first build...")
            if reuse_cameras(self._dataset(earlier.id), self._dataset(job.id), method):
                # An earlier build may itself have them from another one.
                job.cameras_from = earlier.cameras_from or earlier.id
                self._repository.save(job)
                logger.info("Using the cameras of job %s", earlier.id)
                return
            report(JobStatus.POSING.value, "Preparing the photos...")

    def _earlier_builds(self, job: Job) -> list[Job]:
        """Other jobs with the same photos, the first one first."""
        if job.source_id == job.id:
            return []
        jobs = [self._repository.get_job(i) for i in self._repository.list_job_ids()]
        same = [j for j in jobs if j and j.id != job.id and j.source_id == job.source_id]
        return sorted(same, key=lambda j: j.created_at)

    def _cameras_of(self, job: Job) -> Optional[str]:
        """How the cameras of a job were found; ``None`` while they are not complete."""
        method = read_camera_method(self._dataset(job.id))
        if method is None and job.status == JobStatus.READY:
            return job.metrics.camera_method  # made before datasets were marked
        return method

    def _dataset(self, job_id: str) -> Path:
        return self._repository.get_job_dir(job_id) / "workspace" / "dataset"

    def cancel(self, job_id: str) -> Job:
        job = self.get(job_id)
        if job.status in ACTIVE_STATUSES:
            self._repository.update_status(
                job_id, JobStatus.CANCELLED, message="Stopping the job..."
            )
            self._toolbox.runner.cancel(job_id)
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
        job = self.get(job_id)
        if job.status in ACTIVE_STATUSES:
            raise JobConflictError("This job is not done. Cancel it first.")
        if job_id in self._running:
            raise JobConflictError("This job is still stopping. Try again in a moment.")
        if job_id == self._modelling:
            raise JobConflictError(
                "The GLB model of this scene is being made. Try again when it is done."
            )
        folder = resolve_inside(self._settings.outputs_dir, job_id)
        if folder is None:
            raise JobNotFoundError("Job not found")
        self._viser.stop(job_id)  # it reads the scene and writes a log beside it
        shutil.rmtree(folder, ignore_errors=True)
        if folder.exists():
            # Windows keeps files that are open, and a rebuild has the same photos.
            self._repository.save(job)  # or the rest would be listed without a name
            self._repository.refresh_files(job_id)
            raise JobConflictError(
                "Some files of this job are in use. Try again when the running job is done."
            )
        self._repository.delete_job(job_id)

    async def make_model(self, job_id: str, detail: Detail) -> Job:
        """Make the GLB of a finished scene again, for example with fewer triangles."""
        job = self.get(job_id)
        if job.status != JobStatus.READY or not job.files.gaussian_ply:
            raise JobConflictError("Only finished scenes can be turned into a GLB model.")
        if not self._mesh_lock.acquire(blocking=False):
            raise ServerBusyError("Another GLB model is being made. Try again in a minute.")
        self._modelling = job_id
        token = current_job_id.set(job_id)
        try:
            await export_model(
                self._toolbox.runner, self._repository.get_job_dir(job_id), detail
            )
        finally:
            current_job_id.reset(token)
            self._modelling = None
            self._mesh_lock.release()
        self._repository.refresh_files(job_id)
        if job.options:
            job.options.detail = detail
            self._repository.save(job)
        return self.get(job_id)

    def list_summaries(self) -> list[dict]:
        summaries = []
        for job_id in self._repository.list_job_ids():
            try:
                if job := self._repository.get_job(job_id):
                    summaries.append(self._summary(job))
            except Exception as exc:  # noqa: BLE001 - one odd folder must not hide the others
                logger.warning("Job %s was left out of the list: %s", job_id, exc)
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
            "options": job.options and job.options.model_dump(),
            "source_id": job.source_id,
            "cameras_from": job.cameras_from,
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
        for key in ("gaussian_ply", "mesh_glb", "scene_manifest", "loss_curve", "score")
        if (relative := getattr(job.files, key))
    }
    if job.files.renders:
        urls["renders"] = [f"/outputs/{relative}" for relative in job.files.renders]
    return urls
