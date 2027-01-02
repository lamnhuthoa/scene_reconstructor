"""Train Gaussian splats from a COLMAP dataset."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
from pathlib import Path
from typing import Optional

from ..domain.device import CPU, Device
from ..domain.engine import Trainer
from ..domain.errors import PipelineError
from .process import ProcessRunner
from .toolchain import RENDER_SCRIPT, grut_command, training_env, venv_python

logger = logging.getLogger(__name__)

# Both 3DGRUT trainers come from the same install and differ only by config.
GRUT_CONFIGS = {
    Trainer.GUT: "apps/colmap_3dgut_mcmc.yaml",
}

# Multiplier for every learning rate of base_gs.yaml. At 0.5 the colours that
# change with the view angle barely trained, and scenes looked flat.
LR_SCALE = 1.0

EXPORT_NAME = "export_last.ply"
# How the graphics library of Brush says what it uses.
_ADAPTER_RE = re.compile(r'Using adapter AdapterInfo \{ name: "([^"]*)".*? device_type: (\w+)')
# Trainers write "step: 100 loss: 0.05", or a progress bar of tqdm: "50%|###   | 3500/7000 [00:01<00:01".
_STEP_RE = re.compile(r"\bstep:\s*(\d+)\b", re.IGNORECASE)
_COUNT = r"(\d+(?:\.\d+)?)([kM]?)"
_BAR_RE = re.compile(rf"(?<![\w./]){_COUNT}/{_COUNT} ?\[")
_LOSS_RE = re.compile(r"\bloss\s*[:=]\s*(\d*\.?\d+(?:e[-+]?\d+)?)\b", re.IGNORECASE)


def _number(digits: str, unit: str) -> int:
    """A count of tqdm, which writes 7000 or, with unit_scale, 7.00k."""
    return round(float(digits) * {"": 1, "k": 1_000, "M": 1_000_000}[unit])


class TrainingProgress:
    """Reads step and loss from the trainer's output."""

    LOG_EVERY = 1000
    SAMPLE_EVERY = 25

    def __init__(self, total: int) -> None:
        self.total = total
        self.points: list[dict[str, float]] = []
        self._logged = 0

    def __call__(self, line: str) -> bool:
        step = self._step(line)
        if step is None:
            return False
        loss = _LOSS_RE.search(line)
        if loss and (not self.points or step - self.points[-1]["step"] >= self.SAMPLE_EVERY):
            self.points.append({"step": step, "loss": float(loss[1])})
        if step >= self._logged + self.LOG_EVERY or (step >= self.total > self._logged):
            logger.info("Training progress: step %s/%s", step, self.total)
            self._logged = step
        return True

    def _step(self, line: str) -> Optional[int]:
        if match := _STEP_RE.search(line):
            return int(match[1])
        for match in _BAR_RE.finditer(line):
            step, total = _number(match[1], match[2]), _number(match[3], match[4])
            # Loading photos or saving has a bar too, but not one of this length.
            if total == self.total and step <= total:
                return step
        return None

    def save(self, path: Path) -> None:
        if self.points:
            payload = {"schema_version": 1, "metric": "training_loss", "points": self.points}
            path.write_text(json.dumps(payload), encoding="utf-8")


class GrutTrainer:
    """NVIDIA 3DGRUT, in its rasterised form (3DGUT)."""

    def __init__(
        self, repo: Path, config: str, runner: ProcessRunner, environment: Optional[dict[str, str]] = None
    ) -> None:
        self._repo = repo
        self._python = venv_python(repo)
        self._config = config
        self._runner = runner
        self._environment = environment or {}

    async def train(self, dataset: Path, model_dir: Path, iterations: int) -> None:
        model_dir.mkdir(parents=True, exist_ok=True)
        progress = TrainingProgress(iterations)
        await self._runner.run(
            grut_command(
                self._python,
                "train.py",
                ["--config-name", self._config, *training_overrides(dataset, model_dir, iterations)],
            ),
            "3DGRUT training",
            cwd=self._repo,
            env={**training_env(), **self._environment},
            on_line=progress,
        )
        progress.save(model_dir / "loss_curve.json")

    async def render_views(self, dataset: Path, model_dir: Path) -> None:
        checkpoint = find_checkpoint(model_dir)
        if checkpoint is None:
            raise PipelineError(f"no checkpoint under {model_dir}")
        target = model_dir / "eval"
        target.mkdir(parents=True, exist_ok=True)
        await self._runner.run(
            grut_command(
                self._python,
                str(RENDER_SCRIPT),
                [
                    "--checkpoint", str(checkpoint),
                    "--out-dir", str(target),
                    "--path", str(dataset),
                    "--no-extra-metrics",
                ],
            ),
            "3DGRUT render views",
            cwd=self._repo,
            env={**training_env(), **self._environment},
        )


