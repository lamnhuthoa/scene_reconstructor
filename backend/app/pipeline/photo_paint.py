"""Colour a model with the photos themselves.

Splats lie on top of and behind each other, so their mixed colours are blurrier
than the photos. Here every point of the surface looks up its colour in the
photos that see it, and the most direct views count most.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from pathlib import Path

import numpy as np

from .colmap_model import View
from .visibility import Surface, look_up

logger = logging.getLogger(__name__)

MAX_VIEWS = 40
_CHUNK = 1_000_000


def some_views(views: list[View], images: Path) -> Iterator[tuple[View, Path]]:
    """Up to ``MAX_VIEWS`` photos from all around, with their files."""
    for index in np.unique(np.linspace(0, len(views) - 1, MAX_VIEWS).astype(int)):
        path = images / views[index].name
        if path.exists():
            yield views[index], path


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

    shape = Surface(surface)
    total = np.zeros((len(places), 3), np.float32)
    weights = np.zeros(len(places), np.float32)
    used = 0
    for view, path in some_views(views, images):
        with Image.open(path) as photo:
            pixels = np.asarray(photo.convert("RGB"), np.float32) / 255
        used += 1
        sight = shape.look(view)
        for start in range(0, len(places), _CHUNK):
            part = slice(start, start + _CHUNK)
            at, pixel, depth, facing = sight.see(places[part], normals[part], 0.2)
            color, inside = look_up(pixels, view, pixel)
            at = at[inside]
            # A high power keeps the picture sharp: the best photos decide.
            weight = (facing[inside] ** 2 * shape.size / depth[inside]).astype(np.float32) ** 6
            total[start + at] += color * weight[:, None]
            weights[start + at] += weight
    found = weights > 0
    logger.info("Coloured %.0f%% of the model from %d photos", 100 * found.mean() if len(found) else 0, used)
    colors = np.array(fallback, np.float32)
    colors[found] = total[found] / weights[found, None]
    return colors
