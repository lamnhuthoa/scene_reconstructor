"""Build a mesh from a single photo with an AI model.

Each model lives in its own folder and virtual environment. It guesses the
sides the photo does not show, unlike the trainers, which only use what the
photos contain.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from ..domain.engine import INFO, PhotoModel
from ..domain.errors import PipelineError
from .process import ProcessRunner
from .toolchain import TRIPOSR_SCRIPT, venv_python

FOLDERS = {
    PhotoModel.TRIPOSR: "triposr",
    PhotoModel.SF3D: "stable-fast-3d",
    PhotoModel.TRIPOSG: "triposg",
}
SCRIPTS = {
    PhotoModel.TRIPOSR: "run.py",
    PhotoModel.SF3D: "run.py",
    PhotoModel.TRIPOSG: "scripts/inference_triposg.py",
}


def missing_reason(model: PhotoModel, folder: Path, has_card: bool) -> Optional[str]:
    """Why ``model`` cannot run here, or ``None`` when it can."""
    if not (folder / SCRIPTS[model]).exists() or not venv_python(folder).exists():
        return f"Not installed in {folder}. See docs/setup.md."
    if model == PhotoModel.TRIPOSG and not has_card:
        return "Needs an NVIDIA GPU with 8 GB of memory."
    return None


def build_command(
    model: PhotoModel, folder: Path, photo: Path, work: Path, triangles: int
) -> tuple[list[str], Path]:
    """The command that turns ``photo`` into a GLB, and where it writes it."""
    python = str(venv_python(folder))
    if model == PhotoModel.TRIPOSG:
        output = work / "mesh.glb"
        return [
            python, "-m", "scripts.inference_triposg",
            "--image-input", str(photo),
            "--output-path", str(output),
            "--faces", str(triangles),
        ], output
    script = str(TRIPOSR_SCRIPT) if model == PhotoModel.TRIPOSR else "run.py"
    command = [python, script, str(photo), "--output-dir", str(work)]
    if model == PhotoModel.TRIPOSR:
        command += ["--model-save-format", "glb"]
    else:
        # A closed triangle mesh has about half as many corners as triangles.
        command += ["--remesh_option", "triangle", "--target_vertex_count", str(triangles // 2)]
    # Both scripts number their results, starting at 0.
    return command, work / "0" / "mesh.glb"


class ScriptModelBuilder:
    """The ModelBuilder that runs a project's own command line script."""

    def __init__(
        self, model: PhotoModel, folder: Path, runner: ProcessRunner, environment: dict[str, str]
    ) -> None:
        self._model = model
        self._folder = folder
        self._runner = runner
        self._environment = environment

    async def build(self, photo: Path, work: Path, triangles: int) -> Path:
        command, output = build_command(self._model, self._folder, photo, work, triangles)
        await self._runner.run(
            command,
            f"{INFO[self._model.value].name} model",
            cwd=self._folder,
            env={**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", **self._environment},
        )
        if not output.exists():
            raise PipelineError(f"{INFO[self._model.value].name} did not write a model.")
        return output