class BrushTrainer:
    """Brush, which also runs on AMD, Intel and Apple graphics."""

    def __init__(
        self, program: str, steps_flag: str, runner: ProcessRunner,
        device: Optional[Device] = None, environment: Optional[dict[str, str]] = None,
    ) -> None:
        self._program = program
        self._steps_flag = steps_flag
        self._runner = runner
        self._device = device
        self._environment = environment or {}

    async def train(self, dataset: Path, model_dir: Path, iterations: int) -> Optional[Device]:
        used: list[Device] = []

        def listen(line: str) -> bool:
            if match := _ADAPTER_RE.search(line):
                processor = match[2] == "Cpu"
                chosen = self._device.id if self._device else "gpu:0"
                used.append(Device(CPU, "") if processor else Device(chosen, match[1][:80]))
            return False

        export_dir = model_dir / "scene"
        export_dir.mkdir(parents=True, exist_ok=True)
        staged = await asyncio.to_thread(stage_dataset, dataset, dataset.parent / "brush_dataset")
        await self._runner.run(
            [
                self._program, str(staged),
                self._steps_flag, str(iterations),
                "--export-every", str(iterations),
                "--export-path", str(export_dir.resolve()),
                "--export-name", EXPORT_NAME,
            ],
            "Brush training",
            # Its progress bar needs a terminal, so ask for plain log lines. The
            # two quieter parts print a list of all photos for each one they load.
            env={
                **os.environ,
                "RUST_LOG": "info,brush_dataset=warn,cubecl_runtime=warn",
                **self._environment,
            },
            on_line=listen,
        )
        return used[0] if used else None

    async def render_views(self, dataset: Path, model_dir: Path) -> None:
        """Brush leaves no checkpoint to render from."""


def stage_dataset(dataset: Path, target: Path) -> Path:
    """Copy only the undistorted photos and their camera model.

    Trainers look photos up by name in the whole folder, and the dataset also
    holds the original, distorted ones under the same names.
    """
    shutil.rmtree(target, ignore_errors=True)
    shutil.copytree(dataset / "images", target / "images")
    shutil.copytree(dataset / "sparse" / "0", target / "sparse" / "0")
    return target


def find_checkpoint(model_dir: Path) -> Optional[Path]:
    """The newest checkpoint 3DGRUT wrote, or ``None``."""
    found = list(model_dir.rglob("ckpt_last.pt")) or list(model_dir.rglob("ckpt_*.pt"))
    return max(found, key=lambda path: path.stat().st_mtime, default=None)


def find_exported_ply(model_dir: Path) -> Path:
    preferred = model_dir / "scene" / EXPORT_NAME
    if preferred.exists():
        return preferred
    found = sorted(model_dir.rglob("*.ply"))
    if not found:
        raise PipelineError(f"Training did not write a PLY file under {model_dir}.")
    return found[0]


