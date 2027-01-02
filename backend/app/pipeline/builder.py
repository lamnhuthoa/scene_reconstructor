"""The two recipes: many photos to a scene, one photo to a model.

They know the order of the steps and nothing about the tools behind them.
"""

from __future__ import annotations

import asyncio
import json
import logging
import shutil
import signal
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np

from ..domain.engine import TILT, TRIANGLES, Detail, JobOptions, PhotoModel
from ..domain.errors import JobCancelledError, PipelineError, ProgramFailedError
from ..domain.ports import Report
from . import artifacts as files
from . import hold_out
from .colmap_model import View, estimate_focus, estimate_up, first_camera, read_views
from .cutout import cut_out
from .glb import copy_glb
from .mesh import finish_triposr, splat_to_glb
from .photos import normalize_photos, prepare_photo
from .process import ProcessRunner
from .reuse import read_camera_method, save_camera_method
from .score import Score, measure_scene
from .toolbox import Toolbox, Tools
from .trainers import find_exported_ply

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BuildResult:
    device: str
    artifact_format: str
    camera_method: Optional[str] = None
    registered_views: Optional[int] = None
    device_name: Optional[str] = None
    score: Optional[Score] = None


class Builder:
    def __init__(self, toolbox: Toolbox) -> None:
        self._toolbox = toolbox

    async def build(
        self, photos: list[Path], job_dir: Path, options: JobOptions, report: Report
    ) -> BuildResult:
        # One set for the whole job: the computer may be checked again meanwhile.
        tools = self._toolbox.current
        if options.one_photo:
            return await self._build_model(tools, photos[0], job_dir, options, report)
        return await self._build_scene(tools, photos, job_dir, options, report)

    async def _build_scene(self, tools: Tools, photos, job_dir, options, report) -> BuildResult:
        workspace, output = job_dir / "workspace", job_dir / "artifacts"
        dataset, model_dir = workspace / "dataset", workspace / "model"
        output.mkdir(parents=True, exist_ok=True)
        # Fails now, not after an hour of finding cameras, when the engine is gone.
        chosen = tools.chosen_device(options.engine, options.device)
        trainer = tools.trainer(options.engine, chosen, options.engine_options)

        # They are already there when an earlier build of these photos had them.
        method = await asyncio.to_thread(read_camera_method, dataset)
        if method is None:
            await asyncio.to_thread(normalize_photos, photos, dataset)
            report("posing", "Finding where each photo was taken...")
            method = await tools.camera_solver(chosen).solve(dataset, options.camera_method)
            await asyncio.to_thread(save_camera_method, dataset, method)

        name = tools.engine_name(options.engine)
        views = await asyncio.to_thread(read_views, dataset / "sparse" / "0")
        held = hold_out.choose(views) if options.measure else []
        used = f" on {len(views) - len(held)} of {len(photos)} photos" if views else ""
        report("training", f"Training with {name} for {options.iterations:,} steps{used}...")
        try:
            training = dataset
            if held:
                training = workspace / "training_dataset"
                await asyncio.to_thread(shutil.rmtree, training, True)
                await asyncio.to_thread(hold_out.without, dataset, {v.name for v in held}, training)
            elif options.measure:
                logger.warning(
                    "Only %d photos were placed, and measuring needs %d. All were used for the training.",
                    len(views), hold_out.FEWEST,
                )
            said = await trainer.train(training, model_dir, options.iterations)
        finally:
            await asyncio.to_thread(_remove_copies, workspace)

        scene = output / files.SCENE
        await asyncio.to_thread(shutil.copy2, find_exported_ply(model_dir), scene)
        curve = model_dir / files.LOSS_CURVE
        if curve.exists():
            shutil.copy2(curve, output / files.LOSS_CURVE)

        # The scene is usable from here on, so later steps may fail.
        score = None
        if held:
            # Before the background goes, which is in the photos too.
            report("training", f"Comparing the scene with the {len(held)} photos it has not seen...")
            score = await self._optional("Measuring", measure_scene(self._toolbox.runner, job_dir))
        if options.cutout:
            report("training", "Removing the background...")
            await self._optional("Background removal", self._cut_out(tools, scene, dataset))
        report("training", "Rendering the photo positions...")
        await self._optional("Rendering views", trainer.render_views(dataset, model_dir))
        await asyncio.to_thread(files.copy_renders, model_dir, output)

        up = estimate_up(views)
        used = tools.used_device(options.engine, said or chosen)
        await asyncio.to_thread(
            files.write_manifest,
            output,
            up=up,
            engine=options.engine,
            iterations=options.iterations,
            views=len(views) or len(photos),
            device=used.id,
        )
        await self._optional("Finding the front", asyncio.to_thread(_add_front, job_dir, views))
        report("training", "Making the GLB model...")
        await self._optional(
            "GLB export", export_model(self._toolbox.runner, job_dir, options.detail)
        )
        return BuildResult(
            used.id, "gaussian_ply", method, len(views) or len(photos), tools.name_of(used), score
        )

    async def _cut_out(self, tools: Tools, scene: Path, dataset: Path) -> None:
        if tools.segmenter is None:
            raise PipelineError("rembg is not installed.")
        await asyncio.to_thread(
            cut_out, scene, dataset, tools.segmenter, self._toolbox.runner.check_cancelled
        )

    async def _optional(self, step: str, work):
        """Run a step the result can do without, and return what it found."""
        try:
            self._toolbox.runner.check_cancelled()
        except PipelineError:  # cancelled, or the server stops
            work.close()
            raise
        try:
            return await work
        except JobCancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - the scene itself is fine
            logger.warning("%s failed and was skipped: %s", step, exc)

    async def _build_model(self, tools: Tools, photo, job_dir, options, report) -> BuildResult:
        work = (job_dir / "workspace" / "object").resolve()
        output = job_dir / "artifacts"
        await asyncio.to_thread(shutil.rmtree, work, True)
        work.mkdir(parents=True)
        output.mkdir(parents=True, exist_ok=True)

        prepared = work / "photo.png"
        await asyncio.to_thread(prepare_photo, photo, prepared)
        report("training", f"Building the model with {tools.engine_name(options.engine)}...")
        triangles = TRIANGLES[options.detail]
        chosen = tools.chosen_device(options.engine, options.device)
        builder = tools.model_builder(options.engine, chosen, options.engine_options)
        built = await builder.build(prepared, work, triangles)
        if options.engine == PhotoModel.TRIPOSR:
            report("training", "Painting the model...")
            await asyncio.to_thread(
                finish_triposr, built, output / files.MODEL, options.detail, TILT[options.photo_angle]
            )
        else:
            await asyncio.to_thread(copy_glb, built, output / files.MODEL)
        used = tools.used_device(options.engine, chosen)
        return BuildResult(used.id, "glb", device_name=tools.name_of(used))


