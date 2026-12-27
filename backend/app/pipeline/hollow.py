"""Fill the inside of objects, which no photo shows.

Splats only make a shell. Where the shell is thin it has cracks, and through
those the empty inside would show. A camera sees through empty space, so a place
that no camera looked through, with surface on most sides, is taken as solid.
"""

from __future__ import annotations

import numpy as np

from .colmap_model import View
from .visibility import nearest_depths

MIN_VIEWS = 8  # with fewer, too much is unseen by chance
MAX_VIEWS = 60
_SIDES = 4  # of the 6 grid directions
_LOOKS = 2  # one camera may look through a crack


def _enclosed(inside: np.ndarray) -> np.ndarray:
    """Empty voxels that meet the surface in most of the six directions."""
    sides = np.zeros(inside.shape, np.uint8)
    for axis in range(3):
        sides += np.logical_or.accumulate(inside, axis)
        back = np.flip(inside, axis)
        sides += np.flip(np.logical_or.accumulate(back, axis), axis)
    return (sides >= _SIDES) & ~inside


def unseen_inside(
    inside: np.ndarray, low: np.ndarray, voxel: float, views: list[View]
) -> np.ndarray:
    """The empty voxels of the grid that must be inside the object."""
    from scipy import ndimage

    hidden = np.zeros(inside.shape, bool)
    if len(views) < MIN_VIEWS:
        return hidden
    enclosed = _enclosed(inside)
    # One in eight voxels answers for its block, which is fine enough here.
    index = np.argwhere(enclosed[::2, ::2, ::2])
    shell = np.argwhere(inside & ~ndimage.binary_erosion(inside))
    if not len(index) or not len(shell):
        return hidden
    places = (low + (index * 2 + 1) * voxel).astype(np.float32)
    surface = low + (shell + 0.5) * voxel
    looks = np.zeros(len(places), np.uint8)
    for number in np.unique(np.linspace(0, len(views) - 1, MAX_VIEWS).astype(int)):
        view = views[number]
        nearest, cell = nearest_depths(view, surface, voxel)
        open_ = np.flatnonzero(looks < _LOOKS)
        pixel, depth = view.project(places[open_])
        shown = (depth > 0) & ((pixel >= 0) & (pixel < view.size)).all(1)
        open_, pixel, depth = open_[shown], pixel[shown], depth[shown]
        front = nearest[(pixel[:, 1] // cell).astype(int), (pixel[:, 0] // cell).astype(int)]
        looks[open_[depth < front]] += 1
    blocks = np.zeros(enclosed[::2, ::2, ::2].shape, bool)
    blocks[tuple(index[looks < _LOOKS].T)] = True
    for axis, length in enumerate(inside.shape):
        blocks = np.repeat(blocks, 2, axis).take(np.arange(length), axis)
    return blocks & enclosed
