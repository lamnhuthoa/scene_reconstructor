from datetime import datetime
from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel

from .engine import JobOptions


class JobStatus(str, Enum):
    UPLOADED = "uploaded"
    POSING = "posing"
    TRAINING = "training"
    CANCELLED = "cancelled"
    READY = "ready"
    FAILED = "failed"


ACTIVE_STATUSES = frozenset({JobStatus.UPLOADED, JobStatus.POSING, JobStatus.TRAINING})


class JobFiles(BaseModel):
    gaussian_ply: Optional[str] = None
    mesh_glb: Optional[str] = None
    scene_manifest: Optional[str] = None
    renders: list[str] = []
    loss_curve: Optional[str] = None
    score: Optional[str] = None


class JobMetrics(BaseModel):
    input_count: int = 0
    registered_views: Optional[int] = None
    processing_time_s: Optional[float] = None
    iterations: Optional[int] = None
    artifact_format: str = "gaussian_ply"
    pipeline_mode: str = "3dgrut"
    camera_method: Optional[str] = None
    device: str = "cpu"
    device_name: Optional[str] = None
    # From the photos that were kept out of the training.
    psnr: Optional[float] = None
    ssim: Optional[float] = None
    measured_photos: Optional[int] = None


class Job(BaseModel):
    id: str
    status: JobStatus
    created_at: datetime
    updated_at: datetime
    files: JobFiles = JobFiles()
    metrics: JobMetrics = JobMetrics()
    error: Optional[str] = None
    message: Optional[str] = None
    original_filename: Optional[str] = None
    input_filenames: list[str] = []
    options: Optional[JobOptions] = None
    # The first job with these photos; its own id when it is the first.
    source_id: Optional[str] = None
    # The job that found the cameras, when they were not found again.
    cameras_from: Optional[str] = None


class JobResponse(BaseModel):
    job_id: str
    status: JobStatus
    message: str
    pipeline: Optional[str] = None
    one_photo: bool = False


class JobResult(BaseModel):
    job_id: str
    status: JobStatus
    files: dict[str, Any]
    metrics: Optional[JobMetrics] = None
    error: Optional[str] = None
    created_at: datetime
    original_filename: Optional[str] = None
    options: Optional[JobOptions] = None
    source_id: Optional[str] = None
    cameras_from: Optional[str] = None
