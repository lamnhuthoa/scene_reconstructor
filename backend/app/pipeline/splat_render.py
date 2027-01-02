"""Draw Gaussian splats as a camera would see them, on the processor and with NumPy alone.

It exists to measure scenes, not to show them: every engine is drawn by the same
code, so a difference in the numbers comes from the scene. It follows the drawing
of 3D Gaussian Splatting: each splat becomes a flat ellipse, and the ellipses are
laid over each other from front to back.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Optional

import numpy as np

from .colmap_model import View, rotations

SH_0 = 0.28209479177387814
# Beyond three times its width a splat is fainter than an 8-bit picture can show.
_REACH = 3.0
_NEAREST = 0.01
_ASIDE = 1.3  # times half the width of the picture
# Pixels of splats that are worked on at once. Decides how much memory is needed.
_BATCH = 4_000_000


@dataclass(frozen=True)
class Splats:
    places: np.ndarray  # n, 3
    spread: np.ndarray  # n, 3, 3: covariance
    opacity: np.ndarray  # n, 0 to 1
    harmonics: np.ndarray  # n, k, 3: colour by the direction it is seen from

    @classmethod
    def from_points(cls, points: np.ndarray) -> "Splats":
        """From the table of a PLY file. ``ValueError`` when it does not hold splats."""
        names = points.dtype.names

        def columns(wanted: list[str]) -> np.ndarray:
            if missing := [name for name in wanted if name not in names]:
                raise ValueError(f"The splats have no {missing[0]}.")
            return np.stack([points[name].astype(np.float64) for name in wanted], 1)

        turn = columns([f"rot_{i}" for i in range(4)])
        turn /= np.maximum(np.linalg.norm(turn, axis=1, keepdims=True), 1e-12)
        axes = rotations(turn) * np.exp(columns([f"scale_{i}" for i in range(3)]))[:, None, :]
        rest = sum(name.startswith("f_rest_") for name in names)
        bands = rest // 3
        if rest % 3 or bands not in (0, 3, 8, 15):
            raise ValueError(f"The splats have {rest} values for the direction, which fits no degree.")
        colour = columns([f"f_dc_{i}" for i in range(3)])[:, None, :]
        if bands:
            # The file has all values of red first, then green, then blue.
            other = columns([f"f_rest_{i}" for i in range(rest)]).reshape(-1, 3, bands)
            colour = np.concatenate([colour, other.transpose(0, 2, 1)], 1)
        opacity = 1 / (1 + np.exp(-columns(["opacity"])[:, 0]))
        places = columns(["x", "y", "z"])
        good = np.isfinite(places).all(1) & np.isfinite(axes).all((1, 2)) & np.isfinite(colour).all((1, 2))
        good &= opacity > 1 / 255  # also refuses what is not a number
        axes = axes[good]
        return cls(
            places[good].astype(np.float32),
            (axes @ axes.transpose(0, 2, 1)).astype(np.float32),
            opacity[good].astype(np.float32),
            colour[good].astype(np.float32),
        )


def harmonic_basis(directions: np.ndarray, count: int) -> np.ndarray:
    """Real spherical harmonics in the order and with the signs that splat files use."""
    x, y, z = directions.T
    basis = [np.full_like(x, SH_0)]
    if count > 1:
        a = 0.4886025119029199
        basis += [-a * y, a * z, -a * x]
    if count > 4:
        basis += [
            1.0925484305920792 * x * y, -1.0925484305920792 * y * z,
            0.31539156525252005 * (3 * z * z - 1),
            -1.0925484305920792 * x * z, 0.5462742152960396 * (x * x - y * y),
        ]
    if count > 9:
        basis += [
            -0.5900435899266435 * y * (3 * x * x - y * y), 2.890611442640554 * x * y * z,
            -0.4570457994644658 * y * (5 * z * z - 1), 0.3731763325901154 * z * (5 * z * z - 3),
            -0.4570457994644658 * x * (5 * z * z - 1), 1.445305721320277 * z * (x * x - y * y),
            -0.5900435899266435 * x * (x * x - 3 * y * y),
        ]
    return np.stack(basis[:count], 1)


def draw(splats: Splats, view: View, size: tuple[int, int], check: Optional[Callable[[], None]] = None) -> np.ndarray:
    """The picture that ``view`` takes, as height x width x 3 from 0 to 1 on black.

    ``size`` is width and height in pixels. ``check`` is called now and then, and may raise
    to stop the work.
    """
    width, height = size
    across, down = width / view.size[0], height / view.size[1]
    fx, fy = view.focal[0] * across, view.focal[1] * down
    cx, cy = view.center[0] * across, view.center[1] * down
    turn = view.rotation.astype(np.float32)
    local = splats.places @ turn.T + view.translation.astype(np.float32)
    ahead = np.flatnonzero(local[:, 2] > _NEAREST)
    x, y, z = local[ahead].T

    # The ellipse on the picture, by the slope of the projection at the middle of the splat.
    spread = turn @ splats.spread[ahead] @ turn.T
    zero = np.zeros_like(z)
    # Far beside the picture the slope no longer describes the splat, which would then cover
    # everything. The trainers stop it at the same place, so scenes rely on that.
    aside = np.clip(x / z, -_ASIDE * width / fx / 2, _ASIDE * width / fx / 2)
    below = np.clip(y / z, -_ASIDE * height / fy / 2, _ASIDE * height / fy / 2)
    slope = np.stack([fx / z, zero, -fx * aside / z, zero, fy / z, -fy * below / z], 1).reshape(-1, 2, 3)
    flat = slope @ spread @ slope.transpose(0, 2, 1)
    xx, xy, yy = flat[:, 0, 0], flat[:, 0, 1], flat[:, 1, 1]
    u, v = fx * x / z + cx, fy * y / z + cy
    wide, tall = _REACH * np.sqrt(np.maximum(xx, 0)), _REACH * np.sqrt(np.maximum(yy, 0))
    determinant = xx * yy - xy * xy
    # Pixel i reaches from i to i + 1, and its middle is at i + 0.5.
    left = np.ceil(np.clip(u - wide, 0, width) - 0.5).astype(np.int64)
    right = np.floor(np.clip(u + wide, 0, width) - 0.5).astype(np.int64)
    top = np.ceil(np.clip(v - tall, 0, height) - 0.5).astype(np.int64)
    bottom = np.floor(np.clip(v + tall, 0, height) - 0.5).astype(np.int64)
    columns, rows = np.maximum(right - left + 1, 0), np.maximum(bottom - top + 1, 0)
    seen = np.flatnonzero((columns * rows > 0) & (determinant > 1e-12) & np.isfinite(determinant))
    seen = seen[np.argsort(z[seen], kind="stable")]  # the nearest first
    picture = np.zeros((height * width, 3), np.float32)
    if not len(seen):
        return picture.reshape(height, width, 3)

    toward = splats.places[ahead[seen]] - (-turn.T @ view.translation.astype(np.float32))
    toward /= np.maximum(np.linalg.norm(toward, axis=1, keepdims=True), 1e-12)
    harmonics = splats.harmonics[ahead[seen]]
    colour = np.einsum("nk,nkc->nc", harmonic_basis(toward, harmonics.shape[1]), harmonics)
    colour = np.maximum(colour + 0.5, 0).astype(np.float32)
    opacity = splats.opacity[ahead[seen]]
    u, v, left, top, columns, rows = (a[seen] for a in (u, v, left, top, columns, rows))
    inverse = np.stack([yy[seen], -xy[seen], xx[seen]], 1) / determinant[seen][:, None]

    light = np.ones(height * width, np.float32)  # what still gets through to the next splat
    pixels = columns * rows
    begins = np.cumsum(pixels)
    first = 0
    while first < len(seen):
        if check:
            check()
        done = begins[first - 1] if first else 0
        last = max(first + 1, int(np.searchsorted(begins, done + _BATCH, "right")))
        _lay_over(
            picture, light, width, slice(first, last),
            u, v, left, top, columns, pixels, inverse, opacity, colour,
        )
        first = last
    return np.minimum(picture, 1).reshape(height, width, 3)


def _lay_over(picture, light, width, part, u, v, left, top, columns, pixels, inverse, opacity, colour) -> None:
    """Add some splats, which are in order from the nearest, behind all that is already there."""
    counts = pixels[part]
    owner = np.repeat(np.arange(len(counts), dtype=np.int32), counts)
    place = np.arange(len(owner)) - np.repeat(np.cumsum(counts) - counts, counts)
    wide = columns[part][owner]
    column, row = left[part][owner] + place % wide, top[part][owner] + place // wide
    dx = (column + 0.5 - u[part][owner]).astype(np.float32)
    dy = (row + 0.5 - v[part][owner]).astype(np.float32)
    a, b, c = inverse[part][owner].T
    distance = a * dx * dx + 2 * b * dx * dy + c * dy * dy
    near = distance < _REACH**2
    owner, pixel = owner[near], (row * width + column)[near]
    alpha = opacity[part][owner] * np.exp(-0.5 * distance[near])
    keep = (alpha > 1 / 255 / 4) & (light[pixel] > 1e-4)
    owner, pixel, alpha = owner[keep], pixel[keep], np.minimum(alpha[keep], 0.9999)
    if not len(pixel):
        return
    # By pixel, and within a pixel still from the nearest.
    order = np.argsort(pixel, kind="stable")
    owner, pixel, alpha = owner[order], pixel[order], alpha[order]
    passes = np.log1p(-alpha.astype(np.float64))
    total = np.cumsum(passes)
    starts = np.flatnonzero(np.r_[True, pixel[1:] != pixel[:-1]])
    lengths = np.diff(np.r_[starts, len(pixel)])
    before = total - passes  # of all pixels so far
    through = np.exp(before - np.repeat(before[starts], lengths))
    weight = (alpha * through * light[pixel]).astype(np.float32)
    where = pixel[starts]
    for channel in range(3):
        picture[where, channel] += np.add.reduceat(weight * colour[part, channel][owner], starts)
    light[where] *= np.exp(np.add.reduceat(passes, starts)).astype(np.float32)
