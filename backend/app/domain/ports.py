"""What the pipeline needs from its parts.

Each part is a small class behind one of these interfaces, so a new trainer or
camera solver is one new class and one line in ``pipeline/toolbox.py``.
"""

from __future__ import annotations

from pathlib import Path
from typing import Callable, Optional, Protocol

import numpy as np

from .device import Device

Report = Callable[[str, str], None]


class SceneTrainer(Protocol):
    """Trains splats from a COLMAP dataset and writes ``export_last.ply``.

    Returns what it computed on, when the program tells.
    """

    async def train(
        self, dataset: Path, model_dir: Path, iterations: int
    ) -> Optional[Device]: ...

    async def render_views(self, dataset: Path, model_dir: Path) -> None: ...


class CameraSolver(Protocol):
    """Finds camera positions; returns the method that produced them."""

    async def solve(self, dataset: Path, method: str) -> str: ...


class ModelBuilder(Protocol):
    """Builds a GLB from one prepared photo and returns where it is."""

    async def build(self, photo: Path, work: Path, triangles: int) -> Path: ...


class Segmenter(Protocol):
    """Marks the main object of a photo: a boolean mask of its pixels."""

    def mask(self, photo: Path) -> np.ndarray: ...
