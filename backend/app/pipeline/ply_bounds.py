"""Compute a quick axis-aligned bounding box of a Gaussian-splat PLY.

We use this to help the WebGL viewer frame the scene automatically, since
``@mkkellogg/gaussian-splats-3d`` never inspects splat positions and instead
renders from whatever ``initialCameraPosition``/``cameraUp`` we hand it. When
those are hard-coded they frame exactly one specific scene and every other
COLMAP reconstruction ends up as a black viewport.

The bounds we compute are intentionally cheap: we only read the
``vertex.x/y/z`` columns from the PLY, never the 60+ SH fields.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Optional

import numpy as np
try:
    from plyfile import PlyData
except ImportError:  # pragma: no cover - handled at runtime
    PlyData = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)


def compute_scene_bounds(ply_path: Path) -> Optional[dict]:
    """Return ``{center, min, max, radius, numSplats}`` for a gaussian PLY.

    Returns ``None`` on any failure (file missing, unexpected schema, etc.) so
    callers can fall back to library defaults without raising.
    """
    if not ply_path.exists():
        return None
    if PlyData is None:
        logger.warning(
            "plyfile is not installed; skipping scene-bounds computation for %s",
            ply_path,
        )
        return None

    try:
        # mmap avoids pulling the whole (often hundreds of MB) PLY into RAM.
        data = PlyData.read(str(ply_path), mmap=True)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Failed to read PLY at %s for bounds: %s", ply_path, exc)
        return None

    if "vertex" not in (el.name for el in data.elements):
        return None

    vertex = data["vertex"]
    if len(vertex) == 0:
        return None

    try:
        xs = np.asarray(vertex["x"], dtype=np.float32)
        ys = np.asarray(vertex["y"], dtype=np.float32)
        zs = np.asarray(vertex["z"], dtype=np.float32)
    except (KeyError, ValueError) as exc:
        logger.warning("PLY at %s missing x/y/z columns: %s", ply_path, exc)
        return None

    # Filter non-finite splats. 3DGRUT rarely emits them but a stray NaN would
    # blow out the bounding box to infinity.
    finite = np.isfinite(xs) & np.isfinite(ys) & np.isfinite(zs)
    if not finite.any():
        return None
    xs = xs[finite]
    ys = ys[finite]
    zs = zs[finite]

    # Trim the long tail of outlier splats (e.g. ones that wandered off during
    # densification) by using the 1st/99th percentile for the bounding box.
    def _robust_bounds(v: np.ndarray) -> tuple[float, float]:
        lo = float(np.percentile(v, 1.0))
        hi = float(np.percentile(v, 99.0))
        return lo, hi

    x_lo, x_hi = _robust_bounds(xs)
    y_lo, y_hi = _robust_bounds(ys)
    z_lo, z_hi = _robust_bounds(zs)

    min_v = [x_lo, y_lo, z_lo]
    max_v = [x_hi, y_hi, z_hi]
    center = [(a + b) * 0.5 for a, b in zip(min_v, max_v, strict=True)]
    radius = float(
        np.sqrt(
            (x_hi - x_lo) ** 2 + (y_hi - y_lo) ** 2 + (z_hi - z_lo) ** 2
        )
        * 0.5
    )
    if radius <= 0:
        radius = 1.0

    return {
        "min": min_v,
        "max": max_v,
        "center": center,
        "radius": radius,
        "numSplats": int(len(vertex)),
    }
