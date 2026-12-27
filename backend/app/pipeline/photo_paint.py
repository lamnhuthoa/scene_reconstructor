"""Colour a model with the photos themselves.

Splats lie on top of and behind each other, so their mixed colours are blurrier
than the photos. Here every point of the surface looks up its colour in the
photos that see it, and the most direct views count most.
"""

from __future__ import annotations

import logging
from pathlib import Path

import numpy as np

from .colmap_model import View
from .visibility import nearest_depths

logger = logging.getLogger(__name__)

MAX_VIEWS = 40
_CHUNK = 1_000_000


def paint_from_photos(
    places: np.ndarray,
    normals: np.ndarray,
    surface: np.ndarray,
    views: list[View],
    images: Path,
    fallback: np.ndarray,
) -> np.ndarray:
    """Colours (0 to 1) for ``places``; ``fallback`` where no photo sees them.

    ``surface`` is a dense, even sample of the whole model, used to tell which
    side of it a photo shows.
    """
    from PIL import Image

    chosen = [views[i] for i in np.unique(np.linspace(0, len(views) - 1, MAX_VIEWS).astype(int))]
    size = float(np.ptp(surface, axis=0).max())
    extent = np.ptp(surface, axis=0)
    area = 2 * (extent[0] * extent[1] + extent[1] * extent[2] + extent[0] * extent[2])
    spacing = float(np.sqrt(area / len(surface)))
    total = np.zeros((len(places), 3), np.float32)
    weights = np.zeros(len(places), np.float32)
    used = 0
    for view in chosen:
        path = images / view.name
        if not path.exists():
            continue
        with Image.open(path) as photo:
            pixels = np.asarray(photo.convert("RGB"), np.float32) / 255
        used += 1
        nearest, cell = nearest_depths(view, surface, spacing)
        camera = -view.rotation.T @ view.translation
        height, width = pixels.shape[:2]
        for start in range(0, len(places), _CHUNK):
            part = slice(start, start + _CHUNK)
            toward = camera - places[part]
            distance = np.linalg.norm(toward, axis=1)
            facing = np.einsum("ij,ij->i", toward, normals[part]) / (distance + 1e-9)
            at = np.flatnonzero(facing > 0.2)
            pixel, depth = view.project(places[part][at])
            # Half a pixel from the edge, for the interpolation below.
            x = pixel[:, 0] * width / view.size[0] - 0.5
            y = pixel[:, 1] * height / view.size[1] - 0.5
            inside = (depth > 0) & (x >= 0) & (y >= 0) & (x < width - 1) & (y < height - 1)
            at, x, y, depth, pixel = at[inside], x[inside], y[inside], depth[inside], pixel[inside]
            front = nearest[(pixel[:, 1] // cell).astype(int), (pixel[:, 0] // cell).astype(int)]
            # The more a surface slants, the more its depth changes within one
            # cell, at most across the cell's diagonal.
            slant = np.sqrt(np.maximum(1 - facing[at] ** 2, 0)) / facing[at]
            slack = size * 0.01 + 1.5 * slant * cell * depth / view.focal[0]
            seen = depth <= front + slack
            at, x, y, depth = at[seen], x[seen], y[seen], depth[seen]
            column, row = x.astype(int), y.astype(int)
            fx, fy = (x - column)[:, None].astype(np.float32), (y - row)[:, None].astype(np.float32)
            color = (
                (pixels[row, column] * (1 - fx) + pixels[row, column + 1] * fx) * (1 - fy)
                + (pixels[row + 1, column] * (1 - fx) + pixels[row + 1, column + 1] * fx) * fy
            )
            # A high power keeps the picture sharp: the best photos decide.
            weight = (facing[at] ** 2 * size / depth).astype(np.float32) ** 6
            total[start + at] += color * weight[:, None]
            weights[start + at] += weight
    found = weights > 0
    logger.info("Coloured %.0f%% of the model from %d photos", 100 * found.mean() if len(found) else 0, used)
    colors = np.array(fallback, np.float32)
    colors[found] = total[found] / weights[found, None]
    return colors
