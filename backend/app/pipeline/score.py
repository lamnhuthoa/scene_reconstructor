"""Measure a scene with the photos that were kept out of its training.

The scene is drawn from the place of each of these photos and compared with it:
PSNR for the error of the single pixels, and SSIM for the structure around them.
"""

from __future__ import annotations

import json
import logging
import shutil
import signal
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np
from PIL import Image
from skimage.metrics import structural_similarity

from ..domain.errors import PipelineError, ProgramFailedError
from . import artifacts as files
from . import hold_out
from .colmap_model import read_views
from .ply import read_points
from .process import ProcessRunner
from .splat_render import Splats, draw

logger = logging.getLogger(__name__)

# Larger pictures take longer and hardly change which scene is better.
LONGEST_SIDE = 1200


@dataclass(frozen=True)
class Score:
    psnr: float
    ssim: float
    photos: int


def compare(drawn: np.ndarray, photo: np.ndarray) -> tuple[float, float]:
    """PSNR in decibels and SSIM of two pictures with values from 0 to 1."""
    error = float(np.mean((drawn.astype(np.float64) - photo) ** 2))
    psnr = -10 * np.log10(max(error, 1e-10))
    # The settings of the paper that introduced SSIM, which the others use too.
    ssim = structural_similarity(
        drawn, photo, data_range=1.0, channel_axis=2,
        gaussian_weights=True, sigma=1.5, use_sample_covariance=False,
    )
    return float(psnr), float(ssim)


def measure(job_dir: Path) -> Score:
    """Write ``score.json`` and both pictures of each photo into the artifacts of the job."""
    dataset, output = job_dir / "workspace" / "dataset", job_dir / "artifacts"
    views = read_views(dataset / "sparse" / "0")
    held = hold_out.choose(views)
    if not held:
        raise PipelineError("There are too few photos to measure the scene.")
    try:
        splats = Splats.from_points(read_points(output / files.SCENE))
    except ValueError as exc:
        raise PipelineError(f"The scene cannot be drawn: {exc}") from exc
    pictures = output / files.SCORE_PICTURES
    shutil.rmtree(pictures, ignore_errors=True)
    pictures.mkdir()
    rows = []
    for number, view in enumerate(held):
        with Image.open(dataset / "images" / view.name) as image:
            scale = min(1.0, LONGEST_SIDE / max(image.size))
            size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
            # Every pixel becomes the average of those it covers.
            photo = image.convert("RGB").resize(size, Image.Resampling.BOX)
        drawn = draw(splats, view, size)
        psnr, ssim = compare(drawn, np.asarray(photo, np.float32) / 255)
        names = {kind: f"{files.SCORE_PICTURES}/{number:03d}_{kind}.jpg" for kind in ("scene", "photo")}
        Image.fromarray((drawn * 255 + 0.5).astype(np.uint8)).save(output / names["scene"], quality=90)
        photo.save(output / names["photo"], quality=90)
        rows.append({"name": view.name, "psnr": round(psnr, 3), "ssim": round(ssim, 4), **names})
        logger.info("Measured photo %d of %d: PSNR %.2f, SSIM %.3f", number + 1, len(held), psnr, ssim)
    score = Score(
        round(float(np.mean([row["psnr"] for row in rows])), 3),
        round(float(np.mean([row["ssim"] for row in rows])), 4),
        len(rows),
    )
    # Written last, so it also says that everything is there.
    (output / files.SCORE).write_text(json.dumps({
        "schema_version": 1, "psnr": score.psnr, "ssim": score.ssim,
        "trained_on": len(views) - len(held), "photos": rows,
    }, indent=2), encoding="utf-8")
    return score


def read_score(job_dir: Path) -> Optional[Score]:
    try:
        data = json.loads((job_dir / "artifacts" / files.SCORE).read_text(encoding="utf-8"))
        return Score(float(data["psnr"]), float(data["ssim"]), len(data["photos"]))
    except (OSError, ValueError, KeyError, TypeError):
        return None


async def measure_scene(runner: ProcessRunner, job_dir: Path) -> Optional[Score]:
    """Like ``measure``, in a process of its own: it takes minutes and much memory."""
    command = [sys.executable, "-m", __name__, str(job_dir.resolve())]
    try:
        await runner.run(command, "Measuring", cwd=Path(__file__).resolve().parents[2])
    except ProgramFailedError as exc:
        raise PipelineError(exc.said.rpartition("\n")[2] or str(exc)) from exc
    return read_score(job_dir)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    try:
        measure(Path(sys.argv[1]))
    except PipelineError as exc:
        sys.exit(str(exc))
