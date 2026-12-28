"""A small synthetic scene: a red ball in a green room, seen by a ring of cameras."""

import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))  # for the stand-in programs
from app.pipeline.ply import write_points  # noqa: E402

SIZE, FOCAL, DISTANCE, RADIUS = 200, 200.0, 4.0, 0.5
FIELDS = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
          "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]


def _sphere(count: int, radius: float) -> np.ndarray:
    i = np.arange(count) + 0.5
    up, turn = 1 - 2 * i / count, np.pi * (1 + 5**0.5) * i
    ring = np.sqrt(1 - up * up)
    return radius * np.stack([ring * np.cos(turn), up, ring * np.sin(turn)], 1)


def write_splats(path: Path, points: np.ndarray, size, colors=(0.5, 0.5, 0.5)) -> None:
    rows = np.zeros(len(points), [(name, "<f4") for name in FIELDS])
    colors = np.broadcast_to(colors, points.shape)
    for i, axis in enumerate("xyz"):
        rows[axis] = points[:, i]
        rows[f"f_dc_{i}"] = (colors[:, i] - 0.5) / 0.28209479
        rows[f"scale_{i}"] = np.log(size)
    rows["opacity"], rows["rot_0"] = 5, 1
    write_points(path, rows)


def write_ply(path: Path, ball: int = 4000, room: int = 3000) -> None:
    points = np.concatenate([_sphere(ball, RADIUS), _sphere(room, 8.0)])
    in_ball = np.arange(len(points)) < ball
    colors = np.where(in_ball[:, None], [0.9, 0.1, 0.1], [0.1, 0.9, 0.1])
    write_splats(path, points, np.where(in_ball, 0.025, 0.2), colors)


def write_dataset(dataset: Path, views: int = 12) -> None:
    """COLMAP model with world Y pointing down, as COLMAP usually has it."""
    model, images = dataset / "sparse" / "0", dataset / "images"
    model.mkdir(parents=True, exist_ok=True)
    images.mkdir(exist_ok=True)
    (model / "points3D.bin").write_bytes(struct.pack("<Q", 0))
    (model / "cameras.bin").write_bytes(
        struct.pack("<QIiQQ4d", 1, 1, 1, SIZE, SIZE, FOCAL, FOCAL, SIZE / 2, SIZE / 2)
    )
    data = struct.pack("<Q", views)
    row, column = np.mgrid[:SIZE, :SIZE]
    edge = FOCAL * RADIUS / np.sqrt(DISTANCE**2 - RADIUS**2)
    disc = np.hypot(row - SIZE / 2, column - SIZE / 2) < edge
    picture = np.where(disc[..., None], [230, 25, 25], [25, 230, 25]).astype(np.uint8)
    for i in range(views):
        half = np.pi * i / views  # half the turn around the Y axis
        name = f"view_{i:03d}.png"
        data += struct.pack("<I4d3dI", i + 1, np.cos(half), 0, np.sin(half), 0, 0, 0, DISTANCE, 1)
        data += name.encode() + b"\0" + struct.pack("<Q2dq", 1, 0.0, 0.0, -1)
        Image.fromarray(picture).save(images / name)
    (model / "images.bin").write_bytes(data)


async def quick_glb(_runner, job_dir: Path, _detail) -> None:
    """Stands in for the GLB export, which takes seconds and has its own tests."""
    (job_dir / "artifacts" / "model.glb").write_bytes(b"glTF")


class RedSegmenter:
    def mask(self, photo: Path) -> np.ndarray:
        return np.asarray(Image.open(photo).convert("RGB"))[..., 0] > 128
