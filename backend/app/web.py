"""Serve the built web app from the backend, so that one address has everything.

Only when ``WEB_DIR`` is set, as in the Docker image. Elsewhere the web app has its own
server.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from .core.security import resolve_inside

# The same as in frontend/public/_headers, which Cloudflare reads.
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
}
# These never belong to a page, so a wrong address must not answer with one.
NOT_PAGES = ("api", "outputs", "assets", "demo-scene", "icons")


def install(app: FastAPI, folder: Path) -> None:
    """Add the web app. Call it after all other routes, because it answers the rest."""
    folder = folder.resolve()
    start = folder / "index.html"
    if not start.is_file():
        raise RuntimeError(f"WEB_DIR has no index.html: {folder}")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def web(path: str) -> FileResponse:
        file = resolve_inside(folder, path) if path else None
        if file is not None and file.is_file() and file != start:
            return FileResponse(file, headers=HEADERS)
        if path.split("/")[0] in NOT_PAGES:
            raise HTTPException(status_code=404, detail="Not found")
        # The app itself knows its pages. It must be asked for again after an update.
        return FileResponse(start, headers={**HEADERS, "Cache-Control": "no-cache"})
