"""Find out what this computer can do, and build the matching parts.

This is the only place that knows every engine. People add engines as folders
in ``engines/``, see ``custom.py``. To build one in, write its class, add its id
and licence to ``domain/engine.py``, and list it here.
"""

from __future__ import annotations

import importlib.util
import logging
import os
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

from ..domain.engine import CameraMethod, Engine, PhotoModel, Trainer, refusal
from ..domain.errors import PipelineError
from ..domain.ports import CameraSolver, ModelBuilder, SceneTrainer, Segmenter
from . import custom, toolchain
from .cameras import ColmapSolver
from .cutout import RembgSegmenter
from .photo_models import FOLDERS, ScriptModelBuilder, missing_reason
from .process import ProcessRunner
from .trainers import GRUT_CONFIGS, BrushTrainer, GrutTrainer

logger = logging.getLogger(__name__)

_STARTING = "The server is still starting."


def _not_checked(kind) -> list[Engine]:
    return [Engine(member.value, _STARTING) for member in kind]


@dataclass(frozen=True)
class Tools:
    """What this computer could do when it was last checked.

    Never changed, only replaced as a whole. A job keeps the one it started
    with, so checking again cannot take its engine away.
    """

    device: Optional[str] = None
    trainers: list[Engine] = field(default_factory=lambda: _not_checked(Trainer))
    camera_methods: list[Engine] = field(default_factory=lambda: _not_checked(CameraMethod))
    photo_models: list[Engine] = field(default_factory=lambda: _not_checked(PhotoModel))
    segmenter: Optional[Segmenter] = None
    # Folder name and message of each engine.toml that could not be used.
    engine_problems: dict[str, str] = field(default_factory=dict)
    solver: Optional[Callable[[], CameraSolver]] = None
    parts: dict[str, Callable[[], object]] = field(default_factory=dict)

    @property
    def engines(self) -> list[Engine]:
        return [*self.trainers, *self.photo_models]

    @property
    def ready(self) -> bool:
        return any(engine.available for engine in self.engines)

    @property
    def problem(self) -> Optional[str]:
        """Why nothing can run, or ``None``."""
        return None if self.ready else self.trainers[0].reason

    def engine_name(self, engine: str) -> str:
        return next((e.info.name for e in self.engines if e.id == engine), engine)

    def camera_solver(self) -> CameraSolver:
        if self.solver is None:
            raise PipelineError("COLMAP is not installed. Scenes need it.")
        return self.solver()

    def trainer(self, engine: str) -> SceneTrainer:
        return self._part(engine, self.trainers)  # type: ignore[return-value]

    def model_builder(self, engine: str) -> ModelBuilder:
        return self._part(engine, self.photo_models)  # type: ignore[return-value]

    def _part(self, engine: str, choices: list[Engine]) -> object:
        # A job may wait for hours. By then its engine can be gone, or be one
        # for the other number of photos.
        if problem := refusal(engine, choices):
            raise PipelineError(problem)
        return self.parts[engine]()


