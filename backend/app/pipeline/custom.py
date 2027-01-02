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
from difflib import get_close_matches
from pathlib import Path
from typing import Iterable, Optional

from ..domain.device import CPU, Device
from ..domain.engine import RESERVED_IDS, Engine, EngineInfo
from ..domain.engine_option import EngineOption, Values, as_text, resolve
from ..domain.errors import PipelineError
from .engine_options import read_options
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
# The name of the result can depend on the steps. Some trainers count them from zero.
RESULT_PLACEHOLDERS = {"scene": {"steps", "last_step"}, "photo": set()}
_BUILTIN = {"last_step"}.union(*(allowed for allowed, _ in PLACEHOLDERS.values()))
_TEXTS = {"id", "name", "kind", "result", "license", "homepage"}
_KNOWN = _TEXTS | {"description", "command", "needs_cuda", "non_commercial", "env", "options"}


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
    options: tuple[EngineOption, ...] = ()

    def arguments(self, values: dict[str, object], chosen: Optional[Values] = None) -> list[str]:
        """The command with its placeholders filled in. No shell is involved.

        ``chosen`` are values for the options of this engine. They are checked
        again, because the job may have waited while the file was changed.
        """
        try:
            own_values = resolve(self.options, chosen or {})
        except ValueError as exc:
            raise PipelineError(f"{self.info.name}: {exc}") from exc
        switches = {f"{{{o.name}}}": o for o in self.options if o.type == "switch"}
        own = venv_python(self.folder)
        known = {
            "python": own if own.exists() else sys.executable,
            "folder": self.folder,
            **values,
            **{name: as_text(value) for name, value in own_values.items()},
        }
        arguments = []
        for part in self.command:
            if switch := switches.get(part):
                arguments += [switch.flag] if own_values[switch.name] else []
            else:
                arguments.append(_PLACEHOLDER.sub(lambda m: str(known[m[1]]), part))
        return arguments

    def problem(self, has_card: bool) -> Optional[str]:
        """Why this engine cannot run here, or ``None``."""
        if self.needs_cuda and not has_card:
            return f"{self.info.name} needs an NVIDIA GPU with CUDA."
        program, *others = self.arguments(
            dict.fromkeys(("dataset", "output", "photo", "steps", "triangles"), "")
        )
        if shutil.which(program) is None:
            return f"{self.info.name}: the program {program} was not found."
        if self.command[0] == "{python}" and others and others[0].endswith(".py"):
            if not (self.folder / others[0]).is_file():
                return f"{self.info.name}: the file {others[0]} was not found in its folder."
        return None

    def find_result(self, output: Path, steps: int = 0) -> Path:
        """The file the engine wrote. Never one outside ``output``."""
        words = {"steps": steps, "last_step": steps - 1}
        result = _PLACEHOLDER.sub(lambda m: str(words[m[1]]), self.result)
        path = (output / result).resolve()
        if not path.is_relative_to(output.resolve()) or not path.is_file():
            files = sorted(p.relative_to(output).as_posix() for p in output.rglob("*") if p.is_file())
            more = f" and {len(files) - 5} more" if len(files) > 5 else ""
            wrote = f"It wrote {', '.join(files[:5])}{more}." if files else "It wrote no files."
            raise PipelineError(f"{self.info.name} did not write {result}. {wrote}")
        return path


def _words(names: Iterable[str]) -> str:
    return ", ".join(f"{{{name}}}" for name in sorted(names))


def read_engine(manifest: Path) -> CustomEngine:
    """Read one ``engine.toml``; a ``ValueError`` says what is wrong with it.

    The form in frontend/src/lib/engineToml.ts checks the same rules. Change both together.
    """
    with open(manifest, "rb") as handle:
        data = tomllib.load(handle)
    unknown = sorted(set(data) - _KNOWN)
    if unknown:
        near = [match for name in unknown for match in get_close_matches(name, _KNOWN, 1)]
        hint = f". Did you mean {' and '.join(near)}?" if near else ""
        raise ValueError(f"unknown entries: {', '.join(unknown)}{hint}")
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
    options = read_options(data.get("options", []), _BUILTIN, command)
    allowed, required = PLACEHOLDERS[data["kind"]]
    own = {option.name for option in options}
    used = {name for part in command for name in _PLACEHOLDER.findall(part)}
    if used - allowed - own:
        unknown = ", ".join(sorted(used - allowed - own))
        raise ValueError(f"unknown placeholders: {unknown}. The app fills in {_words(allowed)}.")
    if required - used:
        raise ValueError(f"command must use {_words(required - used)}")
    if late := {*_PLACEHOLDER.findall(command[0])} - {"python", "folder"}:
        raise ValueError(
            f"command starts with the program. Write {_words(late)} as entries of their own."
        )
    in_result = RESULT_PLACEHOLDERS[data["kind"]]
    if unknown := set(_PLACEHOLDER.findall(data["result"])) - in_result:
        fills = f"fills in {_words(in_result)} there" if in_result else "fills in nothing there"
        raise ValueError(f"result may not use {_words(unknown)}. The app {fills}.")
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
        options=options,
    )


