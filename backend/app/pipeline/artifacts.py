"""The files a finished job offers, and the manifest that describes them."""

from __future__ import annotations

import json
import logging
import shutil
from pathlib import Path
from typing import Optional

import numpy as np

from .ply_bounds import compute_scene_bounds

logger = logging.getLogger(__name__)

SCENE = "scene.ply"
MODEL = "model.glb"
MANIFEST = "scene_manifest.json"
LOSS_CURVE = "loss_curve.json"
RENDERS = "renders"
SCORE = "score.json"
SCORE_PICTURES = "score"
_MOST_RENDERS = 12
# Splats fainter than this (of 255) only slow the browser down.
ALPHA_THRESHOLD = 5

_VIEWER_AXES = ([0.0, 1.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, -1.0])


def read_manifest(job_dir: Path) -> Optional[dict]:
    """Return the scene manifest, or ``None`` if missing or broken."""
    try:
        data = json.loads((job_dir / "artifacts" / MANIFEST).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def nearest_viewer_axis(up: Optional[np.ndarray]) -> list[float]:
    """The up axis of the viewer closest to ``up``; Y when it is unknown."""
    if up is None:
        return _VIEWER_AXES[0]
    return max(_VIEWER_AXES, key=lambda axis: float(np.dot(axis, up)))


def write_manifest(
    artifacts: Path,
    *,
    up: Optional[np.ndarray],
    engine: str,
    iterations: int,
    views: int,
    device: str,
) -> None:
    manifest = {
        "schema_version": 2,
        "type": "gaussian_scene",
        "format": "ply",
        "assets": {
            "gaussian_ply": f"artifacts/{SCENE}",
            "renders": [
                f"artifacts/{RENDERS}/{path.name}"
                for path in sorted((artifacts / RENDERS).glob("*.png"))
            ],
            "loss_curve": (
                f"artifacts/{LOSS_CURVE}" if (artifacts / LOSS_CURVE).exists() else None
            ),
        },
        "viewer": {
            # An axis for web apps that know only axes, and the exact direction.
            "cameraUp": nearest_viewer_axis(up),
            "up": None if up is None else [round(float(value), 5) for value in up],
            "splatAlphaRemovalThreshold": ALPHA_THRESHOLD,
            "sceneBounds": compute_scene_bounds(artifacts / SCENE),
        },
        "training": {
            "pipeline": engine,
            "iterations": iterations,
            "registeredViews": views,
            "device": device,
        },
    }
    (artifacts / MANIFEST).write_text(json.dumps(manifest, indent=2), encoding="utf-8")


def copy_renders(model_dir: Path, artifacts: Path) -> int:
    """Copy rendered views under short names; return how many there are."""
    found = sorted((model_dir / "eval").rglob("renders/*.png"))
    if found:
        (artifacts / RENDERS).mkdir(exist_ok=True)
    # 3DGRUT draws every photo it trained on, and a few are enough to look at.
    found = found[:: max(1, -(-len(found) // _MOST_RENDERS))]
    for index, path in enumerate(found):
        shutil.copy2(path, artifacts / RENDERS / f"view_{index:03d}.png")
    return len(found)


def backfill_scene_bounds(job_dir: Path) -> None:
    """Add ``sceneBounds`` to manifests exported before it existed.

    Without it the viewer cannot frame the scene by itself.
    """
    manifest = read_manifest(job_dir)
    if manifest is None:
        return
    viewer = manifest.get("viewer") or {}
    if isinstance(viewer.get("sceneBounds"), dict):
        return
    bounds = compute_scene_bounds(job_dir / "artifacts" / SCENE)
    if bounds is None:
        return
    viewer["sceneBounds"] = bounds
    manifest["viewer"] = viewer
    path = job_dir / "artifacts" / MANIFEST
    try:
        path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    except OSError as exc:
        logger.warning("Could not update %s: %s", path, exc)
