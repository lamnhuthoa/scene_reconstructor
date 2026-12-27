"""Lay the triangles of a mesh out flat, so that a texture can be painted."""

from __future__ import annotations

import logging
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 240
PADDING = 4  # texels between pieces


def unwrap(points: np.ndarray, faces: np.ndarray, size: int, timeout: float = TIMEOUT_SECONDS):
    """Return the source corner of each new corner, the new faces, and UVs.

    xatlas makes the best layout but can take very long on rough surfaces and
    cannot be interrupted, so it runs in its own process with a time limit.
    """
    with tempfile.TemporaryDirectory(prefix="unwrap-") as folder:
        source, target = Path(folder, "in.npz"), Path(folder, "out.npz")
        np.savez(source, points=points, faces=faces, size=size)
        try:
            subprocess.run(
                [sys.executable, str(Path(__file__).resolve()), str(source), str(target)],
                check=True, timeout=timeout, capture_output=True,
            )
            with np.load(target) as result:
                return result["source"], result["faces"], result["uvs"]
        except (OSError, subprocess.SubprocessError) as exc:
            logger.warning("Using the simple texture layout: %s", type(exc).__name__)
    return grid_layout(faces, size)


def grid_layout(faces: np.ndarray, size: int):
    """Give each pair of triangles its own square. Quick, and always works."""
    count = len(faces)
    columns = int(np.ceil(np.sqrt((count + 1) // 2)))
    cell, gap = 1 / columns, 1.5 / size
    index = np.arange(count)
    corner = np.stack([(index // 2) % columns, (index // 2) // columns], 1) * cell
    lower = np.array([[gap, gap], [cell - 3 * gap, gap], [gap, cell - 3 * gap]])
    upper = cell - lower
    shape = np.where((index % 2 == 0)[:, None, None], lower, upper)
    uvs = (corner[:, None] + shape).reshape(-1, 2)
    return faces.reshape(-1), np.arange(count * 3).reshape(-1, 3), uvs


def _run_xatlas(points: np.ndarray, faces: np.ndarray, size: int):
    import xatlas

    atlas = xatlas.Atlas()
    atlas.add_mesh(points.astype(np.float32), faces.astype(np.uint32))
    chart, pack = xatlas.ChartOptions(), xatlas.PackOptions()
    chart.max_iterations = 1
    # Smooth surfaces would become one huge piece, which takes minutes.
    corner = points[faces]
    area = np.linalg.norm(
        np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0]), axis=1
    ).sum() / 2
    chart.max_chart_area = float(area) / 200
    pack.resolution, pack.padding = size, PADDING
    atlas.generate(chart, pack)
    return atlas[0]


if __name__ == "__main__":
    with np.load(sys.argv[1]) as given:
        old, new, coordinates = _run_xatlas(given["points"], given["faces"], int(given["size"]))
    np.savez(sys.argv[2], source=old.astype(np.int64), faces=new.astype(np.int64), uvs=coordinates)
