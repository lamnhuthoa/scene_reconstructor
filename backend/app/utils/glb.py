"""Copy a GLB file, optionally turning the model."""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Optional, Sequence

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
        raise RuntimeError("The model file is not a GLB file.")
    if rotation is None:
        target.write_bytes(data)
        return

    version = struct.unpack_from("<I", data, 4)[0]
    length, kind = struct.unpack_from("<II", data, 12)
    if kind != _JSON_CHUNK or 20 + length > len(data):
        raise RuntimeError("The model file is damaged.")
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
