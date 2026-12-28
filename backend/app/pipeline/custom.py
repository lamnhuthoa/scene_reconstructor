"""Engines that people add themselves, without changing this app.

An engine is a folder in ``engines/`` with an ``engine.toml`` that says which
program to run. The app prepares the input, runs the program, and picks up the
result. ``engines/README.md`` explains the format.

Check the engines of this computer with ``python -m app.pipeline.custom``.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import shutil
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

from ..domain.engine import RESERVED_IDS, Engine, EngineInfo
from ..domain.errors import PipelineError
from .ply import read_points
from .process import ProcessRunner
from .toolchain import venv_python
from .trainers import EXPORT_NAME, TrainingProgress, stage_dataset

logger = logging.getLogger(__name__)

MANIFEST = "engine.toml"
_ID = re.compile(r"[a-z0-9][a-z0-9_]{1,39}")
_PLACEHOLDER = re.compile(r"\{(\w+)\}")
_ALWAYS = {"python", "folder", "output"}
# What each kind receives, and what its command must mention to be of any use.
PLACEHOLDERS = {
    "scene": (_ALWAYS | {"dataset", "steps"}, {"dataset", "output"}),
    "photo": (_ALWAYS | {"photo", "triangles"}, {"photo", "output"}),
}
_TEXTS = {"id", "name", "kind", "result", "license", "homepage"}
_KNOWN = _TEXTS | {"description", "command", "needs_cuda", "non_commercial", "env"}


@dataclass(frozen=True)
class CustomEngine:
    id: str
    kind: str
    info: EngineInfo
    folder: Path
    command: list[str]
    result: str
    needs_cuda: bool = False
    env: dict[str, str] = field(default_factory=dict)

    def arguments(self, values: dict[str, object]) -> list[str]:
        """The command with its placeholders filled in. No shell is involved."""
        own = venv_python(self.folder)
        known = {
            "python": own if own.exists() else sys.executable,
            "folder": self.folder,
            **values,
        }
        return [_PLACEHOLDER.sub(lambda m: str(known[m[1]]), part) for part in self.command]

    def problem(self, device: str) -> Optional[str]:
        """Why this engine cannot run here, or ``None``."""
        if self.needs_cuda and not device.startswith("cuda"):
            return f"{self.info.name} needs an NVIDIA GPU with CUDA."
        program = self.arguments(dict.fromkeys(("dataset", "output", "photo", "steps", "triangles"), ""))[0]
        if shutil.which(program) is None:
            return f"{self.info.name}: the program {program} was not found."
        return None

    def find_result(self, output: Path) -> Path:
        path = (output / self.result).resolve()
        if not path.is_relative_to(output.resolve()) or not path.is_file():
            raise PipelineError(f"{self.info.name} did not write {self.result}.")
        return path


def read_engine(manifest: Path) -> CustomEngine:
    """Read one ``engine.toml``; a ``ValueError`` says what is wrong with it.

    The form in frontend/src/lib/engineToml.ts checks the same rules. Change both together.
    """
    with open(manifest, "rb") as handle:
        data = tomllib.load(handle)
    unknown = sorted(set(data) - _KNOWN)
    if unknown:
        raise ValueError(f"unknown entries: {', '.join(unknown)}")
    for key in sorted(_TEXTS):
        if not isinstance(data.get(key), str) or not data[key].strip():
            raise ValueError(f"{key} is missing")
    if not _ID.fullmatch(data["id"]):
        raise ValueError("id may hold 2 to 40 small letters, digits and underscores")
    if data["id"] in RESERVED_IDS:
        raise ValueError(f"the id {data['id']} belongs to a built-in engine")
    if data["kind"] not in PLACEHOLDERS:
        raise ValueError('kind must be "scene" or "photo"')
    if not data["homepage"].startswith(("https://", "http://")):
        raise ValueError("homepage must be a web address")
    command = data.get("command")
    if not isinstance(command, list) or not command or not all(isinstance(c, str) for c in command):
        raise ValueError("command must be a list of texts")
    allowed, required = PLACEHOLDERS[data["kind"]]
    used = {name for part in command for name in _PLACEHOLDER.findall(part)}
    if used - allowed:
        raise ValueError(f"unknown placeholders: {', '.join(sorted(used - allowed))}")
    if required - used:
        raise ValueError(f"command must use {', '.join(f'{{{n}}}' for n in sorted(required - used))}")
    for key in ("needs_cuda", "non_commercial"):
        if not isinstance(data.get(key, False), bool):
            raise ValueError(f"{key} must be true or false")
    env = data.get("env", {})
    if not isinstance(env, dict) or not all(isinstance(v, str) for v in env.values()):
        raise ValueError("env must hold texts")
    if not isinstance(data.get("description", ""), str):
        raise ValueError("description must be a text")
    return CustomEngine(
        id=data["id"],
        kind=data["kind"],
        info=EngineInfo(
            name=data["name"].strip()[:60],
            license=data["license"].strip()[:120],
            homepage=data["homepage"].strip(),
            non_commercial=data.get("non_commercial", False),
            description=data.get("description", "").strip()[:200],
        ),
        folder=manifest.parent.resolve(),
        command=command,
        result=data["result"],
        needs_cuda=data.get("needs_cuda", False),
        env=env,
    )


def find_engines(root: Path) -> tuple[list[CustomEngine], dict[str, str]]:
    """All usable descriptions in ``root``, and what is wrong with the others."""
    found: dict[str, CustomEngine] = {}
    problems: dict[str, str] = {}
    for manifest in sorted(root.glob(f"*/{MANIFEST}")):
        try:
            engine = read_engine(manifest)
            if engine.id in found:
                raise ValueError(f"the id {engine.id} is used twice")
            found[engine.id] = engine
        except (OSError, ValueError) as exc:
            problems[manifest.parent.name] = str(exc)
            logger.warning("Engine %s was skipped: %s", manifest.parent.name, exc)
    return list(found.values()), problems


def _environment(engine: CustomEngine) -> dict[str, str]:
    return {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", **engine.env}


class CustomTrainer:
    """The SceneTrainer for an engine of kind ``scene``."""

    def __init__(self, engine: CustomEngine, runner: ProcessRunner) -> None:
        self._engine = engine
        self._runner = runner

    async def train(self, dataset: Path, model_dir: Path, iterations: int) -> None:
        output = (model_dir / "custom").resolve()
        output.mkdir(parents=True, exist_ok=True)
        target = dataset.parent / "engine_dataset"
        staged = (await asyncio.to_thread(stage_dataset, dataset, target)).resolve()
        progress = TrainingProgress(iterations)
        await self._runner.run(
            self._engine.arguments({"dataset": staged, "output": output, "steps": iterations}),
            f"{self._engine.info.name} training",
            cwd=self._engine.folder,
            env=_environment(self._engine),
            on_line=progress,
        )
        progress.save(model_dir / "loss_curve.json")
        result = self._engine.find_result(output)
        try:
            names = read_points(result).dtype.names
        except ValueError as exc:
            raise PipelineError(f"{self._engine.info.name}: {exc}") from exc
        if "f_dc_0" not in names or "scale_0" not in names:
            raise PipelineError(f"{self._engine.info.name} did not write Gaussian splats.")
        target = model_dir / "scene" / EXPORT_NAME
        target.parent.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread(shutil.copy2, result, target)

    async def render_views(self, dataset: Path, model_dir: Path) -> None:
        """Custom engines only train."""


class CustomModelBuilder:
    """The ModelBuilder for an engine of kind ``photo``."""

    def __init__(self, engine: CustomEngine, runner: ProcessRunner) -> None:
        self._engine = engine
        self._runner = runner

    async def build(self, photo: Path, work: Path, triangles: int) -> Path:
        output = (work / "custom").resolve()
        output.mkdir(parents=True, exist_ok=True)
        await self._runner.run(
            self._engine.arguments(
                {"photo": photo.resolve(), "output": output, "triangles": triangles}
            ),
            f"{self._engine.info.name} model",
            cwd=self._engine.folder,
            env=_environment(self._engine),
        )
        return self._engine.find_result(output)


def as_choice(engine: CustomEngine, device: str) -> Engine:
    return Engine(engine.id, engine.problem(device), engine.info)


def _main() -> int:
    from .toolchain import AI_PIPELINE_DIR, ENGINES_DIR, detect_device

    logger.disabled = True
    engines, problems = find_engines(ENGINES_DIR)
    device = detect_device(venv_python(AI_PIPELINE_DIR / "3dgrut"))
    print(f"Looking in {ENGINES_DIR}")
    for engine in engines:
        print(f"  {engine.id}: {engine.problem(device) or 'ready'} (licence: {engine.info.license})")
    for name, problem in problems.items():
        print(f"  {name}: not usable, {problem}")
    if not engines and not problems:
        print("  No engines yet. See engines/README.md.")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(_main())
