"""Start from what an earlier build of the same photos already has.

Files are linked where possible, so ten builds of the same photos do not need
ten times the space. A link and its original are one file: writing to either
changes both. So only files that every engine just reads are linked, which are
the photos. What an engine may write to is copied.
"""

from __future__ import annotations

import logging
import os
import shutil
from pathlib import Path
from typing import Optional

from .colmap_model import read_views

logger = logging.getLogger(__name__)

# Written last, so it also says that the cameras and photos are complete.
_METHOD_FILE = "camera_method.txt"


def link_or_copy(source: str | Path, target: str | Path) -> None:
    """Make ``target``, which must not exist yet, the same file as ``source``."""
    try:
        os.link(os.path.realpath(source), target)
    except OSError:  # another disk, or a file system without links
        shutil.copyfile(source, target)


def save_camera_method(dataset: Path, method: str) -> None:
    (dataset / _METHOD_FILE).write_text(method, encoding="utf-8")


def read_camera_method(dataset: Path) -> Optional[str]:
    """How the cameras were found; ``None`` while they are not complete."""
    try:
        return (dataset / _METHOD_FILE).read_text(encoding="utf-8").strip() or None
    except (OSError, ValueError):
        return None


def reuse_cameras(source: Path, target: Path, method: str) -> bool:
    """Fill ``target`` with the undistorted photos and cameras of ``source``.

    Returns ``False``, with nothing left in ``target``, when that is not possible.
    """
    model = source / "sparse" / "0"
    views = read_views(model)
    if not views or not (model / "points3D.bin").is_file():
        return False
    if not all((source / "images" / view.name).is_file() for view in views):
        return False
    shutil.rmtree(target, ignore_errors=True)
    try:
        shutil.copytree(source / "images", target / "images", copy_function=link_or_copy)
        shutil.copytree(model, target / "sparse" / "0")
        save_camera_method(target, method)
    except OSError as exc:
        logger.warning("The cameras of an earlier build could not be used: %s", exc)
        shutil.rmtree(target, ignore_errors=True)
        return False
    return True
