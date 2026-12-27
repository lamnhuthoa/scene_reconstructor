"""Read the parts of a binary COLMAP model this app needs."""

from __future__ import annotations

import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np

# Model id: number of parameters. Undistorted datasets use the first two.
_PARAMETER_COUNT = {0: 3, 1: 4, 2: 4, 3: 5, 4: 8, 5: 8, 6: 12, 7: 5, 8: 4, 9: 5, 10: 12}


@dataclass(frozen=True)
class View:
    """One photo and the camera that took it."""

    name: str
    rotation: np.ndarray  # world to camera, 3x3
    translation: np.ndarray
    size: tuple[int, int]
    focal: tuple[float, float]
    center: tuple[float, float]

    def project(self, points: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Pixel positions of world points, and their depth."""
        local = points @ self.rotation.T + self.translation
        depth = local[:, 2]
        safe = np.where(np.abs(depth) < 1e-9, 1e-9, depth)
        x = self.focal[0] * local[:, 0] / safe + self.center[0]
        y = self.focal[1] * local[:, 1] / safe + self.center[1]
        return np.stack([x, y], 1), depth


def rotations(quaternions: np.ndarray) -> np.ndarray:
    """Rotation matrices from unit (w, x, y, z) quaternions."""
    w, x, y, z = quaternions.T
    return np.stack([
        1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
        2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
        2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
    ], 1).reshape(-1, 3, 3)


def _read_cameras(path: Path) -> dict[int, tuple]:
    data = path.read_bytes()
    count, position, cameras = struct.unpack_from("<Q", data)[0], 8, {}
    for _ in range(count):
        camera_id, model, width, height = struct.unpack_from("<IiQQ", data, position)
        position += 24
        length = _PARAMETER_COUNT[model]
        values = struct.unpack_from(f"<{length}d", data, position)
        position += 8 * length
        if model in (0, 2, 3, 8, 9):  # one focal length
            focal, center = (values[0], values[0]), values[1:3]
        else:
            focal, center = values[0:2], values[2:4]
        cameras[camera_id] = ((width, height), focal, center)
    return cameras


def read_views(model_dir: Path) -> list[View]:
    """Every registered photo of the model; empty if it cannot be read."""
    try:
        cameras = _read_cameras(model_dir / "cameras.bin")
        data = (model_dir / "images.bin").read_bytes()
        count, position, views = struct.unpack_from("<Q", data)[0], 8, []
        for _ in range(count):
            pose = struct.unpack_from("<7d", data, position + 4)
            camera_id = struct.unpack_from("<I", data, position + 60)[0]
            position += 64
            end = data.index(b"\0", position)
            name = data[position:end].decode("utf-8", "replace")
            position = end + 1
            position += 8 + 24 * struct.unpack_from("<Q", data, position)[0]
            turn = np.array(pose[:4]) / np.linalg.norm(pose[:4])
            size, focal, center = cameras[camera_id]
            views.append(
                View(name, rotations(turn[None])[0], np.array(pose[4:]), size, focal, center)
            )
        return views
    except (OSError, KeyError, ValueError, struct.error):
        return []


def estimate_up(views: list[View]) -> Optional[np.ndarray]:
    """The average "up" of the cameras.

    People hold cameras upright, so this is close to the real up direction.
    Returns ``None`` when the cameras disagree, for example when they all look
    straight down.
    """
    if not views:
        return None
    # The second row of the rotation is the camera's Y axis, which points down.
    total = -np.sum([view.rotation[1] for view in views], 0)
    length = float(np.linalg.norm(total))
    return total / length if length > 0.5 * len(views) else None
