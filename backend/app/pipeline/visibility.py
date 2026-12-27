"""Which parts of a surface a camera can see."""

from __future__ import annotations

import numpy as np

from .colmap_model import View

DEPTH_SIDE = 480  # cells along the longer side of the picture


def nearest_depths(view: View, points: np.ndarray, spacing: float) -> tuple[np.ndarray, float]:
    """The distance to the closest point in each cell of a coarse picture."""
    pixel, depth = view.project(points)
    ahead = depth > 0
    # Cells must be much coarser than the gaps between the points, or those would
    # let the far side show through.
    gap = view.focal[0] * spacing / max(float(np.median(depth[ahead])) if ahead.any() else 1.0, 1e-9)
    cell = max(max(view.size) / DEPTH_SIDE, 3 * gap)
    columns, rows = (int(np.ceil(length / cell)) for length in view.size)
    place = np.floor(pixel / cell)
    ahead &= ((place >= 0) & (place < (columns, rows))).all(1)
    index = (place[ahead, 1] * columns + place[ahead, 0]).astype(np.int64)
    nearest = np.full(rows * columns, np.inf, np.float32)
    np.minimum.at(nearest, index, depth[ahead].astype(np.float32))
    return nearest.reshape(rows, columns), cell
