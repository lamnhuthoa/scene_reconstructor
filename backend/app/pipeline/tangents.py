"""Keep the fine shape of a detailed surface as a normal map for a simple one."""

from __future__ import annotations

import numpy as np


def corner_tangents(points, normals, faces, uvs) -> np.ndarray:
    """For each corner, the direction in which U grows, and the side of V.

    glTF wants (x, y, z, w): the second axis of the picture is ``cross(normal, xyz) * w``.
    It points to the top of the picture, where V is 0.
    """
    corner, flat = points[faces], uvs[faces]
    side, other = corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0]
    du, dv = (flat[:, 1] - flat[:, 0]).T
    eu, ev = (flat[:, 2] - flat[:, 0]).T
    # Without dividing by the area, larger triangles count more.
    turn = np.sign(du * ev - dv * eu)[:, None]
    along = (side * ev[:, None] - other * dv[:, None]) * turn
    down = (other * du[:, None] - side * eu[:, None]) * turn
    tangent, bottom = np.zeros_like(points), np.zeros_like(points)
    for index in range(3):
        np.add.at(tangent, faces[:, index], along)
        np.add.at(bottom, faces[:, index], down)
    tangent -= normals * np.einsum("ij,ij->i", tangent, normals)[:, None]
    length = np.linalg.norm(tangent, axis=1, keepdims=True)
    # Any direction will do where the picture has no area.
    spare = np.cross(normals, np.where(np.abs(normals[:, :1]) < 0.9, [[1.0, 0, 0]], [[0, 1.0, 0]]))
    spare /= np.linalg.norm(spare, axis=1, keepdims=True) + 1e-12
    tangent = np.where(length > 1e-12, tangent / (length + 1e-30), spare)
    hand = np.einsum("ij,ij->i", np.cross(normals, tangent), -bottom)
    return np.hstack([tangent, np.where(hand < 0, -1.0, 1.0)[:, None]])


def to_normal_map(fine: np.ndarray, normals: np.ndarray, tangents: np.ndarray) -> np.ndarray:
    """Colours (0 to 1) that turn the directions ``normals`` into ``fine``."""
    length = np.linalg.norm(normals, axis=1, keepdims=True) + 1e-12
    normals = normals / length
    along = tangents[:, :3] - normals * np.einsum("ij,ij->i", tangents[:, :3], normals)[:, None]
    along /= np.linalg.norm(along, axis=1, keepdims=True) + 1e-12
    across = np.cross(normals, along) * np.sign(tangents[:, 3:])
    local = np.stack([np.einsum("ij,ij->i", fine, axis) for axis in (along, across, normals)], 1)
    # A detail that looks away from the simple surface cannot be shown on it.
    local[:, 2] = np.maximum(local[:, 2], 0.25)
    local /= np.linalg.norm(local, axis=1, keepdims=True) + 1e-12
    return local * 0.5 + 0.5
