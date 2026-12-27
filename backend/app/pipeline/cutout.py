"""Keep the photographed object and remove what is around it.

The scene is trained with its background, because COLMAP needs that texture to
find the cameras and the trainers need it for clean edges. Afterwards each
splat is projected into the photos. Those that keep falling outside the outline
of the object belong to the room and are removed.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Callable

import numpy as np

from ..domain.errors import PipelineError
from ..domain.ports import Segmenter
from .colmap_model import View, read_views

logger = logging.getLogger(__name__)

MAX_VIEWS = 48
# A splat stays if it lies on the object in this share of the photos showing it.
MIN_INSIDE = 0.75
MIN_VIEWS = 3


class RembgSegmenter:
    """Finds the main object with rembg and the IS-Net model (Apache-2.0)."""

    def __init__(self) -> None:
        self._session = None

    def mask(self, photo: Path) -> np.ndarray:
        from PIL import Image
        from rembg import new_session, remove

        if self._session is None:
            self._session = new_session("isnet-general-use")
        with Image.open(photo) as image:
            result = remove(image.convert("RGB"), session=self._session, only_mask=True)
        return np.asarray(result) > 127


def select_object(
    centers: np.ndarray,
    views: list[View],
    images: Path,
    segmenter: Segmenter,
    checkpoint: Callable[[], None] = lambda: None,
) -> np.ndarray:
    """Which of the ``centers`` belong to the object."""
    from scipy import ndimage

    chosen = [views[i] for i in np.unique(np.linspace(0, len(views) - 1, MAX_VIEWS).astype(int))]
    seen = np.zeros(len(centers), np.int32)
    inside = np.zeros(len(centers), np.int32)
    used = 0
    for view in chosen:
        checkpoint()
        photo = images / view.name
        if not photo.exists():
            continue
        mask = segmenter.mask(photo)
        # Nothing found, or everything: this photo cannot tell object from room.
        if not 0.002 < mask.mean() < 0.98:
            continue
        used += 1
        mask = ndimage.binary_dilation(mask, iterations=max(1, round(max(mask.shape) * 0.004)))
        pixel, depth = view.project(centers)
        column = np.floor(pixel[:, 0] * mask.shape[1] / view.size[0])
        row = np.floor(pixel[:, 1] * mask.shape[0] / view.size[1])
        shown = (depth > 0) & (column >= 0) & (row >= 0)
        shown &= (column < mask.shape[1]) & (row < mask.shape[0])
        seen += shown
        at = np.flatnonzero(shown)
        inside[at] += mask[row[at].astype(int), column[at].astype(int)]
    if used < MIN_VIEWS:
        raise PipelineError("The object could not be told apart from the background.")
    return (seen >= min(MIN_VIEWS, used)) & (inside >= MIN_INSIDE * seen)


def cut_out(
    ply: Path,
    dataset: Path,
    segmenter: Segmenter,
    checkpoint: Callable[[], None] = lambda: None,
) -> int:
    """Rewrite ``ply`` with only the object; return how many splats remain."""
    from plyfile import PlyData, PlyElement

    views = read_views(dataset / "sparse" / "0")
    if not views:
        raise PipelineError("The camera positions could not be read.")
    data = PlyData.read(str(ply))
    vertex = data["vertex"].data
    centers = np.stack([vertex[axis].astype(np.float64) for axis in "xyz"], 1)
    keep = select_object(centers, views, dataset / "images", segmenter, checkpoint)

    # A few splats much larger than the object can still haze the view.
    if keep.any() and "scale_0" in vertex.dtype.names:
        size = np.exp(np.max([vertex[f"scale_{i}"] for i in range(3)], 0))
        extent = np.ptp(np.percentile(centers[keep], [2, 98], axis=0), axis=0).max()
        keep &= size < max(extent * 0.25, 1e-6)

    # Specks in front of or behind the object fall on its outline in the few
    # photos that show them. Left in, they make the object tiny in the viewer.
    if keep.any():
        low, high = np.percentile(centers[keep], [1, 99], axis=0)
        margin = (high - low).max() * 0.25
        keep &= ((centers > low - margin) & (centers < high + margin)).all(1)

    count = int(keep.sum())
    if count < 50:
        raise PipelineError("Almost nothing was left after removing the background.")
    temp = ply.with_suffix(".tmp")
    PlyData([PlyElement.describe(vertex[keep], "vertex")], byte_order="<").write(str(temp))
    temp.replace(ply)
    logger.info("Kept %d of %d splats as the object.", count, len(keep))
    return count
