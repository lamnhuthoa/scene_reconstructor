import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from pydantic import ValidationError

from ..core.security import is_safe_job_id
from ..domain.engine import JobOptions
from ..domain.job import ACTIVE_STATUSES, Job, JobFiles, JobMetrics, JobStatus
from ..pipeline.artifacts import read_manifest

logger = logging.getLogger(__name__)

RECORD_NAME = "job.json"

class JobRepository:
    """Job records: kept in memory while running, mirrored to disk.

    Each change is written to ``outputs/<job_id>/job.json``, so status, result,
    download and the job list keep working after the server restarts. Folders
    from before that file existed are described from their contents.
    """

    def __init__(self, outputs_dir: Path):
        self._jobs: dict[str, Job] = {}
        self.outputs_dir = outputs_dir
        self.outputs_dir.mkdir(parents=True, exist_ok=True)

    def create_job(
        self,
        original_filename: Optional[str] = None,
        *,
        filenames: Optional[list[str]] = None,
        options: Optional[JobOptions] = None,
        source_id: Optional[str] = None,
    ) -> Job:
        """Create a new job, with its folder and record."""
        job_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc)

        job = Job(
            id=job_id,
            status=JobStatus.UPLOADED,
            created_at=now,
            updated_at=now,
            files=JobFiles(),
            original_filename=original_filename,
            message="Photos uploaded. Waiting to start.",
            input_filenames=filenames or [],
            options=options,
            source_id=source_id or job_id,
        )
        job.metrics.input_count = len(job.input_filenames)
        if options:
            job.metrics.pipeline_mode = options.engine
            if not options.one_photo:
                job.metrics.iterations = options.iterations
                job.metrics.camera_method = options.camera_method
        self.get_job_dir(job_id).mkdir(parents=True, exist_ok=True)
        self._jobs[job_id] = job
        self.save(job)
        return job

    def get_job(self, job_id: str) -> Optional[Job]:
        """Get a job by ID, from memory or from its folder on disk."""
        return self._jobs.get(job_id) or self._read_from_disk(job_id)

    def update_status(
        self,
        job_id: str,
        status: JobStatus,
        error: Optional[str] = None,
        message: Optional[str] = None,
    ) -> Optional[Job]:
        """Update job status."""
        job = self._jobs.get(job_id)
        if job:
            job.status = status
            job.updated_at = datetime.now(timezone.utc)
            if error:
                job.error = error
            if message is not None:
                job.message = message
            self.save(job)
        return job

    def refresh_files(self, job_id: str) -> None:
        """Record which result files exist now."""
        job = self._jobs.get(job_id)
        if job:
            job.files = self._find_files(self.get_job_dir(job_id))
            self.save(job)

    def get_job_dir(self, job_id: str) -> Path:
        """Get the output directory for a job."""
        return self.outputs_dir / job_id

    def active_count(self) -> int:
        """How many jobs are waiting or running right now."""
        return sum(job.status in ACTIVE_STATUSES for job in self._jobs.values())

    def list_job_ids(self) -> list[str]:
        """Every job id known in memory or found in the outputs folder."""
        ids = set(self._jobs)
        for entry in self.outputs_dir.iterdir():
            if entry.is_dir() and is_safe_job_id(entry.name):
                ids.add(entry.name)
        return sorted(ids)

    def delete_job(self, job_id: str) -> bool:
        """Delete an in-memory job record."""
        return self._jobs.pop(job_id, None) is not None

    # ------------------------------------------------------------------
    # Disk mirror
    # ------------------------------------------------------------------

    def save(self, job: Job) -> None:
        """Write the record to disk. Failing to write never stops a job."""
        job_dir = self.get_job_dir(job.id)
        if not job_dir.is_dir():
            return
        temp = job_dir / f"{RECORD_NAME}.tmp"
        try:
            temp.write_text(job.model_dump_json(indent=2), encoding="utf-8")
            temp.replace(job_dir / RECORD_NAME)
        except OSError as exc:
            logger.warning("Could not save the record of job %s: %s", job.id, exc)

    def _read_from_disk(self, job_id: str) -> Optional[Job]:
        if not is_safe_job_id(job_id):
            return None
        job_dir = self.get_job_dir(job_id)
        if not job_dir.is_dir():
            return None

        try:
            job = self._read_record(job_id, job_dir) or self._describe_folder(job_id, job_dir)
            job.files = self._find_files(job_dir)
        except (OSError, ValueError, AttributeError) as exc:
            # Put there by hand, or deleted at this moment.
            logger.warning("Ignoring the folder %s: %s", job_dir, exc)
            return None
        job.source_id = job.source_id or job_id  # older records do not have it

        if job.status in ACTIVE_STATUSES:
            # The process that was running this job is gone.
            job.status = JobStatus.FAILED
            job.error = "The server restarted before this job finished."
            job.message = f"{job.error} Build it again to retry."
        return job

    @staticmethod
    def _read_record(job_id: str, job_dir: Path) -> Optional[Job]:
        path = job_dir / RECORD_NAME
        if not path.exists():
            return None
        try:
            job = Job.model_validate_json(path.read_text(encoding="utf-8"))
        except (OSError, ValueError, ValidationError) as exc:
            logger.warning("Ignoring unreadable job record %s: %s", path, exc)
            return None
        return job if job.id == job_id else None

    @staticmethod
    def _describe_folder(job_id: str, job_dir: Path) -> Job:
        """Build a record for a folder that has no ``job.json``."""
        artifacts = job_dir / "artifacts"
        finished = any((artifacts / name).exists() for name in ("scene.ply", "model.glb"))
        uploads = job_dir / "uploads"
        training = (read_manifest(job_dir) or {}).get("training") or {}
        modified = datetime.fromtimestamp(job_dir.stat().st_mtime, timezone.utc)
        return Job(
            id=job_id,
            status=JobStatus.READY if finished else JobStatus.FAILED,
            created_at=modified,
            updated_at=modified,
            metrics=JobMetrics(
                input_count=sum(1 for _ in uploads.iterdir()) if uploads.is_dir() else 0,
                registered_views=training.get("registeredViews"),
                iterations=training.get("iterations"),
                pipeline_mode=training.get("pipeline", "3dgrut"),
                device=training.get("device", "unknown"),
            ),
            error=None if finished else "No artifacts found (job aborted before export).",
        )

    def _find_files(self, job_dir: Path) -> JobFiles:
        artifacts = job_dir / "artifacts"

        def relative(path: Path) -> Optional[str]:
            return path.relative_to(self.outputs_dir).as_posix() if path.exists() else None

        return JobFiles(
            gaussian_ply=relative(artifacts / "scene.ply"),
            mesh_glb=relative(artifacts / "model.glb"),
            scene_manifest=relative(artifacts / "scene_manifest.json"),
            loss_curve=relative(artifacts / "loss_curve.json"),
            score=relative(artifacts / "score.json"),
            renders=[
                path.relative_to(self.outputs_dir).as_posix()
                for path in sorted((artifacts / "renders").glob("*.png"))
            ],
        )
