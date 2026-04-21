import uuid
from datetime import datetime
from typing import Optional
from pathlib import Path

from ..models.job import Job, JobStatus, JobFiles


class JobManager:
    """In-memory job storage and management."""
    
    def __init__(self, outputs_dir: Path):
        self._jobs: dict[str, Job] = {}
        self.outputs_dir = outputs_dir
        self.outputs_dir.mkdir(parents=True, exist_ok=True)
    
    def create_job(self, original_filename: Optional[str] = None) -> Job:
        """Create a new job and return it."""
        job_id = str(uuid.uuid4())
        now = datetime.utcnow()
        
        job = Job(
            id=job_id,
            status=JobStatus.UPLOADED,
            created_at=now,
            updated_at=now,
            files=JobFiles(),
            original_filename=original_filename,
            message="Images uploaded. Preparing 3DGRUT reconstruction job.",
        )
        
        job_dir = self.outputs_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=True)
        
        self._jobs[job_id] = job
        return job
    
    def get_job(self, job_id: str) -> Optional[Job]:
        """Get a job by ID."""
        return self._jobs.get(job_id)
    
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
            job.updated_at = datetime.utcnow()
            if error:
                job.error = error
            if message is not None:
                job.message = message
        return job
    
    def set_files(self, job_id: str, files: dict[str, object]) -> Optional[Job]:
        """Set output files for a job."""
        job = self._jobs.get(job_id)
        if job:
            job.files = JobFiles(**files)
            job.updated_at = datetime.utcnow()
        return job
    
    def get_job_dir(self, job_id: str) -> Path:
        """Get the output directory for a job."""
        return self.outputs_dir / job_id
    
    def list_jobs(self) -> list[Job]:
        """List all jobs."""
        return list(self._jobs.values())

    def delete_job(self, job_id: str) -> bool:
        """Delete an in-memory job record."""
        return self._jobs.pop(job_id, None) is not None
