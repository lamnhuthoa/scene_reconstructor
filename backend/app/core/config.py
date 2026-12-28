"""Runtime settings, read once from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

REPO_ROOT = Path(__file__).resolve().parent.parent.parent.parent

DEFAULT_ORIGINS = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"
MIN_TOKEN_LENGTH = 16


class ConfigError(RuntimeError):
    """An environment variable has a value the server cannot run with."""


def _positive_int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ConfigError(f"{name} must be a whole number, got {raw!r}.") from exc
    if value < 1:
        raise ConfigError(f"{name} must be at least 1, got {value}.")
    return value


def _flag(name: str, default: bool) -> bool:
    raw = os.environ.get(name, "").strip().lower()
    if not raw:
        return default
    return raw in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    # Secret needed to manage the server. Empty means "this computer only".
    api_token: str = ""
    allowed_origins: list[str] = field(
        default_factory=lambda: DEFAULT_ORIGINS.split(",")
    )
    outputs_dir: Path = REPO_ROOT / "outputs"
    min_images: int = 3
    max_images: int = 100
    max_image_bytes: int = 10 * 1024 * 1024
    max_upload_bytes: int = 1000 * 1024 * 1024
    # Jobs that may wait or run, and how many of them run at once. Two
    # trainings on one graphics card slow each other down or run out of memory.
    max_active_jobs: int = 4
    max_running_jobs: int = 1
    auto_clone_pipeline: bool = True
    # Refuse sexual photos. Uploads are refused altogether while this cannot run.
    photo_guard: bool = True
    # A built web app to serve along with the API, as the Docker image does.
    web_dir: Optional[Path] = None

    @classmethod
    def from_env(cls) -> "Settings":
        token = os.environ.get("API_TOKEN", "").strip()
        if token and len(token) < MIN_TOKEN_LENGTH:
            raise ConfigError(
                f"API_TOKEN must have at least {MIN_TOKEN_LENGTH} characters."
            )
        origins = os.environ.get("ALLOWED_ORIGINS", DEFAULT_ORIGINS)
        outputs = os.environ.get("OUTPUTS_DIR", "").strip()
        web = os.environ.get("WEB_DIR", "").strip()
        return cls(
            api_token=token,
            allowed_origins=[
                o.strip().rstrip("/") for o in origins.split(",") if o.strip()
            ],
            outputs_dir=Path(outputs).resolve() if outputs else REPO_ROOT / "outputs",
            max_images=_positive_int("MAX_UPLOAD_IMAGES", 100),
            max_image_bytes=_positive_int("MAX_IMAGE_MB", 10) * 1024 * 1024,
            max_upload_bytes=_positive_int("MAX_UPLOAD_MB", 1000) * 1024 * 1024,
            max_active_jobs=_positive_int("MAX_ACTIVE_JOBS", 4),
            max_running_jobs=_positive_int("MAX_RUNNING_JOBS", 1),
            auto_clone_pipeline=_flag("AUTO_CLONE_PIPELINE", True),
            photo_guard=_flag("PHOTO_GUARD", True),
            web_dir=Path(web).resolve() if web else None,
        )

