"""Keep some photos out of a training, to see afterwards how well the scene predicts them.

Engines are not asked to leave photos out. They get a dataset without them, so
every engine is measured on the same photos, and none has to support it.
"""

from __future__ import annotations

import struct
from pathlib import Path

import numpy as np

from .colmap_model import View
from .reuse import link_or_copy

EVERY = 8  # as in the papers about 3D Gaussian Splatting
FEWEST = 12  # with fewer photos, one less already makes the scene much worse
_MARK = np.dtype([("x", "<f8"), ("y", "<f8"), ("point", "<i8")])
_POINT = struct.Struct("<Q3d3BdQ")


def choose(views: list[View]) -> list[View]:
    """The photos to keep out: every eighth, or none when there are too few."""
    ordered = sorted(views, key=lambda view: view.name)
    return ordered[::EVERY] if len(ordered) >= FEWEST else []


def without(dataset: Path, held: set[str], target: Path) -> Path:
    """A copy of ``dataset`` at ``target``, which must not exist, without these photos."""
    source, model = dataset / "sparse" / "0", target / "sparse" / "0"
    (target / "images").mkdir(parents=True)
    model.mkdir(parents=True)
    for photo in (dataset / "images").iterdir():
        if photo.is_file() and photo.name not in held:
            link_or_copy(photo, target / "images" / photo.name)
    images, kept = _images((source / "images.bin").read_bytes(), held)
    points, left = _points((source / "points3D.bin").read_bytes(), kept)
    for _, marks, _ in images:
        marks["point"][~np.isin(marks["point"], left)] = -1
    # COLMAP 4 also writes rigs.bin and frames.bin, which list every photo. Readers make
    # them up when they are missing, as for the models of older versions.
    (model / "cameras.bin").write_bytes((source / "cameras.bin").read_bytes())
    (model / "images.bin").write_bytes(
        struct.pack("<Q", len(images))
        + b"".join(head + struct.pack("<Q", len(marks)) + marks.tobytes() for head, marks, _ in images)
    )
    (model / "points3D.bin").write_bytes(struct.pack("<Q", len(points)) + b"".join(points))
    return target


def _images(data: bytes, held: set[str]) -> tuple[list[tuple[bytes, np.ndarray, int]], np.ndarray]:
    """The photos that stay: the bytes before their marks, the marks, and the number of the photo."""
    found, position = [], 8
    for _ in range(struct.unpack_from("<Q", data)[0]):
        end = data.index(b"\0", position + 64) + 1
        count = struct.unpack_from("<Q", data, end)[0]
        name = data[position + 64 : end - 1].decode("utf-8", "replace")
        if name not in held:
            marks = np.frombuffer(data, _MARK, count, end + 8).copy()
            found.append((data[position:end], marks, struct.unpack_from("<I", data, position)[0]))
        position = end + 8 + count * _MARK.itemsize
    return found, np.array([number for _, _, number in found], "<i4")


def _points(data: bytes, kept: np.ndarray) -> tuple[list[bytes], np.ndarray]:
    """The points that at least two of the remaining photos show, and their numbers."""
    photos, found, numbers, position = set(kept.tolist()), [], [], 8
    for _ in range(struct.unpack_from("<Q", data)[0]):
        number, *values, length = _POINT.unpack_from(data, position)
        position += _POINT.size
        track = struct.unpack_from(f"<{2 * length}i", data, position)
        position += 8 * length
        pairs = [pair for pair in zip(track[::2], track[1::2], strict=True) if pair[0] in photos]
        if len(pairs) >= 2:
            flat = [value for pair in pairs for value in pair]
            found.append(_POINT.pack(number, *values, len(pairs)) + struct.pack(f"<{len(flat)}i", *flat))
            numbers.append(number)
    return found, np.array(numbers, "<i8")
