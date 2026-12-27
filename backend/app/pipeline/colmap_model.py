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
    """The direction that is up in the scene.

    People tilt a camera up and down but keep it level sideways, so up is the
    direction at right angles to the horizontal axes of all cameras. If the
    photos are too alike for that, the average "up" of the cameras is used,
    which leans when they look down from one side.

    Returns ``None`` when the cameras disagree about which way is up. Photos
    stored on their side are recognised if enough of them surround the scene.
    """
    if not views:
        return None
    # The second row of the rotation is the camera's Y axis, which points down.
    total = -np.sum([view.rotation[1] for view in views], 0)
    length = float(np.linalg.norm(total))
    average = total / length if length > 0.5 * len(views) else None
    sideways = np.array([view.rotation[0] for view in views])
    spread, axes = np.linalg.eigh(sideways.T @ sideways / len(views))
    clear = spread[1] > 0.02 and spread[0] < 0.1 * spread[1]
    if clear and average is not None:
        level = axes[:, 0] * (1 if axes[:, 0] @ average > 0 else -1)
        return level if level @ average > 0.5 else average
    return _up_of_mixed_photos(views) if len(views) >= 8 and not clear else average


def _up_of_mixed_photos(views: list[View]) -> Optional[np.ndarray]:
    """Up when some photos were taken upright but stored on their side.

    In each photo either the width or the height is level, so the direction is
    searched that is at right angles to one of them in every photo.
    """
    edges = np.array([view.rotation[:2] for view in views])  # view, width or height, xyz
    count = 2000
    step = np.arange(count) + 0.5
    height, turn = step / count, np.pi * (1 + 5**0.5) * step  # half a sphere
    ring = np.sqrt(1 - height**2)
    tries = np.stack([ring * np.cos(turn), ring * np.sin(turn), height], 1)
    slope = np.abs(np.einsum("vax,tx->tva", edges, tries)).min(2)
    up = tries[np.argmin(np.median(slope, 1))]
    for _ in range(5):
        level = np.abs(edges @ up).argmin(1)
        chosen = edges[np.arange(len(views)), level]
        near = np.abs(chosen @ up) < 0.35
        spread, axes = np.linalg.eigh(chosen[near].T @ chosen[near] / max(near.sum(), 1))
        up = axes[:, 0]
    if near.mean() < 0.7 or spread[1] < 0.02 or spread[0] > 0.1 * spread[1]:
        return None
    # Upright photos show up at the top; the others only say that people
    # mostly look down.
    upright = level == 0
    sign = -(edges[upright, 1] @ up).sum() - 0.5 * sum(view.rotation[2] @ up for view in views)
    return up if sign > 0 else -up


def first_camera(views: list[View]) -> Optional[np.ndarray]:
    """Where the first photo was taken from, which is usually the front."""
    if not views:
        return None
    view = min(views, key=lambda one: one.name)
    return -view.rotation.T @ view.translation


def estimate_focus(views: list[View]) -> Optional[tuple[np.ndarray, float]]:
    """The place the cameras look at together, and how far around it to keep.

    ``None`` when they do not look at one place, as in photos of a room taken
    from its middle.
    """
    if len(views) < 3:
        return None
    places = np.array([-view.rotation.T @ view.translation for view in views])
    ahead = np.array([view.rotation[2] for view in views])
    # The point closest to all lines of sight.
    across = np.eye(3) - ahead[:, :, None] * ahead[:, None, :]
    if np.linalg.cond(across.sum(0)) > 1e4:
        return None
    focus = np.linalg.solve(across.sum(0), np.einsum("nij,nj->i", across, places))
    depth = ((focus - places) * ahead).sum(1)
    beside = np.linalg.norm(np.einsum("nij,nj->ni", across, focus - places), axis=1)
    if np.mean((depth > 0) & (beside < 0.5 * depth)) < 0.8:
        return None
    return focus, float(np.median(np.linalg.norm(focus - places, axis=1))) * 0.6
