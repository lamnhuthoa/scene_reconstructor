"""Check and copy the GLB file of a photo model."""

from __future__ import annotations

from pathlib import Path

from ..domain.errors import PipelineError


def copy_glb(source: Path, target: Path) -> None:
    data = source.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise PipelineError("The model file is not a GLB file.")
    if int.from_bytes(data[8:12], "little") != len(data):
        raise PipelineError("The model file is damaged.")
    target.write_bytes(data)
