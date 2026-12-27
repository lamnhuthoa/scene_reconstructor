"""Finish a GLB file made by a photo model: turn it upright, thin it out."""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Optional, Sequence

from ..domain.errors import PipelineError

_MAGIC = b"glTF"
_JSON_CHUNK = 0x4E4F534A


def copy_glb(
    source: Path, target: Path, rotation: Optional[Sequence[float]] = None
) -> None:
    """Write ``source`` to ``target``, turned by a quaternion (x, y, z, w).

    glTF is Y-up, but some models export another axis. The turn is stored as a
    parent node, so the file also stands upright in Blender and other apps.
    """
    data = source.read_bytes()
    if len(data) < 20 or data[:4] != _MAGIC:
        raise PipelineError("The model file is not a GLB file.")
    if rotation is None:
        target.write_bytes(data)
        return

    version = struct.unpack_from("<I", data, 4)[0]
    length, kind = struct.unpack_from("<II", data, 12)
    if kind != _JSON_CHUNK or 20 + length > len(data):
        raise PipelineError("The model file is damaged.")
    document = json.loads(data[20 : 20 + length])
    nodes = document.setdefault("nodes", [])
    for scene in document.get("scenes", []):
        nodes.append({"rotation": list(rotation), "children": scene.get("nodes", [])})
        scene["nodes"] = [len(nodes) - 1]

    chunk = json.dumps(document, separators=(",", ":")).encode()
    chunk += b" " * (-len(chunk) % 4)
    rest = data[20 + length :]
    header = struct.pack("<4sII", _MAGIC, version, 20 + len(chunk) + len(rest))
    target.write_bytes(
        header + struct.pack("<II", len(chunk), _JSON_CHUNK) + chunk + rest
    )


def reduce_glb(path: Path, triangles: int) -> None:
    """Lower the triangle count of a mesh that stores its colours per corner."""
    import fast_simplification
    import numpy as np
    import trimesh
    from scipy.spatial import cKDTree

    mesh = trimesh.load(path, file_type="glb", force="mesh", process=False)
    if len(mesh.faces) <= triangles or mesh.visual.kind != "vertex":
        return
    points = np.asarray(mesh.vertices, np.float32)
    colors = np.asarray(mesh.visual.vertex_colors)
    corners, faces = fast_simplification.simplify(
        points, np.asarray(mesh.faces, np.int32), target_count=triangles
    )
    _, nearest = cKDTree(points).query(corners)
    reduced = trimesh.Trimesh(corners, faces, vertex_colors=colors[nearest], process=False)
    path.write_bytes(reduced.export(file_type="glb", include_normals=True))
