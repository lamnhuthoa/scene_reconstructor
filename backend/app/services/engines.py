"""Interchangeable parts of the pipeline.

A job picks how camera positions are solved and what trains the splat. The
first entry of each table is the original pipeline and stays the default. The
rest are optional, and are offered only when the installed tools support them.
"""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)

SIFT = "sift"
LEARNED = "aliked_lightglue"
GLOBAL = "sift_global"
CAMERA_METHODS = (SIFT, LEARNED, GLOBAL)

GRT = "3dgrt"
GUT = "3dgut"
BRUSH = "brush"
TRAINERS = (GRT, GUT, BRUSH)

# Models that build a mesh from one photo. They guess the sides the photo does
# not show, while the trainers above only use what the photos contain.
TRIPOSR = "triposr"
SF3D = "stable_fast_3d"
TRIPOSG = "triposg"
OBJECT_ENGINES = (TRIPOSR, SF3D, TRIPOSG)

NAMES = {
    GRT: "3DGRT",
    GUT: "3DGUT",
    BRUSH: "Brush",
    TRIPOSR: "TripoSR",
    SF3D: "Stable Fast 3D",
    TRIPOSG: "TripoSG",
}

# TripoSR exports Z-up. This is the turn its own demo applies: -90 degrees
# around X, then 90 around Y, as a quaternion (x, y, z, w).
OBJECT_ROTATIONS = {TRIPOSR: (-0.5, 0.5, 0.5, 0.5)}

# Both 3DGRUT trainers come from the same install and differ only by config.
GRUT_CONFIGS = {
    GRT: "apps/colmap_3dgrt_mcmc.yaml",
    GUT: "apps/colmap_3dgut_mcmc.yaml",
}


@dataclass(frozen=True)
class Engine:
    """One selectable option; ``reason`` says why it cannot be used."""

    id: str
    reason: Optional[str] = None

    @property
    def available(self) -> bool:
        return self.reason is None


def _help_text(command: list[str]) -> str:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Could not run %s: %s", command[0], exc)
        return ""
    return result.stdout + result.stderr


def find_brush() -> Optional[str]:
    """Locate Brush from ``BRUSH_PATH``, or on PATH."""
    configured = os.environ.get("BRUSH_PATH", "").strip()
    if configured:
        return shutil.which(configured)
    return shutil.which("brush_app") or shutil.which("brush")


def brush_steps_flag(brush: str) -> Optional[str]:
    """The option that sets the training length was renamed after 0.3."""
    text = _help_text([brush, "--help"])
    for flag in ("--total-train-iters", "--total-steps"):
        if flag in text:
            return flag
    return None


def detect_camera_methods(colmap: Optional[str]) -> list[Engine]:
    if not colmap:
        return [Engine(name, "COLMAP is not installed.") for name in CAMERA_METHODS]
    learned = "AlikedExtraction" in _help_text([colmap, "feature_extractor", "-h"])
    global_mapper = "global_mapper" in _help_text([colmap, "help"])
    return [
        Engine(SIFT),
        Engine(LEARNED, None if learned else "Needs COLMAP 4 or newer."),
        Engine(GLOBAL, None if global_mapper else "Needs COLMAP 4 or newer."),
    ]


def venv_python(folder: Path) -> Path:
    """The Python of a tool that lives in its own virtual environment."""
    if os.name == "nt":
        return folder / ".venv" / "Scripts" / "python.exe"
    return folder / ".venv" / "bin" / "python"


def object_engine_dir(pipeline_dir: Path, engine: str) -> Path:
    return pipeline_dir / {TRIPOSR: "triposr", SF3D: "stable-fast-3d", TRIPOSG: "triposg"}[engine]


def detect_object_engines(pipeline_dir: Path, device: str) -> list[Engine]:
    found = []
    for name in OBJECT_ENGINES:
        folder = object_engine_dir(pipeline_dir, name)
        script = "scripts/inference_triposg.py" if name == TRIPOSG else "run.py"
        reason = None
        if not (folder / script).exists() or not venv_python(folder).exists():
            reason = f"Not installed in {folder}. See docs/setup.md."
        elif name == TRIPOSG and not device.startswith("cuda"):
            reason = "Needs an NVIDIA GPU with 8 GB of memory."
        found.append(Engine(name, reason))
    return found


def object_command(engine: str, folder: Path, image: Path, work: Path) -> tuple[list[str], Path]:
    """The command that turns ``image`` into a GLB, and where it writes it."""
    python = str(venv_python(folder))
    if engine == TRIPOSG:
        output = work / "mesh.glb"
        return [
            python, "-m", "scripts.inference_triposg",
            "--image-input", str(image),
            "--output-path", str(output),
        ], output
    command = [python, "run.py", str(image), "--output-dir", str(work)]
    if engine == TRIPOSR:
        command += ["--model-save-format", "glb"]
    # Both scripts number their results, starting at 0.
    return command, work / "0" / "mesh.glb"


def extraction_command(
    colmap: str, method: str, database: Path, images: Path, use_gpu: bool
) -> list[str]:
    command = [
        colmap, "feature_extractor",
        "--database_path", str(database),
        "--image_path", str(images),
        "--ImageReader.single_camera", "1",
        "--ImageReader.camera_model", "SIMPLE_RADIAL",
        "--FeatureExtraction.use_gpu", str(int(use_gpu)),
    ]
    if method == LEARNED:
        return [
            *command,
            "--FeatureExtraction.type", "ALIKED_N16ROT",
            "--AlikedExtraction.max_num_features", "4096",
        ]
    return [
        *command,
        "--SiftExtraction.max_num_features", "8192",
        "--FeatureExtraction.max_image_size", "3200",
    ]


def matching_command(
    colmap: str, method: str, database: Path, use_gpu: bool
) -> list[str]:
    command = [
        colmap, "exhaustive_matcher",
        "--database_path", str(database),
        "--FeatureMatching.use_gpu", str(int(use_gpu)),
    ]
    if method == LEARNED:
        return [*command, "--FeatureMatching.type", "ALIKED_LIGHTGLUE"]
    return [
        *command,
        "--FeatureMatching.guided_matching", "1",
        "--SiftMatching.max_ratio", "0.8",
    ]


def global_mapping_command(
    colmap: str, database: Path, images: Path, sparse: Path
) -> list[str]:
    return [
        colmap, "global_mapper",
        "--database_path", str(database),
        "--image_path", str(images),
        "--output_path", str(sparse),
    ]


def prepare_brush_dataset(dataset: Path, target: Path) -> Path:
    """Copy only the undistorted photos and their camera model.

    Brush looks images up by file name in the whole folder. Our dataset also
    holds the original, distorted photos under the same names.
    """
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(dataset / "images", target / "images")
    shutil.copytree(dataset / "sparse" / "0", target / "sparse" / "0")
    return target


def brush_command(
    brush: str, steps_flag: str, dataset: Path, export_dir: Path, iterations: int
) -> list[str]:
    return [
        brush, str(dataset),
        steps_flag, str(iterations),
        "--export-every", str(iterations),
        "--export-path", str(export_dir.resolve()),
        "--export-name", "export_last.ply",
    ]