def training_overrides(dataset: Path, model_dir: Path, iterations: int) -> list[str]:
    """Hydra options for a training run with MCMC densification."""
    iters = max(1, int(iterations))
    lr = LR_SCALE
    # Base learning rates from configs/base_gs.yaml, scaled by LR_SCALE.
    # ``features_specular.lr`` auto-derives from ``features_albedo.lr / 20``
    # (see base_gs.yaml), so scaling features_albedo also scales specular.
    # ``scheduler.positions.lr_init`` and ``lr_final`` interpolate from
    # the scaled positional LR; the scheduler overrides keep them in sync.
    positions_lr = 0.00016 * lr
    positions_lr_final = 0.0000016 * lr
    density_lr = 0.05 * lr
    albedo_lr = 0.0025 * lr
    rotation_lr = 0.001 * lr
    scale_lr = 0.005 * lr

    # MCMC densification / perturb / relocation schedule.
    # Upstream ratios are tuned for 30k. For Quick (7k), we keep
    # densification active longer and lift the cap to recover more detail.
    if iters <= 7000:
        mcmc_add_end = int(iters * 0.86)
        mcmc_perturb_end = int(iters * 0.96)
        mcmc_max_gaussians = 1_200_000
    else:
        mcmc_add_end = int(iters * 25000 / 30000)       # ~83%
        mcmc_perturb_end = int(iters * 27500 / 30000)   # ~92%
        mcmc_max_gaussians = max(3_000_000, iters * 80)
    mcmc_relocate_end = mcmc_add_end

    logger.info(
        "MCMC schedule (iters=%d): add_end=%d, perturb_end=%d, max_gaussians=%d",
        iters,
        mcmc_add_end,
        mcmc_perturb_end,
        mcmc_max_gaussians,
    )

    # Common training overrides:
    # - test_last=false: skip post-training evaluation. On Windows the val
    #   dataloader spawns worker subprocesses that re-import torch; that
    #   hits WinError 1455 ("paging file is too small") on cublas64_12.dll
    #   and the "Rendering 0%" bar stalls indefinitely. The PLY is already
    #   exported BEFORE evaluation, so we don't need the eval step.
    # - num_workers=0: no multiprocessing workers at all, same reason.
    # - validate_first=false, val_frequency stays at 999999.
    return [
        f"path={dataset}",
        # By default it leaves every eighth photo out. The app decides about that, in hold_out.py.
        "dataset.test_split_interval=0",
        f"out_dir={model_dir}",
        "experiment_name=scene",
        f"n_iterations={iters}",
        f"scheduler.positions.max_steps={iters}",
        f"scheduler.positions.lr_init={positions_lr}",
        f"scheduler.positions.lr_final={positions_lr_final}",
        f"checkpoint.iterations=[{iters}]",
        f"optimizer.params.positions.lr={positions_lr}",
        f"optimizer.params.density.lr={density_lr}",
        f"optimizer.params.features_albedo.lr={albedo_lr}",
        f"optimizer.params.rotation.lr={rotation_lr}",
        f"optimizer.params.scale.lr={scale_lr}",
        # MCMC schedule scaled to our training length (see comment above).
        f"strategy.add.end_iteration={mcmc_add_end}",
        f"strategy.add.max_n_gaussians={mcmc_max_gaussians}",
        f"strategy.relocate.end_iteration={mcmc_relocate_end}",
        f"strategy.perturb.end_iteration={mcmc_perturb_end}",
        # --- Quality: lower MCMC noise for sharper Gaussian placement ---
        "strategy.perturb.noise_lr=5000",
        # --- Quality: enable regularization to reduce floaters ---
        "loss.use_opacity=true",
        "loss.lambda_opacity=0.01",
        "loss.use_scale=true",
        "loss.lambda_scale=0.005",
        # --- Quality: PPISP post-processing for novel view correction ---
        "post_processing.method=ppisp",
        "post_processing.n_distillation_steps=5000",
        # --- Performance: reduce BVH rebuild frequency (was every step) ---
        # BVH rebuild is O(N) and becomes the dominant cost once Gaussian
        # count exceeds ~50-100k (around step 8000). Rebuilding every 10
        # steps instead of every step cuts per-step time by ~40-60% with
        # negligible quality impact since Gaussian positions only move
        # incrementally between steps.
        "model.bvh_update_frequency=10",
        # --- Performance: reduce MCMC perturb frequency ---
        # Perturb computes full [N,3,3] covariance matrices every call.
        # Running every 5 steps instead of every step amortises the cost
        # while still providing sufficient stochastic exploration.
        "strategy.perturb.frequency=5",
        "export_ply.enabled=true",
        "num_workers=0",
        "test_last=false",
        "validate_first=false",
        "compute_extra_metrics=false",
    ]
