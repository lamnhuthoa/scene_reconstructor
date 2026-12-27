"""Who may do what.

Two levels of access:

* **Anyone** may open one finished job if they already know its random id:
  status, result, and the files the viewer needs.
* **The operator** may do everything else: upload, list, cancel, delete, read
  logs, and control the viser process.

With ``API_TOKEN`` set, the operator is whoever sends it as a bearer token.
Without it, only requests made on the same computer count as the operator, so a
server that is put online with default settings does not hand out control.
"""

from __future__ import annotations

import hmac
import re
from pathlib import Path
from typing import Annotated, Optional
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request
from fastapi import Path as PathParam

from .config import Settings

# Ids are UUIDs, but folders placed in ``outputs/`` by hand are listed too, so
# any plain name is accepted. Dots, slashes and drive letters never are: an id
# of ".." used to resolve to the project folder.
JOB_ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$"
_JOB_ID_RE = re.compile(JOB_ID_PATTERN)

LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
_PROXY_HEADERS = ("x-forwarded-for", "x-forwarded-host", "x-real-ip", "forwarded")
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

JobId = Annotated[str, PathParam(pattern=JOB_ID_PATTERN, max_length=128)]


def is_safe_job_id(value: str) -> bool:
    return _JOB_ID_RE.fullmatch(value) is not None


def resolve_inside(root: Path, *parts: str) -> Optional[Path]:
    """Join ``parts`` to ``root``; ``None`` if the real path is outside it."""
    base = root.resolve()
    try:
        candidate = base.joinpath(*parts).resolve()
    except (OSError, ValueError):
        return None
    if candidate == base or not candidate.is_relative_to(base):
        return None
    return candidate


def _hostname(url_or_host: str) -> Optional[str]:
    value = url_or_host if "://" in url_or_host else f"//{url_or_host}"
    try:
        return urlsplit(value).hostname
    except ValueError:
        return None


def _is_local_request(request: Request) -> bool:
    """True only for a direct request from this computer.

    A tunnel or reverse proxy also connects from loopback, so forwarding
    headers and a public ``Host`` both disqualify the request. Checking
    ``Host`` also stops DNS rebinding.
    """
    if request.client is None or request.client.host not in LOOPBACK_HOSTS:
        return False
    if any(header in request.headers for header in _PROXY_HEADERS):
        return False
    return _hostname(request.headers.get("host", "")) in LOOPBACK_HOSTS


def _settings(request: Request) -> Settings:
    return request.app.state.container.settings


def _is_trusted_origin(origin: str, settings: Settings) -> bool:
    return (
        origin.rstrip("/") in settings.allowed_origins
        or _hostname(origin) in LOOPBACK_HOSTS
    )


def _has_valid_token(request: Request, expected: str) -> bool:
    scheme, _, supplied = request.headers.get("authorization", "").partition(" ")
    return scheme.lower() == "bearer" and hmac.compare_digest(
        supplied.strip().encode(), expected.encode()
    )


def is_operator(request: Request) -> bool:
    settings = _settings(request)
    if settings.api_token:
        return _has_valid_token(request, settings.api_token)
    if not _is_local_request(request):
        return False
    # Without a token a web page open in the operator's browser could post to
    # localhost, so state changes must come from a page we know.
    origin = request.headers.get("origin")
    if request.method not in _SAFE_METHODS and origin:
        return _is_trusted_origin(origin, settings)
    return True


def access_mode(request: Request) -> str:
    """How this caller stands: ``granted``, ``token_required`` or ``local_only``."""
    if is_operator(request):
        return "granted"
    return "token_required" if _settings(request).api_token else "local_only"


def require_operator(request: Request) -> None:
    mode = access_mode(request)
    if mode == "granted":
        return
    if mode == "token_required":
        raise HTTPException(
            status_code=401,
            detail="This server needs an access key.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    raise HTTPException(
        status_code=403,
        detail=(
            "This server only accepts requests made on its own computer. "
            "To use it remotely, set API_TOKEN on the server and list this "
            "site in ALLOWED_ORIGINS."
        ),
    )


OperatorOnly = Depends(require_operator)
