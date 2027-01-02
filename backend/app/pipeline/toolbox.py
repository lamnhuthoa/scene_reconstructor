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

from ..domain.device import AUTO, CPU, Device
from ..domain.engine import CameraMethod, Engine, PhotoModel, Trainer, refusal
from ..domain.engine_option import Values
from ..domain.errors import PipelineError
from ..domain.ports import CameraSolver, ModelBuilder, SceneTrainer, Segmenter
from . import custom, devices, toolchain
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

    device: Optional[str] = None  # ``cuda:0`` when 3DGRUT can use a card
    devices: tuple[Device, ...] = ()
    trainers: list[Engine] = field(default_factory=lambda: _not_checked(Trainer))
    camera_methods: list[Engine] = field(default_factory=lambda: _not_checked(CameraMethod))
    photo_models: list[Engine] = field(default_factory=lambda: _not_checked(PhotoModel))
    segmenter: Optional[Segmenter] = None
    # Folder name and message of each engine.toml that could not be used.
    engine_problems: dict[str, str] = field(default_factory=dict)
    solver: Optional[Callable[[Optional[Device]], CameraSolver]] = None
    parts: dict[str, Callable[..., object]] = field(default_factory=dict)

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

    def chosen_device(self, engine: str, device: str) -> Optional[Device]:
        """The device with this id, or ``None`` when each program chooses for itself."""
        if device == AUTO:
            return None
        allowed = next((e.devices for e in self.engines if e.id == engine), ())
        found = next((d for d in self.devices if d.id == device and d.id in allowed), None)
        if found is None:
            ready = ", ".join(allowed) or "none can be chosen"
            raise PipelineError(
                f'{self.engine_name(engine)} cannot compute on "{device}" here. Ready: {ready}.'
            )
        return found

    def used_device(self, engine: str, chosen: Optional[Device]) -> Device:
        """What to note when the engine itself did not say what it used."""
        if chosen:
            return chosen
        choice = next((e for e in self.engines if e.id == engine), None)
        if choice is None or not choice.devices:
            return Device(self.device or CPU, "")
        if choice.custom and len(choice.devices) > 1:
            return Device("unknown", "")  # only its author knows whether it took the card
        return Device(choice.devices[0], "")

    def name_of(self, device: Device) -> Optional[str]:
        known = next((d.name for d in self.devices if d.id == device.id), None)
        return device.name or known

    def camera_solver(self, device: Optional[Device] = None) -> CameraSolver:
        if self.solver is None:
            raise PipelineError("COLMAP is not installed. Scenes need it.")
        return self.solver(device)

    def trainer(
        self, engine: str, device: Optional[Device] = None, options: Optional[Values] = None
    ) -> SceneTrainer:
        return self._part(engine, self.trainers, device, options)  # type: ignore[return-value]

    def model_builder(
        self, engine: str, device: Optional[Device] = None, options: Optional[Values] = None
    ) -> ModelBuilder:
        return self._part(engine, self.photo_models, device, options)  # type: ignore[return-value]

    def _part(
        self, engine: str, choices: list[Engine], device: Optional[Device], options: Optional[Values]
    ) -> object:
        # A job may wait for hours. By then its engine can be gone, or be one
        # for the other number of photos.
        if problem := refusal(engine, choices):
            raise PipelineError(problem)
        # Only added engines have options.
        return self.parts[engine](device, options) if options else self.parts[engine](device)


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
        # The Pythons whose PyTorch was seen to use a card. Asking takes seconds.
        self._with_cuda: set[Path] = set()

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
        found = devices.find_devices(self.current.devices)
        cards = tuple(d for d in found if d.has_cuda)
        if device.startswith("cuda") and not cards:  # without nvidia-smi
            cards = tuple(d for d in self.current.devices if d.has_cuda)
            cards = cards or (Device("cuda:0", "NVIDIA graphics card"),)
            found = (*cards, *found)
        colmap = toolchain.find_colmap(self.pipeline_dir)
        parts: dict[str, Callable[..., object]] = {}
        trainers = self._find_trainers(device, found, colmap, parts)
        photo_models = self._find_photo_models(cards, parts)
        colmap_help = self._options_of(colmap, "feature_extractor", "-h") if colmap else ""
        solver = None
        if colmap:
            with_gpu = toolchain.colmap_uses_gpu(colmap_help)

            def solver(chosen: Optional[Device]) -> CameraSolver:
                on_card = chosen.has_cuda if chosen else bool(cards)
                # An unusual COLMAP does not say how it was built. Then a working 3DGRUT is a good sign.
                able = device.startswith("cuda") if with_gpu is None else with_gpu
                environment = chosen.environment if chosen else {}
                return ColmapSolver(colmap, self.runner, on_card and able, environment)

        own, problems = custom.find_engines(self.engines_dir)
        for engine in own:
            choice = custom.as_choice(engine, found)
            scene = engine.kind == "scene"
            if scene and choice.available and not colmap:
                choice = Engine(engine.id, "COLMAP is not installed. Scenes need it.", engine.info)
            (trainers if scene else photo_models).append(choice)
            if choice.available:
                part = custom.CustomTrainer if scene else custom.CustomModelBuilder
                parts[engine.id] = lambda chosen, options=None, p=part, e=engine: p(
                    e, self.runner, chosen.environment if chosen else {}, options
                )
        logger.info(
            "Devices: %s. Ready engines: %s",
            ", ".join(f"{d.id} ({d.name})" for d in found), ", ".join(parts) or "none",
        )
        return Tools(
            device=device,
            devices=found,
            trainers=trainers,
            camera_methods=self._find_camera_methods(colmap, colmap_help),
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

    @staticmethod
    def _find_camera_methods(colmap: Optional[str], options: str) -> list[Engine]:
        missing = None if colmap else "COLMAP is not installed."
        learned = missing
        if colmap:
            learned = None if "AlikedExtraction" in options else "Needs COLMAP 4 or newer."
        return [Engine(CameraMethod.SIFT.value, missing), Engine(CameraMethod.LEARNED.value, learned)]

    def _find_trainers(
        self, device: str, found: tuple[Device, ...], colmap: Optional[str], parts: dict
    ) -> list[Engine]:
        no_colmap = None if colmap else "COLMAP is not installed. Scenes need it."
        grut_dir = self.grut_dir
        cards = tuple(d.id for d in found if d.has_cuda)
        grut = self._grut_problem(device, bool(cards)) or no_colmap
        brush = toolchain.find_brush()
        flag = toolchain.brush_steps_flag(self._options_of(brush, "--help")) if brush else None
        brush_devices = devices.brush_choices(found)
        brush_problem = no_colmap
        if not brush:
            brush_problem = "Brush is not installed. Set BRUSH_PATH to its program."
        elif not flag:
            brush_problem = "This Brush version is not supported."
        if grut is None:
            for trainer, config in GRUT_CONFIGS.items():
                parts[trainer.value] = lambda chosen, config=config: GrutTrainer(
                    grut_dir, config, self.runner, chosen.environment if chosen else {}
                )
        if brush_problem is None:
            parts[Trainer.BRUSH.value] = lambda chosen: BrushTrainer(
                brush, flag, self.runner, chosen, brush_devices.get(chosen.id, {}) if chosen else {}
            )
        return [
            Engine(Trainer.GUT.value, grut, devices=cards),
            Engine(Trainer.BRUSH.value, brush_problem, devices=tuple(brush_devices)),
        ]

    def _grut_problem(self, device: str, has_card: bool) -> Optional[str]:
        if not has_card:
            return "3DGRUT needs an NVIDIA GPU with CUDA."
        python = toolchain.venv_python(self.grut_dir)
        if not (self.grut_dir / "train.py").exists():
            return f"3DGRUT is not installed in {self.grut_dir}."
        if not python.exists():
            script = "install_env_uv.ps1" if os.name == "nt" else "install_env_uv.sh"
            return f"3DGRUT has no Python environment. Run {script} in {self.grut_dir}."
        if not device.startswith("cuda"):
            return "The PyTorch of 3DGRUT cannot use the NVIDIA card. Its log line says more."
        return None

    def _uses_card(self, python: Path) -> bool:
        if python not in self._with_cuda and toolchain.ask_torch(python):
            self._with_cuda.add(python)
        return python in self._with_cuda

    def _find_photo_models(self, cards: tuple[Device, ...], parts: dict) -> list[Engine]:
        found = []
        for model in PhotoModel:
            folder = self.pipeline_dir / FOLDERS[model]
            reason = missing_reason(model, folder, bool(cards))
            usable: tuple[str, ...] = ()
            if reason is None:
                # Its own PyTorch may be one for the processor, and would then use that without a word.
                if cards and self._uses_card(toolchain.venv_python(folder)):
                    usable = tuple(card.id for card in cards)
                if model != PhotoModel.TRIPOSG:
                    usable = (*usable, CPU)
                parts[model.value] = lambda chosen, m=model, f=folder: ScriptModelBuilder(
                    m, f, self.runner, chosen.environment if chosen else {}
                )
            found.append(Engine(model.value, reason, devices=usable))
        return found
