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


class Surface:
    """A dense, even sample of a whole model, which tells what hides what."""

    def __init__(self, points: np.ndarray) -> None:
        self.points = points
        extent = np.ptp(points, axis=0)
        self.size = float(extent.max())
        area = 2 * (extent[0] * extent[1] + extent[1] * extent[2] + extent[0] * extent[2])
        self._spacing = float(np.sqrt(area / len(points)))

    def look(self, view: View) -> "Sight":
        return Sight(view, self)


class Sight:
    """What one camera sees of a surface."""

    def __init__(self, view: View, surface: Surface) -> None:
        self._view, self._size = view, surface.size
        self._camera = -view.rotation.T @ view.translation
        self._nearest, self._cell = nearest_depths(view, surface.points, surface._spacing)

    def see(self, places: np.ndarray, normals: np.ndarray, least: float):
        """The places in sight: their index, pixel, distance, and how directly they face the
        camera, from ``least`` to 1."""
        view, cell = self._view, self._cell
        toward = self._camera - places
        distance = np.linalg.norm(toward, axis=1)
        facing = np.einsum("ij,ij->i", toward, normals) / (distance + 1e-9)
        at = np.flatnonzero(facing > least)
        pixel, depth = view.project(places[at])
        inside = (depth > 0) & (pixel >= 0).all(1) & (pixel < view.size).all(1)
        at, pixel, depth = at[inside], pixel[inside], depth[inside]
        facing = facing[at]
        front = self._nearest[(pixel[:, 1] // cell).astype(int), (pixel[:, 0] // cell).astype(int)]
        # The more a surface slants, the more its depth changes within one
        # cell, at most across the cell's diagonal.
        slant = np.sqrt(np.maximum(1 - facing**2, 0)) / facing
        seen = depth <= front + self._size * 0.01 + 1.5 * slant * cell * depth / view.focal[0]
        return at[seen], pixel[seen], depth[seen], facing[seen]


def look_up(picture: np.ndarray, view: View, pixel: np.ndarray):
    """Smooth values of ``picture`` at ``pixel``, and which of them lie inside it."""
    height, width = picture.shape[:2]
    # Half a pixel from the edge, for the interpolation.
    x = pixel[:, 0] * width / view.size[0] - 0.5
    y = pixel[:, 1] * height / view.size[1] - 0.5
    inside = (x >= 0) & (y >= 0) & (x < width - 1) & (y < height - 1)
    x, y = x[inside], y[inside]
    column, row = x.astype(int), y.astype(int)
    fx, fy = (x - column).astype(np.float32), (y - row).astype(np.float32)
    if picture.ndim == 3:
        fx, fy = fx[:, None], fy[:, None]
    return (
        (picture[row, column] * (1 - fx) + picture[row, column + 1] * fx) * (1 - fy)
        + (picture[row + 1, column] * (1 - fx) + picture[row + 1, column + 1] * fx) * fy
    ), inside