def _remove_copies(workspace: Path) -> None:
    """Trainers that may change their input get a copy, as large as all the photos."""
    for copy in workspace.glob("*_dataset"):
        shutil.rmtree(copy, ignore_errors=True)


def _add_front(job_dir: Path, views: list[View]) -> None:
    """Note in the manifest from which side the first photo shows the scene.

    That is usually the front, so the viewer starts there. It is a direction at
    right angles to up, and is left out when there is none.
    """
    manifest, camera, focus = files.read_manifest(job_dir), first_camera(views), estimate_focus(views)
    if manifest is None or camera is None:
        return
    viewer = manifest["viewer"]
    if not (focus or viewer["sceneBounds"]):
        return
    away = camera - (focus[0] if focus else np.array(viewer["sceneBounds"]["center"]))
    up = np.array(viewer["up"] or viewer["cameraUp"])
    flat = away - up * (away @ up)
    length = np.linalg.norm(flat)
    if length <= 0.05 * np.linalg.norm(away):  # taken from straight above
        return
    viewer["front"] = [round(float(value), 5) for value in flat / length]
    path = job_dir / "artifacts" / files.MANIFEST
    path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")


async def export_model(runner: ProcessRunner, job_dir: Path, detail: Detail) -> None:
    """Make or replace the GLB of a finished scene.

    This takes minutes, and only a process of its own can be stopped meanwhile.
    """
    command = [sys.executable, "-m", __name__, str(job_dir.resolve()), detail.value]
    try:
        await runner.run(command, "GLB export", cwd=Path(__file__).resolve().parents[2])
    except ProgramFailedError as exc:
        raise PipelineError(exc.said.rpartition("\n")[2] or str(exc)) from exc


def make_model(job_dir: Path, detail: Detail) -> None:
    """The work of ``export_model``."""
    scene = job_dir / "artifacts" / files.SCENE
    views = read_views(job_dir / "workspace" / "dataset" / "sparse" / "0")
    target = job_dir / "artifacts" / files.MODEL
    splat_to_glb(
        scene, target, estimate_up(views), detail, estimate_focus(views), first_camera(views),
        (views, job_dir / "workspace" / "dataset" / "images"),
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    # An exit also ends the program that lays out the texture.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    try:
        make_model(Path(sys.argv[1]), Detail(sys.argv[2]))
    except PipelineError as exc:
        sys.exit(str(exc))
