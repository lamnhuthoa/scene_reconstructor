"""Find out what this computer can do, and build the matching parts.

This is the only place that knows every engine. People add engines as folders
in ``engines/``, see ``custom.py``. To build one in, write its class, add its id
and licence to ``domain/engine.py``, and list it here.
"""

from __future__ import annotations

import importlib.util
import logging
import os
from pathlib import Path
from typing import Callable, Optional

from ..domain.engine import CameraMethod, Engine, PhotoModel, Trainer
from ..domain.ports import CameraSolver, ModelBuilder, SceneTrainer, Segmenter
from . import custom, toolchain
from .cameras import ColmapSolver
from .cutout import RembgSegmenter
from .photo_models import FOLDERS, ScriptModelBuilder, missing_reason
from .process import ProcessRunner
from .trainers import GRUT_CONFIGS, BrushTrainer, GrutTrainer

logger = logging.getLogger(__name__)

_STARTING = "The server is still starting."


class Toolbox:
    def __init__(self, runner: ProcessRunner, pipeline_dir: Path = toolchain.AI_PIPELINE_DIR,
                 engines_dir: Path = toolchain.ENGINES_DIR):
        self.runner = runner
        self.pipeline_dir = pipeline_dir
        self.engines_dir = engines_dir
        self.detecting = True
        self.device: Optional[str] = None
        self.segmenter: Optional[Segmenter] = None
        self.trainers = [Engine(t.value, _STARTING) for t in Trainer]
        self.camera_methods = [Engine(m.value, _STARTING) for m in CameraMethod]
        self.photo_models = [Engine(m.value, _STARTING) for m in PhotoModel]
        self._colmap: Optional[str] = None
        self._parts: dict[str, Callable[[], object]] = {}

    @property
    def grut_dir(self) -> Path:
        return self.pipeline_dir / "3dgrut"

    def detect(self, clone_missing: bool = False) -> None:
        """Look for every tool. Takes seconds, so run it in a thread."""
        try:
            self._detect(clone_missing)
        finally:
            self.detecting = False

    def _detect(self, clone_missing: bool) -> None:
        if clone_missing:
            toolchain.clone_missing_repositories(self.pipeline_dir)
        self.device = toolchain.detect_device(toolchain.venv_python(self.grut_dir))
        self._colmap = toolchain.find_colmap(self.pipeline_dir)
        self._parts = {}
        self._detect_camera_methods()
        self._detect_trainers()
        self._detect_photo_models()
        self._detect_custom_engines()
        if importlib.util.find_spec("rembg") is not None:
            self.segmenter = RembgSegmenter()
        logger.info("Device: %s. Ready engines: %s", self.device, ", ".join(self._parts) or "none")

    def _detect_camera_methods(self) -> None:
        missing = None if self._colmap else "COLMAP is not installed."
        learned = missing
        if self._colmap:
            options = toolchain.help_text([self._colmap, "feature_extractor", "-h"])
            learned = None if "AlikedExtraction" in options else "Needs COLMAP 4 or newer."
        self.camera_methods = [
            Engine(CameraMethod.SIFT.value, missing),
            Engine(CameraMethod.LEARNED.value, learned),
        ]

    def _detect_trainers(self) -> None:
        no_colmap = None if self._colmap else "COLMAP is not installed. Scenes need it."
        grut = self._grut_problem() or no_colmap
        brush = toolchain.find_brush()
        flag = toolchain.brush_steps_flag(brush) if brush else None
        brush_problem = no_colmap
        if not brush:
            brush_problem = "Brush is not installed. Set BRUSH_PATH to its program."
        elif not flag:
            brush_problem = "This Brush version is not supported."
        self.trainers = [
            Engine(Trainer.GUT.value, grut),
            Engine(Trainer.BRUSH.value, brush_problem),
        ]
        if grut is None:
            for trainer, config in GRUT_CONFIGS.items():
                self._parts[trainer.value] = lambda config=config: GrutTrainer(
                    self.grut_dir, config, self.runner
                )
        if brush_problem is None:
            self._parts[Trainer.BRUSH.value] = lambda: BrushTrainer(brush, flag, self.runner)

    def _grut_problem(self) -> Optional[str]:
        if not (self.device or "").startswith("cuda"):
            return "3DGRUT needs an NVIDIA GPU with CUDA."
        python = toolchain.venv_python(self.grut_dir)
        if not (self.grut_dir / "train.py").exists():
            return f"3DGRUT is not installed in {self.grut_dir}."
        if not python.exists():
            script = "install_env_uv.ps1" if os.name == "nt" else "install_env_uv.sh"
            return f"3DGRUT has no Python environment. Run {script} in {self.grut_dir}."
        return None

    def _detect_photo_models(self) -> None:
        self.photo_models = []
        for model in PhotoModel:
            folder = self.pipeline_dir / FOLDERS[model]
            reason = missing_reason(model, folder, self.device or "")
            self.photo_models.append(Engine(model.value, reason))
            if reason is None:
                self._parts[model.value] = lambda m=model, f=folder: ScriptModelBuilder(
                    m, f, self.runner
                )

    def _detect_custom_engines(self) -> None:
        device = self.device or ""
        for engine in custom.find_engines(self.engines_dir)[0]:
            choice = custom.as_choice(engine, device)
            scene = engine.kind == "scene"
            if scene and choice.available and not self._colmap:
                choice = Engine(engine.id, "COLMAP is not installed. Scenes need it.", engine.info)
            (self.trainers if scene else self.photo_models).append(choice)
            if choice.available:
                part = custom.CustomTrainer if scene else custom.CustomModelBuilder
                self._parts[engine.id] = lambda p=part, e=engine: p(e, self.runner)

    def engine_name(self, engine: str) -> str:
        choices = (*self.trainers, *self.photo_models)
        return next((c.info.name for c in choices if c.id == engine), engine)

    @property
    def ready(self) -> bool:
        return any(engine.available for engine in (*self.trainers, *self.photo_models))

    @property
    def problem(self) -> Optional[str]:
        """Why nothing can run, or ``None`` when something can or may soon."""
        return None if self.ready or self.detecting else self.trainers[0].reason

    def camera_solver(self) -> CameraSolver:
        assert self._colmap is not None
        return ColmapSolver(
            self._colmap, self.runner, use_gpu=(self.device or "").startswith("cuda")
        )

    def trainer(self, engine: str) -> SceneTrainer:
        return self._parts[engine]()  # type: ignore[return-value]

    def model_builder(self, engine: str) -> ModelBuilder:
        return self._parts[engine]()  # type: ignore[return-value]
