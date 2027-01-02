"""Serve the files of a job."""

import re
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response
from starlette.staticfiles import NotModifiedResponse

from ..core.security import JobId, is_operator, resolve_inside
from .deps import ContainerDep

router = APIRouter(tags=["files"])

# The only files the viewer needs. Photos, checkpoints and logs stay private.
_PUBLIC_FILE_RE = re.compile(
    r"thumbnail\.webp"
    r"|artifacts/(scene\.ply|model\.glb|scene_manifest\.json|loss_curve\.json|score\.json)"
    r"|artifacts/renders/[A-Za-z0-9_-]+\.png"
    # What was drawn, but not the photo beside it.
    r"|artifacts/score/[0-9]+_scene\.jpg"
)


def send_file(path: Path, request: Request, **options) -> Response:
    """Send a file. The browser may keep it, but asks each time whether it is still the same.

    Without that it would go on showing the old GLB after a new one was made.
    """
    headers = {"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"}
    response = FileResponse(path, headers=headers, stat_result=path.stat(), **options)
    known = request.headers.get("if-none-match", "").replace("W/", "").split(",")
    if response.headers["etag"] in (tag.strip() for tag in known):
        return NotModifiedResponse(response.headers)
    return response


@router.api_route("/outputs/{job_id}/{file_path:path}", methods=["GET", "HEAD"])
def get_file(job_id: JobId, file_path: str, request: Request, container: ContainerDep):
    """Viewer files for anyone who knows the id, everything else for the operator."""
    if not _PUBLIC_FILE_RE.fullmatch(file_path) and not is_operator(request):
        raise HTTPException(404, "File not found")
    target = resolve_inside(container.settings.outputs_dir / job_id, file_path)
    if target is None or not target.is_file():
        raise HTTPException(404, "File not found")
    return send_file(target, request)
