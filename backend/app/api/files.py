"""Serve the files of a job."""

import re

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from ..core.security import JobId, is_operator, resolve_inside
from .deps import ContainerDep

router = APIRouter(tags=["files"])

# The only files the viewer needs. Photos, checkpoints and logs stay private.
_PUBLIC_FILE_RE = re.compile(
    r"thumbnail\.webp"
    r"|artifacts/(scene\.ply|model\.glb|scene_manifest\.json|loss_curve\.json)"
    r"|artifacts/renders/[A-Za-z0-9_-]+\.png"
)


@router.api_route("/outputs/{job_id}/{file_path:path}", methods=["GET", "HEAD"])
def get_file(job_id: JobId, file_path: str, request: Request, container: ContainerDep):
    """Viewer files for anyone who knows the id, everything else for the operator."""
    if not _PUBLIC_FILE_RE.fullmatch(file_path) and not is_operator(request):
        raise HTTPException(404, "File not found")
    target = resolve_inside(container.settings.outputs_dir / job_id, file_path)
    if target is None or not target.is_file():
        raise HTTPException(404, "File not found")
    return FileResponse(target, headers={"X-Content-Type-Options": "nosniff"})