class Toolbox:
    def __init__(self, runner: ProcessRunner, pipeline_dir: Path = toolchain.AI_PIPELINE_DIR,
                 engines_dir: Path = toolchain.ENGINES_DIR):
        self.runner = runner
        self.pipeline_dir = pipeline_dir
        self.engines_dir = engines_dir
        # True until the first check is done.
        self.detecting = True
        self.current = Tools()
        self._checking = threading.Lock()
        self._options: dict[str, str] = {}

    @property
    def grut_dir(self) -> Path:
        return self.pipeline_dir / "3dgrut"

    def detect(self, clone_missing: bool = False) -> None:
        """Look for every tool. Takes seconds, so run it in a thread.

        Safe while jobs run: they see the old findings until all new ones are
        there. A second call waits for the first and then looks for itself,
        because something may have been installed in between.
        """
        try:
            if clone_missing:
                toolchain.clone_missing_repositories(self.pipeline_dir)
            with self._checking:
                self.current = self._look()
        finally:
            self.detecting = False

    def _look(self) -> Tools:
        device = toolchain.detect_device(toolchain.venv_python(self.grut_dir), self.current.device)
        colmap = toolchain.find_colmap(self.pipeline_dir)
        parts: dict[str, Callable[[], object]] = {}
        trainers = self._find_trainers(device, colmap, parts)
        photo_models = self._find_photo_models(device, parts)
        solver = None
        if colmap:
            use_gpu = device.startswith("cuda")
            solver = lambda: ColmapSolver(colmap, self.runner, use_gpu)  # noqa: E731
        own, problems = custom.find_engines(self.engines_dir)
        for engine in own:
            choice = custom.as_choice(engine, device)
            scene = engine.kind == "scene"
            if scene and choice.available and not colmap:
                choice = Engine(engine.id, "COLMAP is not installed. Scenes need it.", engine.info)
            (trainers if scene else photo_models).append(choice)
            if choice.available:
                part = custom.CustomTrainer if scene else custom.CustomModelBuilder
                parts[engine.id] = lambda p=part, e=engine: p(e, self.runner)
        logger.info("Device: %s. Ready engines: %s", device, ", ".join(parts) or "none")
        return Tools(
            device=device,
            trainers=trainers,
            camera_methods=self._find_camera_methods(colmap),
            photo_models=photo_models,
            segmenter=self._find_segmenter(),
            engine_problems=problems,
            solver=solver,
            parts=parts,
        )

    def _options_of(self, *command: str) -> str:
        """What a program lists as its options.

        When it does not answer, its last answer counts: a training can leave
        too little time or memory to start it.
        """
        text = toolchain.help_text(list(command))
        if text is not None:
            self._options[command[0]] = text
        return self._options.get(command[0], "")

    def _find_segmenter(self) -> Optional[Segmenter]:
        importlib.invalidate_caches()  # or a package installed since the start stays unseen
        if importlib.util.find_spec("rembg") is None:
            return None
        return self.current.segmenter or RembgSegmenter()  # the old one has its model loaded

    def _find_camera_methods(self, colmap: Optional[str]) -> list[Engine]:
        missing = None if colmap else "COLMAP is not installed."
        learned = missing
        if colmap:
            options = self._options_of(colmap, "feature_extractor", "-h")
            learned = None if "AlikedExtraction" in options else "Needs COLMAP 4 or newer."
        return [Engine(CameraMethod.SIFT.value, missing), Engine(CameraMethod.LEARNED.value, learned)]

    def _find_trainers(self, device: str, colmap: Optional[str], parts: dict) -> list[Engine]:
        no_colmap = None if colmap else "COLMAP is not installed. Scenes need it."
        grut_dir = self.grut_dir
        grut = self._grut_problem(device) or no_colmap
        brush = toolchain.find_brush()
        flag = toolchain.brush_steps_flag(self._options_of(brush, "--help")) if brush else None
        brush_problem = no_colmap
        if not brush:
            brush_problem = "Brush is not installed. Set BRUSH_PATH to its program."
        elif not flag:
            brush_problem = "This Brush version is not supported."
        if grut is None:
            for trainer, config in GRUT_CONFIGS.items():
                parts[trainer.value] = lambda config=config: GrutTrainer(
                    grut_dir, config, self.runner
                )
        if brush_problem is None:
            parts[Trainer.BRUSH.value] = lambda: BrushTrainer(brush, flag, self.runner)
        return [Engine(Trainer.GUT.value, grut), Engine(Trainer.BRUSH.value, brush_problem)]

    def _grut_problem(self, device: str) -> Optional[str]:
        if not device.startswith("cuda"):
            return "3DGRUT needs an NVIDIA GPU with CUDA."
        python = toolchain.venv_python(self.grut_dir)
        if not (self.grut_dir / "train.py").exists():
            return f"3DGRUT is not installed in {self.grut_dir}."
        if not python.exists():
            script = "install_env_uv.ps1" if os.name == "nt" else "install_env_uv.sh"
            return f"3DGRUT has no Python environment. Run {script} in {self.grut_dir}."
        return None

    def _find_photo_models(self, device: str, parts: dict) -> list[Engine]:
        found = []
        for model in PhotoModel:
            folder = self.pipeline_dir / FOLDERS[model]
            reason = missing_reason(model, folder, device)
            found.append(Engine(model.value, reason))
            if reason is None:
                parts[model.value] = lambda m=model, f=folder: ScriptModelBuilder(
                    m, f, self.runner
                )
        return found