def _no_manifest(folder: Path) -> str:
    """What to say about a folder without a description, with the file that was probably meant."""
    files = [path.name for path in folder.iterdir() if path.is_file()]
    if near := get_close_matches(MANIFEST, files, 1, 0.75):
        return f"{MANIFEST} is missing. Rename {near[0]} to {MANIFEST}."
    if deeper := next(folder.glob(f"*/{MANIFEST}"), None):
        return f"{MANIFEST} is missing. It is one folder too deep, in {deeper.parent.name}."
    return f"{MANIFEST} is missing"


def find_engines(root: Path) -> tuple[list[CustomEngine], dict[str, str]]:
    """All usable descriptions in ``root``, and what is wrong with the others."""
    found: dict[str, CustomEngine] = {}  # by the name of the folder
    problems: dict[str, str] = {}
    for folder in sorted(root.glob("*")):
        if not folder.is_dir() or folder.name.startswith((".", "__")) or folder.name == "examples":
            continue
        try:
            if not (folder / MANIFEST).is_file():
                raise ValueError(_no_manifest(folder))
            engine = read_engine(folder / MANIFEST)
            if other := next((name for name, one in found.items() if one.id == engine.id), None):
                raise ValueError(
                    f"the id {engine.id} is also used in engines/{other}. Give one of them another id."
                )
            found[folder.name] = engine
        except (OSError, ValueError) as exc:
            problems[folder.name] = str(exc)
            logger.warning("Engine %s was skipped: %s", folder.name, exc)
    return list(found.values()), problems


def _environment(engine: CustomEngine, device: dict[str, str]) -> dict[str, str]:
    """What the user chose wins over the file of the engine."""
    return {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", **engine.env, **device}


class CustomTrainer:
    """The SceneTrainer for an engine of kind ``scene``."""

    def __init__(
        self, engine: CustomEngine, runner: ProcessRunner,
        environment: Optional[dict[str, str]] = None, options: Optional[Values] = None,
    ) -> None:
        self._engine = engine
        self._options = options
        self._runner = runner
        self._environment = environment or {}

    async def train(self, dataset: Path, model_dir: Path, iterations: int) -> None:
        output = (model_dir / "custom").resolve()
        output.mkdir(parents=True, exist_ok=True)
        target = dataset.parent / "engine_dataset"
        staged = (await asyncio.to_thread(stage_dataset, dataset, target)).resolve()
        progress = TrainingProgress(iterations)
        await self._runner.run(
            self._engine.arguments(
                {"dataset": staged, "output": output, "steps": iterations}, self._options
            ),
            f"{self._engine.info.name} training",
            cwd=self._engine.folder,
            env=_environment(self._engine, self._environment),
            on_line=progress,
        )
        progress.save(model_dir / "loss_curve.json")
        result = self._engine.find_result(output, iterations)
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

    def __init__(
        self, engine: CustomEngine, runner: ProcessRunner,
        environment: Optional[dict[str, str]] = None, options: Optional[Values] = None,
    ) -> None:
        self._engine = engine
        self._options = options
        self._runner = runner
        self._environment = environment or {}

    async def build(self, photo: Path, work: Path, triangles: int) -> Path:
        output = (work / "custom").resolve()
        output.mkdir(parents=True, exist_ok=True)
        await self._runner.run(
            self._engine.arguments(
                {"photo": photo.resolve(), "output": output, "triangles": triangles}, self._options
            ),
            f"{self._engine.info.name} model",
            cwd=self._engine.folder,
            env=_environment(self._engine, self._environment),
        )
        return self._engine.find_result(output)


def as_choice(engine: CustomEngine, devices: tuple[Device, ...]) -> Engine:
    cards = tuple(device.id for device in devices if device.has_cuda)
    usable = cards if engine.needs_cuda else (*cards, CPU)
    return Engine(engine.id, engine.problem(bool(cards)), engine.info, usable, engine.options)


def _main() -> int:
    from .devices import find_devices
    from .toolchain import AI_PIPELINE_DIR, ENGINES_DIR, detect_device

    logger.disabled = True
    engines, problems = find_engines(ENGINES_DIR)
    has_card = any(device.has_cuda for device in find_devices()) or detect_device(
        venv_python(AI_PIPELINE_DIR / "3dgrut")
    ).startswith("cuda")
    print(f"Looking in {ENGINES_DIR}")
    for engine in engines:
        print(f"  {engine.id}: {engine.problem(has_card) or 'ready'} (licence: {engine.info.license})")
    for name, problem in problems.items():
        print(f"  {name}: not usable, {problem}")
    if not engines and not problems:
        print("  No engines yet. See engines/README.md.")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(_main())
